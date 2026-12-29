// Shared bounded Linux adapter implementation. Exactly one vendor parser is
// selected at compile time; no all-vendor Monitor or runtime vendor loading.
#if (defined(CLI_GRAPH_ADAPTER_CODEX) + defined(CLI_GRAPH_ADAPTER_DSH) + defined(CLI_GRAPH_ADAPTER_KIMI)) != 1
#error Exactly one adapter must be selected
#endif
#if defined(CLI_GRAPH_ADAPTER_CODEX)
#include "agentspeed/codex_parser.hpp"
#define HARNESS_NAME "codex"
#define ADAPTER_HOME "CODEX_HOME"
#define ADAPTER_FALLBACK ".codex"
using SessionParser=agentspeed::CodexParser;
constexpr auto adapterSource=agentspeed::SourceKind::Codex;
#elif defined(CLI_GRAPH_ADAPTER_DSH)
#include "agentspeed/dsh_parser.hpp"
#define HARNESS_NAME "dsh"
#define ADAPTER_HOME "DSH_HOME"
#define ADAPTER_FALLBACK ".dsh"
using SessionParser=agentspeed::DshParser;
constexpr auto adapterSource=agentspeed::SourceKind::Deepseek;
#else
#include "agentspeed/kimi_parser.hpp"
#define HARNESS_NAME "kimi-code"
#define ADAPTER_HOME "KIMI_CODE_HOME"
#define ADAPTER_FALLBACK ".kimi-code"
using SessionParser=agentspeed::KimiParser;
constexpr auto adapterSource=agentspeed::SourceKind::Kimi;
#endif
#include "agentspeed/zstd_frames.hpp"
#include <zstd.h>
#include <openssl/hmac.h>
#include <openssl/rand.h>
#include <algorithm>
#include <array>
#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fcntl.h>
#include <iomanip>
#include <iostream>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <sstream>
#include <string>
#include <sys/stat.h>
#include <thread>
#include <tuple>
#include <unistd.h>
#include <vector>
namespace fs=std::filesystem;
using namespace agentspeed;
namespace {
constexpr std::size_t maxFiles=80,maxFileBytes=64u<<20,maxReadBytes=64u<<20,maxResponses=1000,maxResponsesPerFile=100,maxTasks=2000,maxWalk=20000;
const std::string sep(1,'\0');
std::int64_t now(){return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();}
std::string hex(const unsigned char* b,std::size_t n){std::ostringstream out;out<<std::hex<<std::setfill('0');for(std::size_t i=0;i<n;++i)out<<std::setw(2)<<static_cast<unsigned>(b[i]);return out.str();}
std::string randomKey(){std::array<unsigned char,32>b{};if(RAND_bytes(b.data(),b.size())!=1)throw std::runtime_error("random");return hex(b.data(),b.size());}
bool validSalt(const std::string& s){return s.size()==64&&std::all_of(s.begin(),s.end(),[](char c){return (c>='0'&&c<='9')||(c>='a'&&c<='f');});}
std::string hmac(const std::string& salt,const std::string& text){unsigned char d[EVP_MAX_MD_SIZE];unsigned n=0;if(!HMAC(EVP_sha256(),salt.data(),static_cast<int>(salt.size()),reinterpret_cast<const unsigned char*>(text.data()),text.size(),d,&n))throw std::runtime_error("hmac");return hex(d,n);}
std::string env(const char* key){const auto* s=std::getenv(key);return s?std::string(s):std::string();}
std::string nvl(std::int64_t n){return n>0&&n<=TokenCounts::kMax?std::to_string(n):"null";}
const char* phase(const SessionParser& p,std::int64_t t){const auto last=p.lastLineMs();if(!last||*last>t||t-*last>120000)return "unknown";switch(p.phase()){case Phase::Generating:return "generating";case Phase::Tools:return "tools";case Phase::Idle:return "idle";}return "unknown";}
const char* kind(GraphTaskKind k){switch(k){case GraphTaskKind::Started:return "started";case GraphTaskKind::StepStarted:return "step_started";case GraphTaskKind::Completed:return "completed";case GraphTaskKind::Interrupted:return "interrupted";case GraphTaskKind::EndedUnknown:return "ended_unknown";}return "ended_unknown";}
#if defined(CLI_GRAPH_ADAPTER_CODEX)
bool naming(const std::string& n){return n.starts_with("rollout-")&&(n.ends_with(".jsonl")||n.ends_with(".jsonl.zst"));}
auto threadId(const SessionParser& p){return p.metaThreadId();}
auto parentId(const SessionParser& p){return p.parentThreadId();}
#elif defined(CLI_GRAPH_ADAPTER_DSH)
bool naming(const std::string& n){constexpr std::string_view prefix="session.v";const std::string_view suffix=n.ends_with(".jsonl.zstd")?".jsonl.zstd":".jsonl";if(n.size()<=prefix.size()+suffix.size()||!n.starts_with(prefix)||!n.ends_with(suffix))return false;const auto mid=n.substr(prefix.size(),n.size()-prefix.size()-suffix.size());return std::all_of(mid.begin(),mid.end(),[](char c){return c>='0'&&c<='9';});}
auto threadId(const SessionParser& p){return p.sessionId();}
auto parentId(const SessionParser& p){return p.parentSession();}
#else
bool naming(const std::string& n){return n=="wire.jsonl";}
// No explicit lineage from these wire files. Never synthesize a parent.
auto threadId(const SessionParser& p){return std::optional<std::string>{p.agentId()};}
auto parentId(const SessionParser&){return std::optional<std::string>{};}
#endif
struct Fd{
 int value;
 explicit Fd(const fs::path& p):value(::open(p.c_str(),O_RDONLY|O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK)){}
 ~Fd(){if(value>=0)::close(value);}
 Fd(const Fd&)=delete;Fd& operator=(const Fd&)=delete;
};
struct Sink:ResponseSink{
 std::map<std::string,ParsedResponse> records;bool truncated=false;
 void onResponse(const ParsedResponse& r,bool)override{
  if(r.source!=adapterSource||!r.final||r.key.empty()||r.endMs<1)return;
  if(!records.contains(r.key)&&records.size()>=maxResponsesPerFile){truncated=true;auto oldest=std::min_element(records.begin(),records.end(),[](const auto&a,const auto&b){return a.second.endMs<b.second.endMs;});if(oldest->second.endMs>=r.endMs)return;records.erase(oldest);}
  records[r.key]=r;
 }
};
struct Track{
 std::string file;Deduper deduper;SessionParser parser;ZstdFrameScanner scanner;LineSplitter lines;Sink sink;
 std::uint64_t device=0,inode=0;std::size_t offset=0,lastLength=0;std::int64_t lastWriteNs=0;bool identified=false,truncated=false;
 explicit Track(const std::string& f):file(f),parser(f,deduper){parser.setGraphMetadataEnabled(true);}
};
bool inside(const fs::path& child,const fs::path& base){auto rel=child.lexically_relative(base);return !rel.empty()&&!rel.is_absolute()&&*rel.begin()!="..";}
bool readFile(std::unique_ptr<Track>& tr,const fs::path& root,std::size_t& budget){
 // Check the open descriptor's target before reading even if a directory
 // changes between discovery and open. A symlink or nonregular entry fails closed.
 struct stat pre{};if(::lstat(tr->file.c_str(),&pre)!=0||!S_ISREG(pre.st_mode)||pre.st_nlink!=1)return false;
 Fd fd(tr->file);if(fd.value<0)return false;
 struct stat st{};if(::fstat(fd.value,&st)!=0||!S_ISREG(st.st_mode)||st.st_nlink!=1||st.st_size<0||pre.st_dev!=st.st_dev||pre.st_ino!=st.st_ino)return false;
 std::error_code ec;const auto resolved=fs::read_symlink("/proc/self/fd/"+std::to_string(fd.value),ec);
 if(ec||!inside(resolved,root)||resolved.string()!=tr->file)return false;
 if(static_cast<std::uint64_t>(st.st_size)>maxFileBytes){tr->truncated=true;return false;}
 const auto writeNs=static_cast<std::int64_t>(st.st_mtim.tv_sec)*1000000000+st.st_mtim.tv_nsec;
#if defined(CLI_GRAPH_ADAPTER_CODEX)
 const bool compressed=tr->file.ends_with(".jsonl.zst");
 if(compressed&&tr->identified&&tr->device==static_cast<std::uint64_t>(st.st_dev)&&tr->inode==static_cast<std::uint64_t>(st.st_ino)&&tr->lastLength==static_cast<std::size_t>(st.st_size)&&tr->lastWriteNs==writeNs&&tr->offset==tr->lastLength)return true;
 if(compressed&&tr->identified)tr=std::make_unique<Track>(tr->file);
#endif
 if(tr->identified&&(tr->device!=static_cast<std::uint64_t>(st.st_dev)||tr->inode!=static_cast<std::uint64_t>(st.st_ino)||tr->offset>static_cast<std::size_t>(st.st_size)||(tr->lastLength==static_cast<std::size_t>(st.st_size)&&tr->lastWriteNs!=writeNs)))tr=std::make_unique<Track>(tr->file);
 tr->device=st.st_dev;tr->inode=st.st_ino;tr->identified=true;tr->lastLength=static_cast<std::size_t>(st.st_size);tr->lastWriteNs=writeNs;
 const auto available=static_cast<std::size_t>(st.st_size)-tr->offset;if(!available)return true;
 if(available>budget){tr->truncated=true;return true;}
 std::vector<char> buf(available);std::size_t done=0;
 while(done<available){const auto got=::pread(fd.value,buf.data()+done,available-done,static_cast<off_t>(tr->offset+done));if(got<=0)return false;done+=static_cast<std::size_t>(got);}
 budget-=done;
#if defined(CLI_GRAPH_ADAPTER_CODEX)
 if(compressed){
  auto ctx=std::unique_ptr<ZSTD_DCtx,decltype(&ZSTD_freeDCtx)>(ZSTD_createDCtx(),&ZSTD_freeDCtx);
  if(!ctx)return false;
  // Reject giant zstd windows and bound decompressed bytes. Only commit a
  // parsed snapshot when the complete compressed stream is readable.
  if(ZSTD_isError(ZSTD_DCtx_setParameter(ctx.get(),ZSTD_d_windowLogMax,26)))return false;
  ZSTD_inBuffer in{buf.data(),done,0};std::vector<char> out(ZSTD_DStreamOutSize());
  std::size_t total=0,code=1;
  while(in.pos<in.size){
   ZSTD_outBuffer dst{out.data(),out.size(),0};const auto previously=in.pos;
   code=ZSTD_decompressStream(ctx.get(),&dst,&in);
   if(ZSTD_isError(code)||total+dst.pos>256u<<20||(previously==in.pos&&dst.pos==0))return false;
   total+=dst.pos;tr->lines.feed(std::string_view(out.data(),dst.pos),[&](std::string_view line){tr->parser.feed(line,tr->sink);});
  }
  while(code!=0){
   ZSTD_inBuffer empty{nullptr,0,0};ZSTD_outBuffer dst{out.data(),out.size(),0};
   code=ZSTD_decompressStream(ctx.get(),&dst,&empty);
   if(ZSTD_isError(code)||total+dst.pos>256u<<20||(code!=0&&dst.pos==0))return false;
   total+=dst.pos;tr->lines.feed(std::string_view(out.data(),dst.pos),[&](std::string_view line){tr->parser.feed(line,tr->sink);});
  }
  tr->offset=done;
 }else
#endif
 if(tr->file.ends_with(".zstd")){
  const auto used=tr->scanner.scan(std::string_view(buf.data(),done),[&](std::string_view line){tr->parser.feed(line,tr->sink);},[&]{tr->truncated=true;tr->parser.addMalformed(1);});
  tr->offset+=used;
 }else{
  tr->lines.feed(std::string_view(buf.data(),done),[&](std::string_view line){tr->parser.feed(line,tr->sink);});
  tr->offset+=done;
 }
 if(tr->scanner.lines().oversizedLines()>0||tr->lines.oversizedLines()>0)tr->truncated=true;
 return true;
}
struct Candidate{fs::path path;fs::file_time_type modified;};
std::vector<Candidate> discover(const fs::path& base,bool& truncated){
 std::error_code ec;std::vector<Candidate> out;std::size_t visited=0;
 fs::recursive_directory_iterator it(base,fs::directory_options::skip_permission_denied,ec),end;if(ec){truncated=true;return out;}
 for(;it!=end;it.increment(ec)){
  if(ec){truncated=true;ec.clear();continue;}
  if(++visited>maxWalk){truncated=true;break;}
  if(it.depth()>8){it.disable_recursion_pending();truncated=true;continue;}
  const auto status=it->symlink_status(ec);if(ec){truncated=true;ec.clear();continue;}
  if(fs::is_symlink(status)){it.disable_recursion_pending();continue;}
  if(!fs::is_regular_file(status)||!naming(it->path().filename().string()))continue;
#if defined(CLI_GRAPH_ADAPTER_KIMI)
  // Exactly <workspace>/<session>/agents/<agent>/wire.jsonl.
  const auto rel=it->path().lexically_relative(base);
  const std::vector<fs::path> parts(rel.begin(),rel.end());
  if(parts.size()!=5||parts[2]!="agents")continue;
#endif
  const auto m=it->last_write_time(ec);if(ec){truncated=true;ec.clear();continue;}
  out.push_back({it->path(),m});
 }
 std::sort(out.begin(),out.end(),[](const auto&a,const auto&b){return a.modified==b.modified?a.path<b.path:a.modified>b.modified;});
 if(out.size()>maxFiles){out.resize(maxFiles);truncated=true;}return out;
}
void output(const std::string& salt,const std::string& projectSalt,bool persistent,const std::string& instance,int seq,bool available,bool truncated,const std::map<std::string,std::unique_ptr<Track>>& tracked){
 const auto t=now();
 struct Row{const Track* p;std::string session;};std::vector<Row> sessions;
 std::map<std::string,std::vector<std::string>> byThread;
 for(const auto& [file,tr]:tracked)if(tr->parser.lastLineMs()){
  const auto key=hmac(salt,HARNESS_NAME+sep+file);sessions.push_back({tr.get(),key});
  if(threadId(tr->parser))byThread[*threadId(tr->parser)].push_back(key);
  truncated=truncated||tr->truncated||tr->sink.truncated||tr->parser.graphTaskTruncated();
 }
 bool comma=false;auto emitComma=[&]{if(comma)std::cout<<",";comma=true;};
 std::cout<<"{\"kind\":\"p1_session_snapshot\",\"collector_instance_id\":\""<<instance<<"\",\"sequence\":"<<seq<<",\"observed_at_ms\":"<<t<<",\"state\":\""<<(available?"running":"no_sources")<<"\",\"scope\":\"module-scoped-v1\",\"enabled_modules\":[\"" HARNESS_NAME "\"],\"observations\":[";
 for(const auto& s:sessions){emitComma();std::cout<<"{\"harness\":\"" HARNESS_NAME "\",\"session_key\":\""<<s.session<<"\",\"phase\":\""<<phase(s.p->parser,t)<<"\"}";}
 struct Task{std::string session,key,event;const GraphTaskMarker* marker;};std::vector<Task> tasks;
 struct Usage{std::string session,key;const ParsedResponse* response;};std::map<std::string,Usage> unique;std::set<std::string> ambiguous;
 for(const auto& s:sessions){
  const auto sid=threadId(s.p->parser);if(sid&&byThread[*sid].size()!=1){truncated=true;continue;}
  for(const auto& m:s.p->parser.graphTaskMarkers()){
   const auto task=hmac(salt,"task"+sep+HARNESS_NAME+sep+s.session+sep+m.turnKey);
   tasks.push_back({s.session,task,hmac(salt,"task-event"+sep+task+sep+std::to_string(m.sourceOrder)+sep+std::to_string(m.timestampMs)+sep+kind(m.kind)),&m});
  }
  for(const auto& [k,r]:s.p->sink.records){
   if(r.tokens.input<=0&&r.tokens.output<=0&&r.tokens.cachedInput<=0&&r.tokens.cacheWriteInput<=0&&r.tokens.reasoning<=0)continue;
   const auto rk=hmac(salt,"usage"+sep+HARNESS_NAME+sep+k);
   if(unique.contains(rk)){ambiguous.insert(rk);truncated=true;}else unique[rk]={s.session,rk,&r};
  }
 }
 for(const auto& k:ambiguous)unique.erase(k);
 std::vector<Usage> usage;for(const auto& [k,u]:unique)usage.push_back(u);
 std::sort(usage.begin(),usage.end(),[](const auto&a,const auto&b){return a.response->endMs>b.response->endMs;});if(usage.size()>maxResponses){usage.resize(maxResponses);truncated=true;}
 std::sort(tasks.begin(),tasks.end(),[](const auto&a,const auto&b){return a.marker->timestampMs>b.marker->timestampMs;});if(tasks.size()>maxTasks){tasks.resize(maxTasks);truncated=true;}
 std::cout<<"],\"usage_truncated\":"<<(truncated?"true":"false")<<",\"usage_observations\":[";comma=false;
 for(const auto& u:usage){const auto& r=*u.response;const auto model=r.model?hmac(salt,"model"+sep+HARNESS_NAME+sep+r.provider.value_or("")+sep+*r.model):"";emitComma();
  std::cout<<"{\"harness\":\"" HARNESS_NAME "\",\"response_key\":\""<<u.key<<"\",\"session_key\":\""<<u.session<<"\",\"model_key\":"<<(model.empty()?"null":"\""+model+"\"")<<",\"end_ms\":"<<r.endMs<<",\"input\":"<<nvl(r.tokens.input)<<",\"output\":"<<nvl(r.tokens.output)<<",\"cache_read\":"<<nvl(r.tokens.cachedInput)<<",\"cache_write\":"<<nvl(r.tokens.cacheWriteInput)<<",\"reasoning\":"<<nvl(r.tokens.reasoning)<<"}";
 }
 std::cout<<"],\"project_identity_scope\":\""<<(persistent?"device_local":"service_run")<<"\",\"task_capable_modules\":["
#if !defined(CLI_GRAPH_ADAPTER_KIMI)
 <<"\"" HARNESS_NAME "\""
#endif
 <<"],\"task_truncated\":"<<(truncated?"true":"false")<<",\"task_events\":[";comma=false;
 std::set<std::pair<std::string,std::string>> taskKeys;
 for(const auto& task:tasks){taskKeys.insert({task.session,task.key});emitComma();std::cout<<"{\"harness\":\"" HARNESS_NAME "\",\"session_key\":\""<<task.session<<"\",\"task_key\":\""<<task.key<<"\",\"event_key\":\""<<task.event<<"\",\"kind\":\""<<kind(task.marker->kind)<<"\",\"occurred_at_ms\":"<<task.marker->timestampMs<<",\"source_order\":"<<task.marker->sourceOrder<<"}";}
 std::cout<<"],\"usage_task_bindings\":[";comma=false;
 #if defined(CLI_GRAPH_ADAPTER_DSH)
 for(const auto& u:usage){if(!u.response->graphTurnKey)continue;const auto k=hmac(salt,"task"+sep+HARNESS_NAME+sep+u.session+sep+*u.response->graphTurnKey);if(!taskKeys.contains({u.session,k}))continue;emitComma();std::cout<<"{\"harness\":\"" HARNESS_NAME "\",\"response_key\":\""<<u.key<<"\",\"session_key\":\""<<u.session<<"\",\"task_key\":\""<<k<<"\",\"evidence\":\"explicit_response_turn\"}";}
#endif
 std::cout<<"],\"project_bindings\":[";comma=false;
 for(const auto& s:sessions){const auto& cwd=s.p->parser.cwdPath();if(!cwd||cwd->empty()||cwd->size()>32768||cwd->find('\0')!=std::string::npos||!fs::path(*cwd).is_absolute())continue;emitComma();std::cout<<"{\"harness\":\"" HARNESS_NAME "\",\"session_key\":\""<<s.session<<"\",\"project_key\":\""<<hmac(projectSalt,"workspace"+sep+fs::path(*cwd).lexically_normal().generic_string())<<"\",\"evidence\":\"explicit_session_workspace\"}";}
 std::cout<<"],\"session_links\":[";comma=false;
 for(const auto& s:sessions){const auto sid=threadId(s.p->parser),parent=parentId(s.p->parser);if(!sid||!parent||byThread[*sid].size()!=1||!byThread.contains(*parent)||byThread[*parent].size()!=1||byThread[*parent][0]==s.session)continue;emitComma();std::cout<<"{\"harness\":\"" HARNESS_NAME "\",\"parent_session_key\":\""<<byThread[*parent][0]<<"\",\"child_session_key\":\""<<s.session<<"\",\"evidence\":\"explicit_parent_session_header\"}";}
 std::cout<<"]}"<<std::endl;
}
}
int main(int argc,char**argv){
 try{
  int count=1;if(argc==3&&std::string(argv[1])=="--watch"){const std::string v=argv[2];std::size_t used=0;count=std::stoi(v,&used);if(used!=v.size()||count<1||count>120)return 2;}else if(argc!=1)return 2;
  std::string salt=env("AI_CLI_GRAPH_SESSION_SALT"),project=env("AI_CLI_GRAPH_PROJECT_SALT");bool persistent=!project.empty();
  if(salt.empty())salt=randomKey();if(!validSalt(salt)||(persistent&&!validSalt(project)))return 2;if(!persistent)project=salt;
  std::string h=env(ADAPTER_HOME);if(h.empty()){const auto home=env("HOME");if(home.empty()||!fs::path(home).is_absolute())return 2;h=(fs::path(home)/ADAPTER_FALLBACK).string();}
  fs::path root=fs::path(h)/"sessions";if(!root.is_absolute())return 2;root=root.lexically_normal();
  std::map<std::string,std::unique_ptr<Track>> tracked;const auto instance=randomKey().substr(0,32);bool partial=false;
  for(int i=1;i<=count;++i){
   std::error_code ec;const auto canonical=fs::canonical(root,ec);bool available=!ec&&canonical==root&&fs::is_directory(root,ec);
   if(available&&(i==1||i%5==0)){
    partial=false;const auto entries=discover(root,partial);std::set<std::string> present;std::size_t budget=maxReadBytes;
    for(const auto& e:entries){const auto file=e.path.string();present.insert(file);if(!tracked.contains(file))tracked[file]=std::make_unique<Track>(file);if(!readFile(tracked[file],root,budget)){tracked.erase(file);partial=true;}}
    for(auto it=tracked.begin();it!=tracked.end();)if(!present.contains(it->first)){it=tracked.erase(it);}else ++it;
   }else if(!available){tracked.clear();partial=true;}
   output(salt,project,persistent,instance,i,available,partial,tracked);
   if(i<count)std::this_thread::sleep_for(std::chrono::seconds(1));
  }
  return 0;
 }catch(...){std::cerr<<"ISOLATED_SESSION_ADAPTER_FAILED\n";return 1;}
}
