#include "agentspeed/monitor.hpp"
#include <openssl/hmac.h>
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <ctime>
#include <iomanip>
#include <iostream>
#include <random>
#include <set>
#include <sstream>
#include <thread>
#include <string_view>
#include <stdexcept>
using namespace agentspeed;

static std::string random_hex(int words){
    std::random_device r;std::ostringstream out;out<<std::hex<<std::setfill('0');
    for(int i=0;i<words;i++)out<<std::setw(8)<<static_cast<unsigned>(r());
    return out.str();
}
static std::int64_t now_ms(){return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();}
static std::int64_t local_day(std::int64_t ms){auto t=static_cast<std::time_t>(ms/1000);std::tm day{};localtime_r(&t,&day);day.tm_hour=day.tm_min=day.tm_sec=0;day.tm_isdst=-1;return static_cast<std::int64_t>(std::mktime(&day))*1000;}
static const char* harness(SourceKind s){
    if(s==SourceKind::Codex)return "codex";
    if(s==SourceKind::Kimi)return "kimi-code";
    if(s==SourceKind::MiniMaxCode)return "minimax-code";
    return nullptr;
}
static const char* phase(Phase p,std::optional<std::int64_t> last,std::int64_t now){
    if(!last || *last>now || now-*last>120000)return "unknown";
    switch(p){case Phase::Generating:return "generating";case Phase::Tools:return "tools";case Phase::Idle:return "idle";}
    return "unknown";
}
static std::string pseudonym(const std::string& salt,const std::string& key){
    unsigned char digest[EVP_MAX_MD_SIZE];unsigned n=0;
    if(!HMAC(EVP_sha256(),salt.data(),static_cast<int>(salt.size()),reinterpret_cast<const unsigned char*>(key.data()),key.size(),digest,&n))throw std::runtime_error("HMAC");
    std::ostringstream h;h<<std::hex<<std::setfill('0');for(unsigned i=0;i<n;i++)h<<std::setw(2)<<static_cast<unsigned>(digest[i]);return h.str();
}
int main(int argc,char**argv){
    int count=1;std::optional<std::int64_t> fixtureDay;
    try{for(int i=1;i<argc;i++){const std::string a=argv[i];if(a=="--watch"&&i+1<argc){count=std::stoi(argv[++i]);if(count<1||count>120)return 2;}else if(a=="--fixture-day-start"&&i+1<argc){fixtureDay=std::stoll(argv[++i]);if(*fixtureDay<1)return 2;}else return 2;}}
    catch(...){return 2;}
    try{
        const std::set<SourceKind> sources{SourceKind::Codex,SourceKind::Kimi,SourceKind::MiniMaxCode};
        Monitor monitor(MonitorConfig::fromEnvironment({},sources));
        // Upstream defaults traffic collection to enabled; expressly disable it
        // before startup/poll. No remote, quota, network monitoring or observers.
        monitor.setTrafficEnabled(false);
        const auto start=now_ms();
        monitor.start(start,fixtureDay.value_or(local_day(start)));
        const auto instance=random_hex(4);std::string salt=random_hex(8);
        if(const auto* s=std::getenv("AI_CLI_GRAPH_SESSION_SALT");s&&std::string_view(s).size()==64)salt=s;
        for(int seq=1;seq<=count;seq++){
            const auto now=now_ms(),day=fixtureDay.value_or(local_day(now));
            monitor.poll(now,day);
            // Only enabled local agent observations. A stale transcript cannot be
            // declared active or scoped to any PID/semantic delegation.
            std::vector<const AgentInfo*> agents;
            for(const auto& [id,a]:monitor.agents())if(a.host=="local"&&harness(a.source)&&!a.id.empty())agents.push_back(&a);
            std::sort(agents.begin(),agents.end(),[](const AgentInfo* a,const AgentInfo* b){return a->lastLineMs.value_or(0)>b->lastLineMs.value_or(0);});
            bool any=false;for(const auto& s:monitor.sourceStates(day))if(harness(s.source)&&s.available)any=true;
            std::cout<<"{\"kind\":\"p1_session_snapshot\",\"collector_instance_id\":\""<<instance<<"\",\"sequence\":"<<seq
               <<",\"observed_at_ms\":"<<now<<",\"state\":\""<<(any?"running":"no_sources")
               <<"\",\"scope\":\"three-target-harnesses\",\"observations\":[";
            bool comma=false;std::set<std::string> seen;
            for(const auto* a:agents){
                const std::string name=harness(a->source),id=pseudonym(salt,name+std::string(1,'\0')+a->id);
                if(!seen.insert(name+":"+id).second)continue;
                if(comma)std::cout<<",";
                comma=true;
                std::cout<<"{\"harness\":\""<<name<<"\",\"session_key\":\""<<id<<"\",\"phase\":\""<<phase(a->phase,a->lastLineMs,now)<<"\"}";
                if(seen.size()>=200)break;
            }
            std::cout<<"]}"<<std::endl;
            if(seq<count)std::this_thread::sleep_for(std::chrono::seconds(1));
        }
    }catch(...){std::cerr<<"SESSION_EXPORT_FAILED\n";return 1;}
}
