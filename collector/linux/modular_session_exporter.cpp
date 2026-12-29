#include "agentspeed/monitor.hpp"
#include <openssl/hmac.h>
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <ctime>
#include <iomanip>
#include <filesystem>
#include <map>
#include <vector>
#include <iostream>
#include <random>
#include <set>
#include <sstream>
#include <thread>
#include <tuple>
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
    if(s==SourceKind::Deepseek)return "dsh";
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
    int count=1;std::optional<std::int64_t> fixtureDay;std::set<std::string> modules;
    try{for(int i=1;i<argc;i++){const std::string a=argv[i];if(a=="--watch"&&i+1<argc){count=std::stoi(argv[++i]);if(count<1||count>120)return 2;}else if(a=="--fixture-day-start"&&i+1<argc){fixtureDay=std::stoll(argv[++i]);if(*fixtureDay<1)return 2;}else if(a=="--module"&&i+1<argc){std::string id=argv[++i];if(!(id=="codex"||id=="dsh"||id=="kimi-code"||id=="minimax-code")||!modules.insert(id).second)return 2;}else return 2;}}
    catch(...){return 2;}
    try{
        if(!modules.contains("codex"))return 2;
        const auto instance=random_hex(4);std::string salt=random_hex(8);
        if(const auto* s=std::getenv("AI_CLI_GRAPH_SESSION_SALT");s&&std::string_view(s).size()==64)salt=s;
        std::string projectSalt=salt;bool deviceProject=false;
        if(const auto* ps=std::getenv("AI_CLI_GRAPH_PROJECT_SALT");ps){
            const std::string v=ps;
            if(v.size()!=64||!std::all_of(v.begin(),v.end(),[](char c){return (c>='0'&&c<='9')||(c>='a'&&c<='f');}))return 2;
            projectSalt=v;deviceProject=true;
        }
        // Build locations only for enabled modules. Do not resolve the general
        // upstream catalog, which would discover unrelated app settings/roots.
        MonitorConfig config;
        config.enabled.clear();
        config.graphMetadata=true;
        auto& l=config.locations;
        l.codexAutomatic=l.ompAutomatic=l.piAutomatic=l.openClawAutomatic=false;
        const auto env=processEnvironment();const auto home=userHome(env);
        const auto root=[&](SourceKind kind){return paths::normalizeRoot(SourceLocations::defaultRoot(kind,env,home));};
        for(const auto& m:modules){
            if(m=="codex"){config.enabled.insert(SourceKind::Codex);l.codexRoots.push_back(root(SourceKind::Codex));}
            else if(m=="dsh"){config.enabled.insert(SourceKind::Deepseek);l.dshRoots.push_back(root(SourceKind::Deepseek));}
            else if(m=="kimi-code"){config.enabled.insert(SourceKind::Kimi);l.kimiRoots.push_back(root(SourceKind::Kimi));}
            else if(m=="minimax-code"){config.enabled.insert(SourceKind::MiniMaxCode);l.miniMaxRoots={minimax::Root::folder(root(SourceKind::MiniMaxCode)),minimax::Root::profiles(home)};}
        }
        Monitor monitor(std::move(config));
        // Upstream defaults traffic collection to enabled; expressly disable it
        // before startup/poll. No remote, quota, network monitoring or observers.
        monitor.setTrafficEnabled(false);
        const auto start=now_ms();
        monitor.start(start,fixtureDay.value_or(local_day(start)));
        for(int seq=1;seq<=count;seq++){
            const auto now=now_ms(),day=fixtureDay.value_or(local_day(now));
            monitor.poll(now,day);
            // Only enabled local agent observations. A stale transcript cannot be
            // declared active or scoped to any PID/semantic delegation.
            std::vector<const AgentInfo*> agents;
            for(const auto& [id,a]:monitor.agents())if(a.host=="local"&&harness(a.source)&&modules.contains(harness(a.source))&&!a.id.empty())agents.push_back(&a);
            std::sort(agents.begin(),agents.end(),[](const AgentInfo* a,const AgentInfo* b){return a->lastLineMs.value_or(0)>b->lastLineMs.value_or(0);});
            bool any=false;for(const auto& s:monitor.sourceStates(day))if(harness(s.source)&&modules.contains(harness(s.source))&&s.available)any=true;
            std::cout<<"{\"kind\":\"p1_session_snapshot\",\"collector_instance_id\":\""<<instance<<"\",\"sequence\":"<<seq
               <<",\"observed_at_ms\":"<<now<<",\"state\":\""<<(any?"running":"no_sources")
               <<"\",\"scope\":\"module-scoped-v1\",\"enabled_modules\":[";
            bool modsep=false;for(const auto& m:modules){if(modsep)std::cout<<",";modsep=true;std::cout<<"\""<<m<<"\"";}std::cout<<"],\"observations\":[";
            bool comma=false;std::set<std::string> seen;
            for(const auto* a:agents){
                const std::string name=harness(a->source),id=pseudonym(salt,name+std::string(1,'\0')+a->id);
                if(!seen.insert(name+":"+id).second)continue;
                if(comma)std::cout<<",";
                comma=true;
                std::cout<<"{\"harness\":\""<<name<<"\",\"session_key\":\""<<id<<"\",\"phase\":\""<<phase(a->phase,a->lastLineMs,now)<<"\"}";
                if(seen.size()>=200)break;
            }
            // Upstream normalizes provider responses to input/output and their
            // sub-counts. Its TokenCounts loses absent-vs-zero information; a
            // zero is therefore exported as null (unknown), never fabricated.
            // This is an explicitly partial, bounded response-metadata snapshot,
            // not a billing total or a raw transcript export.
            auto responses=monitor.responses();
            std::sort(responses.begin(),responses.end(),[](const ParsedResponse& a,const ParsedResponse& b){return a.endMs>b.endMs;});
            std::vector<const ParsedResponse*> usage;
            std::set<std::string> used;
            bool truncated=false;
            for(const auto& r:responses){
                if(!harness(r.source)||!modules.contains(harness(r.source))||r.key.empty()||r.agentId.empty()||r.endMs<=0||!r.final)continue;
                const auto& t=r.tokens;
                if(t.input<=0&&t.output<=0&&t.cachedInput<=0&&t.cacheWriteInput<=0&&t.reasoning<=0)continue;
                const std::string id=std::string(harness(r.source))+std::string(1,'\0')+r.key;
                if(!used.insert(id).second)continue;
                if(usage.size()>=1000){truncated=true;break;}
                usage.push_back(&r);
            }
            auto numberOrNull=[](std::int64_t value){return value>0&&value<=TokenCounts::kMax?std::to_string(value):std::string("null");};
            std::cout<<"],\"usage_truncated\":"<<(truncated?"true":"false")<<",\"usage_observations\":[";
            comma=false;
            for(const auto* r:usage){
                const std::string name=harness(r->source),separator(1,'\0');
                const auto response=pseudonym(salt,"usage"+separator+name+separator+r->key);
                const auto session=pseudonym(salt,name+separator+r->agentId);
                const auto model=r->model?pseudonym(salt,"model"+separator+name+separator+r->provider.value_or("")+separator+*r->model):std::string();
                if(comma)std::cout<<",";comma=true;
                std::cout<<"{\"harness\":\""<<name<<"\",\"response_key\":\""<<response<<"\",\"session_key\":\""<<session<<"\",\"model_key\":"<<(model.empty()?"null":"\""+model+"\"")<<",\"end_ms\":"<<r->endMs
                    <<",\"input\":"<<numberOrNull(r->tokens.input)<<",\"output\":"<<numberOrNull(r->tokens.output)<<",\"cache_read\":"<<numberOrNull(r->tokens.cachedInput)<<",\"cache_write\":"<<numberOrNull(r->tokens.cacheWriteInput)<<",\"reasoning\":"<<numberOrNull(r->tokens.reasoning)<<"}";
            }
            // Parser-supplied lifecycle facts and explicit session parent
            // metadata, never OS-tree or same-directory dispatch inference.
            // Raw IDs/workspace paths remain inside the parser process.
            auto metadata=monitor.graphSessionMetadata();
            const std::string sep(1,'\0');
            struct SessionRow {const Monitor::GraphSessionMetadata* meta;std::string name, session;};
            std::vector<SessionRow> sessions;
            std::map<std::string,std::vector<std::string>> byThread;
            bool taskTruncated=false;
            for(const auto& m:metadata){
                const auto* h=harness(m.source);if(!h||!modules.contains(h))continue;
                const std::string name=h,session=pseudonym(salt,name+sep+m.agentId);
                if(!seen.contains(name+":"+session)){if(!m.markers.empty())taskTruncated=true;continue;}
                sessions.push_back({&m,name,session});
                if(m.explicitLink.threadId)byThread[name+sep+*m.explicitLink.threadId].push_back(session);
                if(m.truncated)taskTruncated=true;
            }
            struct TaskRow {std::string name,session,key,event;const GraphTaskMarker* marker;};
            std::vector<TaskRow> tasks;
            for(const auto& row:sessions){
                const auto& m=*row.meta;
                if(m.explicitLink.threadId&&byThread[row.name+sep+*m.explicitLink.threadId].size()!=1){if(!m.markers.empty())taskTruncated=true;continue;}
                for(const auto& marker:m.markers){
                    const auto key=pseudonym(salt,"task"+sep+row.name+sep+row.session+sep+marker.turnKey);
                    const auto event=pseudonym(salt,"task-event"+sep+key+sep+std::to_string(marker.sourceOrder)+sep+std::to_string(marker.timestampMs)+sep+std::to_string(static_cast<int>(marker.kind)));
                    tasks.push_back({row.name,row.session,key,event,&marker});
                }
            }
            std::sort(tasks.begin(),tasks.end(),[](const TaskRow& a,const TaskRow& b){if(a.marker->timestampMs!=b.marker->timestampMs)return a.marker->timestampMs>b.marker->timestampMs;return a.event<b.event;});
            if(tasks.size()>2000){tasks.resize(2000);taskTruncated=true;}
            auto kind=[](GraphTaskKind k){switch(k){case GraphTaskKind::Started:return "started";case GraphTaskKind::StepStarted:return "step_started";case GraphTaskKind::Completed:return "completed";case GraphTaskKind::Interrupted:return "interrupted";case GraphTaskKind::EndedUnknown:return "ended_unknown";}return "ended_unknown";};
            std::cout<<"],\"project_identity_scope\":\""<<(deviceProject?"device_local":"service_run")<<"\",\"task_capable_modules\":[";comma=false;
            for(const auto& h:modules)if(h=="codex"||h=="dsh"){if(comma)std::cout<<",";comma=true;std::cout<<"\""<<h<<"\"";}
            std::cout<<"],\"task_truncated\":"<<(taskTruncated?"true":"false")<<",\"task_events\":[";comma=false;
            for(const auto& t:tasks){if(comma)std::cout<<",";comma=true;std::cout<<"{\"harness\":\""<<t.name<<"\",\"session_key\":\""<<t.session<<"\",\"task_key\":\""<<t.key<<"\",\"event_key\":\""<<t.event<<"\",\"kind\":\""<<kind(t.marker->kind)<<"\",\"occurred_at_ms\":"<<t.marker->timestampMs<<",\"source_order\":"<<t.marker->sourceOrder<<"}";}
            // A DSH assistant/message contains an explicit numeric data.turn.
            // Bind only when the corresponding lifecycle task survived scoping
            // and truncation; no temporal/proximity inference.
            std::set<std::tuple<std::string,std::string,std::string>> observedTasks;
            for(const auto& t:tasks)observedTasks.insert({t.name,t.session,t.key});
            std::cout<<"],\"usage_task_bindings\":[";comma=false;
            for(const auto* r:usage){
                if(r->source!=SourceKind::Deepseek||!r->graphTurnKey)continue;
                const std::string name=harness(r->source),session=pseudonym(salt,name+sep+r->agentId);
                const auto task=pseudonym(salt,"task"+sep+name+sep+session+sep+*r->graphTurnKey);
                if(!observedTasks.contains({name,session,task}))continue;
                const auto response=pseudonym(salt,"usage"+sep+name+sep+r->key);
                if(comma)std::cout<<",";comma=true;
                std::cout<<"{\"harness\":\""<<name<<"\",\"response_key\":\""<<response<<"\",\"session_key\":\""<<session<<"\",\"task_key\":\""<<task<<"\",\"evidence\":\"explicit_response_turn\"}";
            }
            std::cout<<"],\"project_bindings\":[";comma=false;
            for(const auto& row:sessions){
                const auto& cwd=row.meta->cwd;if(!cwd||cwd->empty()||cwd->size()>32768||cwd->find('\0')!=std::string::npos)continue;
                const std::filesystem::path path(*cwd);if(!path.is_absolute())continue;
                const auto normalized=path.lexically_normal().generic_string();if(normalized.empty())continue;
                const auto project=pseudonym(projectSalt,"workspace"+sep+normalized);
                if(comma)std::cout<<",";comma=true;
                std::cout<<"{\"harness\":\""<<row.name<<"\",\"session_key\":\""<<row.session<<"\",\"project_key\":\""<<project<<"\",\"evidence\":\"explicit_session_workspace\"}";
            }
            std::cout<<"],\"session_links\":[";comma=false;
            for(const auto& row:sessions){
                const auto& l=row.meta->explicitLink;if(!l.threadId||!l.parentThreadId||byThread[row.name+sep+*l.threadId].size()!=1)continue;
                const auto it=byThread.find(row.name+sep+*l.parentThreadId);if(it==byThread.end()||it->second.size()!=1||it->second.front()==row.session)continue;
                if(comma)std::cout<<",";comma=true;
                std::cout<<"{\"harness\":\""<<row.name<<"\",\"parent_session_key\":\""<<it->second.front()<<"\",\"child_session_key\":\""<<row.session<<"\",\"evidence\":\"explicit_parent_session_header\"}";
            }
            std::cout<<"]}"<<std::endl;
            if(seq<count)std::this_thread::sleep_for(std::chrono::seconds(1));
        }
    }catch(...){std::cerr<<"SESSION_EXPORT_FAILED\n";return 1;}
}
