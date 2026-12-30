// Read only system counters and already selected same-user Codex identities.
#import <Foundation/Foundation.h>
#include <libproc.h>
#include <mach/mach.h>
#include <mach/mach_time.h>
#include <sys/sysctl.h>
#include <unistd.h>
#include <iostream>
#include <map>
#include <atomic>
#include <dispatch/dispatch.h>
#include <vector>
using namespace std;
using Identity = pair<int, uint64_t>;

template<class T> static bool query(const char* key,T& value){
    size_t size=sizeof(value);
    return sysctlbyname(key,&value,&size,nullptr,0)==0 && size==sizeof(value);
}

// Some environments block the current pressure query. Wait for a real
// notification rather than treating the absence of an event as normal.
static int memoryPressure(){
    static atomic<int> pressure{0};
    static dispatch_once_t once;
    static dispatch_source_t source;
    dispatch_once(&once, ^{
        source=dispatch_source_create(DISPATCH_SOURCE_TYPE_MEMORYPRESSURE,0,
          DISPATCH_MEMORYPRESSURE_NORMAL|DISPATCH_MEMORYPRESSURE_WARN|DISPATCH_MEMORYPRESSURE_CRITICAL,
          dispatch_get_global_queue(QOS_CLASS_UTILITY,0));
        if(source){
            dispatch_source_set_event_handler(source, ^{
                auto flags=dispatch_source_get_data(source);
                if(flags&DISPATCH_MEMORYPRESSURE_CRITICAL)pressure=4;
                else if(flags&DISPATCH_MEMORYPRESSURE_WARN)pressure=2;
                else if(flags&DISPATCH_MEMORYPRESSURE_NORMAL)pressure=1;
            });
            dispatch_resume(source);
        }
    });
    int level=0;
    return query("kern.memorystatus_vm_pressure_level",level)?level:pressure.load();
}

static int64_t swappedOut(){
    vm_statistics64_data_t vm{};
    mach_msg_type_number_t size=HOST_VM_INFO64_COUNT;
    static const auto host=mach_host_self();
    if(host_statistics64(host,HOST_VM_INFO64,(host_info_t)&vm,&size)!=KERN_SUCCESS)return -1;
    return vm.swapouts*int64_t(getpagesize());
}

static int systemCPU(){
    static host_cpu_load_info_data_t prev{};
    static bool ready=false;
    host_cpu_load_info_data_t cpu{};
    mach_msg_type_number_t len=HOST_CPU_LOAD_INFO_COUNT;
    static const auto host=mach_host_self();
    if(host_statistics(host,HOST_CPU_LOAD_INFO,(host_info_t)&cpu,&len)!=KERN_SUCCESS){
        ready=false;
        return -1;
    }
    uint64_t total=0,idle=0;
    for(int i=0;i<CPU_STATE_MAX;i++){
        uint32_t ticks=cpu.cpu_ticks[i]-prev.cpu_ticks[i];
        total+=ticks;
        if(i==CPU_STATE_IDLE)idle=ticks;
    }
    const int percent=ready&&total?int(((total-idle)*100+total/2)/total):-1;
    prev=cpu;
    ready=true;
    return percent;
}

void emitResources(const vector<Identity>& targets){
  @autoreleasepool {
    static map<Identity,uint64_t> previous;
    static uint64_t last=0;
    const auto now=mach_absolute_time();
    map<Identity,uint64_t> next;
    const int pressure=memoryPressure();
    struct xsw_usage swap{};
    const bool hasSwap=query("vm.swapusage",swap);

    NSProcessInfo* info=[NSProcessInfo processInfo];
    cout<<",\"resources\":{\"cpu\":"<<systemCPU()<<",\"memory\":"<<pressure
        <<",\"out\":"<<swappedOut()<<",\"thermal\":"<<int(info.thermalState)<<",\"ram\":"<<info.physicalMemory
        <<",\"swap\":"<<(hasSwap?int64_t(swap.xsu_used):-1)<<",\"processes\":[";
    const char* sep="";
    for(const auto& key:targets){
        proc_taskallinfo task{};
        const auto& b=task.pbsd;
        if(proc_pidinfo(key.first,PROC_PIDTASKALLINFO,0,&task,sizeof task)!=sizeof task||
           b.pbi_uid!=getuid()||b.pbi_start_tvsec*1000000+b.pbi_start_tvusec!=key.second)continue;
        const auto ticks=task.ptinfo.pti_total_user+task.ptinfo.pti_total_system;
        const auto it=previous.find(key);
        double cpu=-1;
        if(it!=previous.end()&&now>last&&ticks>=it->second)
            cpu=100.0*(ticks-it->second)/(now-last);
        next.emplace(key,ticks);
        cout<<sep<<'['<<key.first<<','<<task.ptinfo.pti_resident_size<<','<<cpu<<']';
        sep=",";
    }
    cout<<"]}";
    previous.swap(next);
    last=now;
  }
}
