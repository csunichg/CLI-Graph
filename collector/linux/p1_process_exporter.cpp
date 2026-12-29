#include "agentspeed/traffic_linux.hpp"
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <iomanip>
#include <iostream>
#include <map>
#include <random>
#include <set>
#include <sstream>
#include <thread>
using namespace agentspeed;
using namespace agentspeed::traffic;

static std::string instance_id() {
    std::random_device r;
    std::ostringstream out;
    out << std::hex << std::setfill('0');
    for(int i=0;i<4;i++) out << std::setw(8) << static_cast<unsigned>(r());
    return out.str();
}
static std::int64_t observed_ms() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}
static Key key(const Process& p){ return {p.pid,p.start}; }
static std::vector<const Process*> ancestors(const Process& starting,const std::map<std::int64_t,const Process*>& byPid) {
    std::vector<const Process*> path;
    std::set<Key> seen{key(starting)};
    const Process* p=&starting;
    for(int i=0;i<32;i++){
        const auto it=byPid.find(p->ppid);
        if(it==byPid.end()||it->second->start>p->start||!seen.insert(key(*it->second)).second)break;
        path.push_back(it->second);p=it->second;
    }
    return path;
}
static const char* label(const std::optional<SourceKind>& s) {
    if(s==SourceKind::Codex)return "codex";
    if(s==SourceKind::Kimi)return "kimi-code";
    if(s==SourceKind::MiniMaxCode)return "minimax-code";
    return nullptr;
}
int main(int argc,char**argv){
    int count=1; std::set<std::int64_t> requested;
    try{
        for(int i=1;i<argc;i++){
            const std::string a=argv[i];
            if(a=="--watch"&&i+1<argc){count=std::stoi(argv[++i]);if(count<1||count>120)return 2;}
            else if(a=="--pid"&&i+1<argc){auto pid=std::stoll(argv[++i]);if(pid<1)return 2;requested.insert(pid);}
            else return 2;
        }
    } catch(...){return 2;}
    const bool actual=requested.empty();
    const char* scope=actual?"three-target-harnesses":"controlled-fixture";
    sampler::ProcessReader reader;
    Env env;
    if(const auto* home=std::getenv("HOME"))env.home=home;
    const std::string instance=instance_id();
    struct Known { std::string harness; int firstMissing=0; };
    std::map<Key,Known> known;
    for(int seq=1;seq<=count;seq++){
        const auto sample=reader.readScoped(actual);
        std::map<std::int64_t,const Process*> byPid;
        for(const auto& p:sample.processes)if(p.start>0)byPid[p.pid]=&p;
        std::map<Key,std::string> targets;
        for(const auto& [pid,p]:byPid){
            if(!actual){if(requested.contains(pid))targets[key(*p)]="controlled-fixture";continue;}
            if(const auto* h=label(matchSource(env,*p,ancestors(*p,byPid))))targets[key(*p)]=h;
        }
        std::map<Key,const Process*> relevant;
        for(const auto& [k,h]:targets){
            const auto* p=byPid.at(k.first);relevant[k]=p;
            for(const auto* a:ancestors(*p,byPid))relevant[key(*a)]=a;
            known[k]={h,0};
        }
        std::vector<std::pair<Key,Known>> exits;
        for(auto it=known.begin();it!=known.end();){
            auto& [k,state]=*it;
            const auto current=byPid.find(k.first);
            if(!sample.nativeComplete||(current!=byPid.end()&&key(*current->second)==k)){
                state.firstMissing=0;++it;continue;
            }
            if(state.firstMissing>0&&state.firstMissing==seq-1){
                exits.push_back(*it);it=known.erase(it);
            }else{state.firstMissing=seq;++it;}
        }
        const char* qual=!sample.available?"unavailable":sample.nativeComplete?"complete_os_listing":"partial_os_listing";
        std::cout<<"{\"kind\":\"p0_process_snapshot\",\"collector_instance_id\":\""<<instance
          <<"\",\"sequence\":"<<seq<<",\"snapshot_id\":\""<<instance<<"-"<<seq<<"\",\"observed_at_ms\":"<<observed_ms()
          <<",\"source\":\"agentspeed-linux-p1\",\"quality\":\""<<qual<<"\",\"native_listing_complete\":"
          <<(sample.nativeComplete?"true":"false")<<",\"classification_degraded\":"<<((sample.classificationDegraded||!sample.nativeComplete)?"true":"false")
          <<",\"scope\":\""<<scope<<"\",\"rows\":[";
        bool sep=false;
        for(const auto& [k,p]:relevant){
            if(sep)std::cout<<",";
            sep=true;
            const auto path=ancestors(*p,byPid);const auto* parent=path.empty()?nullptr:path.front();
            if(parent&&!relevant.contains(key(*parent)))parent=nullptr;
            const auto t=targets.find(k);
            std::cout<<"{\"pid\":"<<p->pid<<",\"start_time_us\":"<<p->start*1000
              <<",\"parent_pid\":"<<(parent?std::to_string(parent->pid):"null")
              <<",\"parent_start_time_us\":"<<(parent?std::to_string(parent->start*1000):"null")
              <<",\"harness\":"<<(t==targets.end()?"null":"\""+t->second+"\"")
              <<",\"role\":\""<<(t==targets.end()?"ancestor":"target")<<"\"}";
        }
        std::cout<<"],\"exit_evidence\":[";sep=false;
        for(const auto& [k,s]:exits){
            if(sep)std::cout<<",";
            sep=true;
            std::cout<<"{\"pid\":"<<k.first<<",\"start_time_us\":"<<k.second*1000<<",\"harness\":\""<<s.harness
              <<"\",\"evidence\":\"two_complete_native_listings_missing\",\"first_missing_sequence\":"<<s.firstMissing
              <<",\"second_missing_sequence\":"<<seq<<"}";
        }
        std::cout<<"]}"<<std::endl;
        if(seq<count)std::this_thread::sleep_for(std::chrono::seconds(1));
    }
}
