#include "agentspeed/traffic_linux.hpp"
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <iomanip>
#include <iostream>
#include <map>
#include <random>
#include <cctype>
#include <optional>
#include <string_view>
#include <tuple>
#include <set>
#include <sstream>
#include <thread>
#include <fstream>
#include <charconv>
#include <array>
#include <unistd.h>
#include <limits>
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
// Generic native sampler: rules are supplied exclusively by the verified host
// from enabled module descriptors. No optional vendor is compiled into it.
struct Rule { std::string module, host, selector, role; bool script; };
struct Match {std::string module, role; bool operator<(const Match& o) const {return std::tie(module,role)<std::tie(o.module,o.role);}};
static bool atom(const std::string& s,std::size_t max){
    if(s.empty()||s.size()>max)return false;
    return std::all_of(s.begin(),s.end(),[](unsigned char c){return std::isalnum(c)||c=='-'||c=='_'||c=='.';});
}
static bool module_id(const std::string& s){return atom(s,48)&&s[0]>='a'&&s[0]<='z'&&std::all_of(s.begin(),s.end(),[](char c){return (c>='a'&&c<='z')||(c>='0'&&c<='9')||c=='-';});}
static bool script_suffix(const std::string& s){
    if(s.size()>180||!s.starts_with("node_modules/")||s.find("..")!=std::string::npos||s.find("//")!=std::string::npos)return false;
    if(!(s.ends_with(".js")||s.ends_with(".mjs")||s.ends_with(".cjs")))return false;
    return std::all_of(s.begin(),s.end(),[](unsigned char c){return std::isalnum(c)||c=='/'||c=='-'||c=='_'||c=='.'||c=='@';});
}
static std::string basename(const std::string& s){const auto pos=s.rfind('/');return pos==std::string::npos?s:s.substr(pos+1);}
static std::optional<Match> match(const Process& p,const std::vector<Rule>& rules,bool& ambiguous){
    std::set<Match> ids;
    const auto name=basename(p.exe);
    for(const auto& rule:rules){
        if(!rule.script){if(name==rule.selector)ids.insert(Match{rule.module,rule.role});continue;}
        if(name!=rule.host||p.args.size()!=2)continue;
        const auto& selector=p.args[1];
        // Exact package entry selector, never other argv or prompt text.
        if(!selector.empty()&&selector.front()=='/'&&selector.find("/../")==std::string::npos&&selector.find("/./")==std::string::npos&&selector.ends_with("/"+rule.selector))ids.insert(Match{rule.module,rule.role});
    }
    if(ids.size()>1){ambiguous=true;return std::nullopt;}
    if(ids.empty())return std::nullopt;
    return *ids.begin();
}
// Read only the stat of an already classified target, verify its start tick
// against the same process identity, and emit numeric counters only. Never
// export comm/argv/path. A missing or reused PID leaves metrics unknown.
struct Resources { std::int64_t clock_ms; std::optional<std::uint64_t> cpu, rss; };
static std::optional<std::uint64_t> uint_field(const std::string& s){
    std::uint64_t value=0;const auto r=std::from_chars(s.data(),s.data()+s.size(),value);
    if(r.ec!=std::errc{}||r.ptr!=s.data()+s.size())return std::nullopt;
    return value;
}
static std::optional<Resources> resources(const Process& p){
    constexpr std::uint64_t max=9007199254740991ULL;
    const long hz=::sysconf(_SC_CLK_TCK),page=::sysconf(_SC_PAGESIZE);
    if(hz<=0||hz>1000000||page<=0)return std::nullopt;
    std::ifstream file("/proc/"+std::to_string(p.pid)+"/stat",std::ios::binary);
    if(!file)return std::nullopt;
    std::array<char,4096> buffer{};file.read(buffer.data(),buffer.size());
    const auto count=file.gcount();if(count<=0||count>=static_cast<std::streamsize>(buffer.size()))return std::nullopt;
    std::string stat(buffer.data(),static_cast<std::size_t>(count));
    const auto close=stat.rfind(')'),space=stat.find(' ');
    if(close==std::string::npos||space==std::string::npos||close+2>=stat.size())return std::nullopt;
    const auto pid=uint_field(stat.substr(0,space));
    if(!pid||*pid!=static_cast<std::uint64_t>(p.pid))return std::nullopt;
    std::istringstream fields(stat.substr(close+2));std::array<std::string,22> f;
    for(auto& v:f)if(!(fields>>v))return std::nullopt;
    const auto start=uint_field(f[19]);
    if(!start||*start>max/1000||*start*1000/static_cast<std::uint64_t>(hz)!=static_cast<std::uint64_t>(p.start))return std::nullopt;
    const auto user=uint_field(f[11]),system=uint_field(f[12]),pages=uint_field(f[21]);
    Resources result{std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(),std::nullopt,std::nullopt};
    if(user&&system&&*system<=max&&*user<=max-*system){
        const auto ticks=*user+*system,h=static_cast<std::uint64_t>(hz);
        if(ticks/h<=max/1000000){const auto value=ticks/h*1000000+(ticks%h)*1000000/h;if(value<=max)result.cpu=value;}
    }
    if(pages&&*pages<=max/static_cast<std::uint64_t>(page))result.rss=*pages*static_cast<std::uint64_t>(page);
    return result;
}
int main(int argc,char**argv){
    int count=1;std::vector<Rule> rules;std::set<std::string> modules;
    try{
        for(int i=1;i<argc;i++){
            const std::string a=argv[i];
            if(a=="--watch"&&i+1<argc){count=std::stoi(argv[++i]);if(count<1||count>120)return 2;}
            else if(a=="--module"&&i+1<argc){std::string id=argv[++i];if(!module_id(id)||!modules.insert(id).second||modules.size()>32)return 2;}
            else if(a=="--native"&&i+2<argc){std::string id=argv[++i],name=argv[++i];if(!module_id(id)||!atom(name,80)||name=="."||name=="..")return 2;rules.push_back({id,"",name,"",false});}
            else if(a=="--script"&&i+3<argc){std::string id=argv[++i],host=argv[++i],suffix=argv[++i];if(!module_id(id)||!(host=="node"||host=="nodejs"||host=="bun"||host=="deno")||!script_suffix(suffix))return 2;rules.push_back({id,host,suffix,"",true});}
            else if(a=="--native-role"&&i+3<argc){std::string id=argv[++i],name=argv[++i],role=argv[++i];if(!module_id(id)||!atom(name,80)||id!="codex"||role!="codex_native")return 2;rules.push_back({id,"",name,role,false});}
            else if(a=="--script-role"&&i+4<argc){std::string id=argv[++i],host=argv[++i],suffix=argv[++i],role=argv[++i];if(id!="codex"||role!="codex_launcher"||!(host=="node"||host=="nodejs"||host=="bun"||host=="deno")||!script_suffix(suffix))return 2;rules.push_back({id,host,suffix,role,true});}
            else return 2;
            if(rules.size()>128)return 2;
        }
        if(modules.empty()||rules.empty())return 2;
        for(const auto& r:rules)if(!modules.contains(r.module))return 2;
        for(const auto& m:modules)if(std::none_of(rules.begin(),rules.end(),[&](const Rule& r){return r.module==m;}))return 2;
    } catch(...){return 2;}
    const char* scope="module-scoped-v1";
    sampler::ProcessReader reader;
    const std::string instance=instance_id();
    struct Known { std::string harness; int firstMissing=0; };
    std::map<Key,Known> known;
    for(int seq=1;seq<=count;seq++){
        const auto sample=reader.readScoped(true);
        bool ambiguity=false;
        std::map<std::int64_t,const Process*> byPid;
        for(const auto& p:sample.processes)if(p.start>0)byPid[p.pid]=&p;
        std::map<Key,Match> targets;
        for(const auto& [pid,p]:byPid){
            if(const auto h=match(*p,rules,ambiguity))targets[key(*p)]=*h;
        }
        std::map<Key,const Process*> relevant;
        for(const auto& [k,h]:targets){
            const auto* p=byPid.at(k.first);relevant[k]=p;
            for(const auto* a:ancestors(*p,byPid))relevant[key(*a)]=a;
            known[k]={h.module,0};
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
          <<",\"source\":\"cli-graph-linux-modular\",\"quality\":\""<<qual<<"\",\"native_listing_complete\":"
          <<(sample.nativeComplete?"true":"false")<<",\"classification_degraded\":"<<((sample.classificationDegraded||!sample.nativeComplete||ambiguity)?"true":"false")
          <<",\"scope\":\""<<scope<<"\",\"enabled_modules\":[";
        bool modsep=false;for(const auto& mod:modules){if(modsep)std::cout<<",";modsep=true;std::cout<<"\""<<mod<<"\"";}
        std::cout<<"],\"rows\":[";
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
              <<",\"harness\":"<<(t==targets.end()?"null":"\""+t->second.module+"\"")
              <<",\"role\":\""<<(t==targets.end()?"ancestor":"target")<<"\"";
            if(t!=targets.end()&&!t->second.role.empty())std::cout<<",\"runtime_role\":\""<<t->second.role<<"\"";
            if(t!=targets.end())if(const auto r=resources(*p)){
                std::cout<<",\"resource_sample\":{\"clock_ms\":"<<r->clock_ms
                    <<",\"cpu_time_us\":"<<(r->cpu?std::to_string(*r->cpu):"null")
                    <<",\"resident_bytes\":"<<(r->rss?std::to_string(*r->rss):"null")<<"}";
            }
            std::cout<<"}";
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
