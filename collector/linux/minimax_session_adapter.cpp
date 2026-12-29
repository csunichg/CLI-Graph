// Standalone MiniMax session adapter. Only exact runtime-state.sqlite sources.
// Source data is never opened by SQLite; it receives a stable, bounded in-RAM
// DB+WAL snapshot. Only normalized anonymous metadata is emitted.
#include "agentspeed/minimax_state.hpp"
#include "agentspeed/json.hpp"
#include "agentspeed/text.hpp"
#include <openssl/hmac.h>
#include <openssl/rand.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <filesystem>
#include <fcntl.h>
#include <iomanip>
#include <iostream>
#include <map>
#include <optional>
#include <set>
#include <sstream>
#include <stdexcept>
#include <sys/stat.h>
#include <sys/prctl.h>
#include <thread>
#include <unistd.h>
#include "minimax_memory_vfs.hpp"
namespace fs=std::filesystem;
using namespace agentspeed;
using namespace agentspeed::minimax;
using graph_minimax::Bytes;
namespace {
constexpr std::size_t maxDb=8,maxTotal=128u<<20,maxSessions=200,maxRows=6000,maxJson=2u<<20,maxUsage=1000;
const std::string vendor="minimax-code",sep(1,'\0');
std::int64_t now(){return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();}
std::string hex(const unsigned char* b,std::size_t n){std::ostringstream out;out<<std::hex<<std::setfill('0');for(std::size_t i=0;i<n;++i)out<<std::setw(2)<<static_cast<unsigned>(b[i]);return out.str();}
std::string randomKey(){std::array<unsigned char,32>b{};if(RAND_bytes(b.data(),b.size())!=1)throw std::runtime_error("RANDOM");return hex(b.data(),b.size());}
bool validSalt(const std::string& s){return s.size()==64&&std::all_of(s.begin(),s.end(),[](char c){return (c>='0'&&c<='9')||(c>='a'&&c<='f');});}
std::string hmac(const std::string& salt,const std::string& text){unsigned char d[EVP_MAX_MD_SIZE];unsigned n=0;if(!HMAC(EVP_sha256(),salt.data(),static_cast<int>(salt.size()),reinterpret_cast<const unsigned char*>(text.data()),text.size(),d,&n))throw std::runtime_error("HMAC");return hex(d,n);}
std::string env(const char* key){const auto* s=std::getenv(key);return s?std::string(s):std::string();}
std::string nvl(std::int64_t n){return n>0&&n<=TokenCounts::kMax?std::to_string(n):"null";}
struct Fd {
 int value=-1;explicit Fd(int x=-1):value(x){}~Fd(){if(value>=0)::close(value);}
 Fd(const Fd&)=delete;Fd& operator=(const Fd&)=delete;
 Fd(Fd&& r)noexcept:value(r.value){r.value=-1;}
 Fd& operator=(Fd&& r)noexcept{if(this!=&r){if(value>=0)::close(value);value=r.value;r.value=-1;}return *this;}
};
bool same(const struct stat&a,const struct stat&b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size&&a.st_mtim.tv_sec==b.st_mtim.tv_sec&&a.st_mtim.tv_nsec==b.st_mtim.tv_nsec&&a.st_ctim.tv_sec==b.st_ctim.tv_sec&&a.st_ctim.tv_nsec==b.st_ctim.tv_nsec&&a.st_nlink==b.st_nlink;}
bool plain(const struct stat& s){return S_ISREG(s.st_mode)&&s.st_nlink==1&&s.st_size>=0&&static_cast<std::uint64_t>(s.st_size)<=graph_minimax::maxImage;}
// Resolve directories one component at a time: no symlinked ancestor, and
// keep the SQLite directory descriptor pinned throughout copying.
Fd openDir(const fs::path& p){
 if(!p.is_absolute()||p.lexically_normal()!=p)return Fd();
 Fd dir(::open("/",O_DIRECTORY|O_RDONLY|O_CLOEXEC));if(dir.value<0)return Fd();
 for(const auto& part:p.relative_path()){
  Fd next(::openat(dir.value,part.c_str(),O_DIRECTORY|O_RDONLY|O_CLOEXEC|O_NOFOLLOW));if(next.value<0)return Fd();dir=std::move(next);
 }
 return dir;
}
struct Captured {Bytes data;struct stat stamp{};bool present=false;};
bool statAt(int dir,const char* name,struct stat& st,bool& present){
 if(::fstatat(dir,name,&st,AT_SYMLINK_NOFOLLOW)==0){present=true;return plain(st);}
 if(errno==ENOENT){present=false;return true;}return false;
}
bool readAt(int dir,const char* name,Captured& out,std::size_t& budget,bool required){
 if(!statAt(dir,name,out.stamp,out.present)||(!out.present&&required))return false;
 if(!out.present)return true;
 if(static_cast<std::uint64_t>(out.stamp.st_size)>budget)return false;
 Fd fd(::openat(dir,name,O_RDONLY|O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK));struct stat before{},after{};
 if(fd.value<0||::fstat(fd.value,&before)!=0||!plain(before)||!same(out.stamp,before))return false;
 out.data.resize(static_cast<std::size_t>(before.st_size));
 std::size_t off=0;while(off<out.data.size()){const auto count=::pread(fd.value,out.data.data()+off,out.data.size()-off,off);if(count<=0)return false;off+=count;}
 budget-=out.data.size();
 return ::fstat(fd.value,&after)==0&&same(before,after);
}
bool unchanged(int dir,const char* name,const Captured& c){
 struct stat s{};bool present=false;return statAt(dir,name,s,present)&&present==c.present&&(!present||same(s,c.stamp));
}
bool noJournal(int dir){struct stat s{};bool present=false;return statAt(dir,"runtime-state.sqlite-journal",s,present)&&(!present||s.st_size==0);}
struct Image{Bytes db,wal;};
std::optional<Image> capture(const fs::path& file,std::size_t& budget){
 auto dir=openDir(file.parent_path());if(dir.value<0||!noJournal(dir.value))return std::nullopt;
 Captured main,wal;
 if(!readAt(dir.value,"runtime-state.sqlite",main,budget,true)||!readAt(dir.value,"runtime-state.sqlite-wal",wal,budget,false))return std::nullopt;
 if(!unchanged(dir.value,"runtime-state.sqlite",main)||!unchanged(dir.value,"runtime-state.sqlite-wal",wal)||!noJournal(dir.value))return std::nullopt;
 if(main.data.size()<100||std::memcmp(main.data.data(),"SQLite format 3\0",16)!=0)return std::nullopt;
 if(!wal.data.empty()&&(wal.data.size()<32||wal.data[0]!=0x37||wal.data[1]!=0x7f||wal.data[2]!=0x06||(wal.data[3]!=0x82&&wal.data[3]!=0x83)))return std::nullopt;
 return Image{std::move(main.data),std::move(wal.data)};
}
bool profile(std::string_view n){
 constexpr std::string_view prefix=".minimax-";if(!n.starts_with(prefix))return false;n.remove_prefix(prefix.size());
 auto alnum=[](char c){return (c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9');};
 return !n.empty()&&n.size()<=64&&alnum(n.front())&&n.back()!='.'&&n.find("..")==std::string_view::npos&&std::all_of(n.begin(),n.end(),[&](char c){return alnum(c)||c=='.'||c=='_'||c=='-';});
}
std::vector<fs::path> discover(const fs::path& home,const fs::path& explicitRoot,bool& partial){
 std::vector<fs::path> roots{explicitRoot};std::error_code ec;
 // The directory listing sees names, not unrelated file contents.
 if(openDir(home).value>=0){
  std::size_t walked=0;for(fs::directory_iterator it(home,fs::directory_options::skip_permission_denied,ec),end;it!=end&&!ec;it.increment(ec)){
   if(++walked>20000){partial=true;break;}
   if(profile(it->path().filename().string()))roots.push_back(it->path());
  }
  if(ec)partial=true;
 }
 if(roots.size()>1)std::sort(roots.begin()+1,roots.end());
 std::vector<fs::path> found;std::set<fs::path> seen;
 for(const auto& root:roots){
  const auto p=root/"v2/sqlite/runtime-state.sqlite";if(!seen.insert(p).second)continue;
  std::error_code er;const auto status=fs::symlink_status(p,er);
  if(er==std::errc::no_such_file_or_directory||status.type()==fs::file_type::not_found)continue;
  if(er||!fs::is_regular_file(status)){partial=true;continue;}
  if(found.size()>=maxDb){partial=true;break;}found.push_back(p);
 }
 return found;
}
struct Db {
 graph_minimax::MemoryVfs memory;sqlite3* p=nullptr;std::int64_t deadline=0;
 explicit Db(Image image):memory(std::move(image.db),std::move(image.wal)){
  if(sqlite3_open_v2(memory.mainName(),&p,SQLITE_OPEN_READWRITE|SQLITE_OPEN_NOMUTEX,memory.vfs.zName)!=SQLITE_OK){if(p)sqlite3_close(p);p=nullptr;throw std::runtime_error("OPEN");}
  try{
   sqlite3_db_config(p,SQLITE_DBCONFIG_DEFENSIVE,1,nullptr);
   sqlite3_db_config(p,SQLITE_DBCONFIG_TRUSTED_SCHEMA,0,nullptr);
   sqlite3_db_config(p,SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION,0,nullptr);
   sqlite3_limit(p,SQLITE_LIMIT_LENGTH,static_cast<int>(maxJson+65536));
   sqlite3_limit(p,SQLITE_LIMIT_SQL_LENGTH,16384);
   sqlite3_limit(p,SQLITE_LIMIT_COLUMN,64);
   sqlite3_limit(p,SQLITE_LIMIT_ATTACHED,0);
   sqlite3_limit(p,SQLITE_LIMIT_VDBE_OP,100000);
   deadline=now()+1500;sqlite3_progress_handler(p,10000,[](void* d){return now()>static_cast<Db*>(d)->deadline?1:0;},this);
   if(sqlite3_exec(p,"PRAGMA temp_store=MEMORY; PRAGMA query_only=ON;",nullptr,nullptr,nullptr)!=SQLITE_OK)throw std::runtime_error("PRAGMA");
   // Only our prepared SELECTs may run, no triggers/views/extensions, and
   // never columns of an unrelated table. Schema lookup is read-only.
   sqlite3_set_authorizer(p,[](void*,int action,const char* table,const char*,const char* database,const char* trigger)->int{
    if(trigger|| (database&&std::string_view(database)!="main"))return SQLITE_DENY;
    if(action==SQLITE_SELECT||action==SQLITE_FUNCTION)return SQLITE_OK;
    if(action==SQLITE_READ&&table){const std::string_view x=table;return (x=="sqlite_master"||x=="sqlite_schema"||x=="local_runtime_sessions"||x=="local_runtime_message_rows"||x=="local_runtime_token_usage"||x=="local_runtime_turn_ingress")?SQLITE_OK:SQLITE_DENY;}
    return SQLITE_DENY;
   },nullptr);
  }catch(...){sqlite3_close(p);p=nullptr;throw;}
 }
 ~Db(){if(p)sqlite3_close(p);}
};
struct Query{
 sqlite3_stmt* p=nullptr;
 Query(Db& db,const char* sql){if(sqlite3_prepare_v2(db.p,sql,-1,&p,nullptr)!=SQLITE_OK){if(p)sqlite3_finalize(p);throw std::runtime_error("SCHEMA");}}
 ~Query(){if(p)sqlite3_finalize(p);}
 bool next(){const int code=sqlite3_step(p);if(code==SQLITE_ROW)return true;if(code==SQLITE_DONE)return false;throw std::runtime_error("QUERY");}
 std::optional<std::string> text(int i,std::size_t max=32768){if(sqlite3_column_type(p,i)!=SQLITE_TEXT)return std::nullopt;const auto n=sqlite3_column_bytes(p,i);const auto* s=sqlite3_column_text(p,i);if(!s||n<=0||static_cast<std::size_t>(n)>max||std::memchr(s,0,n))return std::nullopt;return std::string(reinterpret_cast<const char*>(s),n);}
 std::optional<std::int64_t> numeric(int i){const int t=sqlite3_column_type(p,i);if(t==SQLITE_INTEGER)return sqlite3_column_int64(p,i);if(t==SQLITE_FLOAT){const double n=sqlite3_column_double(p,i);if(std::isfinite(n)&&n>=-9007199254740991.0&&n<=9007199254740991.0)return static_cast<std::int64_t>(n);}return std::nullopt;}
 std::int64_t token(int i){const auto n=numeric(i);return n?std::clamp<std::int64_t>(*n,0,TokenCounts::kMax):0;}
};
struct Result{std::vector<Agent> agents;std::vector<ParsedResponse> usage;bool partial=false;};
bool table(Db& db,std::string_view name){
 Query q(db,"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('local_runtime_sessions','local_runtime_token_usage','local_runtime_message_rows','local_runtime_turn_ingress')");
 while(q.next())if(q.text(0)==name)return true;return false;
}
std::optional<std::int64_t> validMs(std::optional<std::int64_t> ms){if(ms&&*ms>0&&*ms<253402300800000LL)return ms;return std::nullopt;}
Result parse(Image image,const std::string& location){
 Db db(std::move(image));Result result;Deduper keys;State state(location,keys);
 for(const auto name:{"local_runtime_sessions","local_runtime_token_usage","local_runtime_message_rows"})if(!table(db,name))throw std::runtime_error("UNSUPPORTED_SCHEMA");
 Batch batch;std::size_t n=0;
 {Query q(db,"SELECT session_id,parent_session_id,workspace_dir,CASE WHEN typeof(extra_data_json)='text' AND length(CAST(extra_data_json AS BLOB))<=524288 THEN extra_data_json END,updated_at_ms FROM local_runtime_sessions ORDER BY updated_at_ms DESC,session_id LIMIT 201");
 while(q.next()){if(n++>=maxSessions){result.partial=true;break;}auto id=q.text(0);if(!id){result.partial=true;continue;}
  SessionRow row;row.id=*id;row.parentId=q.text(1);row.cwd=q.text(2);row.updatedMs=validMs(q.numeric(4));if(auto extra=q.text(3,524288)){json::Document doc;if(doc.parse(*extra)&&doc.root().isObject())row.model=doc.root()["effectiveModel"].nonEmptyString();}
  state.addSession(row);
 }}
 // Stable row order preserves the pinned upstream normalization, including
 // message-ID deduplication, step/ledger matching and advisor usage.
 n=0;{Query q(db,"SELECT msg_id,session_id FROM local_runtime_message_rows ORDER BY id LIMIT 6001");
 while(q.next()){if(n++>=maxRows){result.partial=true;break;}auto m=q.text(0),s=q.text(1);if(m&&s)state.owners().add(*m,*s);}}
 n=0;std::size_t parsedBytes=0;
 {Query q(db,"SELECT id,session_id,msg_id,role,turn_id,created_at_ms,CASE WHEN typeof(data_json)='text' AND length(CAST(data_json AS BLOB))<=2097152 THEN data_json END FROM local_runtime_message_rows ORDER BY id DESC LIMIT 6001");
 while(q.next()){if(n++>=maxRows){result.partial=true;break;}auto s=q.text(1);if(!s||!state.knows(*s))continue;auto id=q.numeric(0);if(!id){result.partial=true;continue;}
  MessageRow row;row.id=*id;row.sessionId=s;row.msgId=q.text(2);auto role=q.text(3);row.turnId=q.text(4);row.timeMs=validMs(q.numeric(5));
  if(auto raw=q.text(6,maxJson)){if(raw->size()>32u*1024*1024-parsedBytes){result.partial=true;break;}parsedBytes+=raw->size();row.message=Message::parse(role,*raw);}
  if(!row.message||!row.timeMs)result.partial=true;
  batch.messages.push_back(std::move(row));
 }}
 std::sort(batch.messages.begin(),batch.messages.end(),[](const auto&a,const auto&b){return a.id<b.id;});
 n=0;{Query q(db,"SELECT id,session_id,turn_id,model,ts,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens FROM local_runtime_token_usage ORDER BY id DESC LIMIT 6001");
 while(q.next()){if(n++>=maxRows){result.partial=true;break;}auto s=q.text(1);if(!s||!state.knows(*s))continue;auto id=q.numeric(0);if(!id){result.partial=true;continue;}TokenRow r;r.id=*id;r.sessionId=s;r.turnId=q.text(2);r.model=q.text(3);r.ts=validMs(q.numeric(4));r.counts={q.token(5),q.token(6),q.token(7),q.token(8)};if(!r.ts)result.partial=true;batch.tokens.push_back(std::move(r));}}
 std::sort(batch.tokens.begin(),batch.tokens.end(),[](const auto&a,const auto&b){return a.id<b.id;});
 if(table(db,"local_runtime_turn_ingress")){
  n=0;Query q(db,"SELECT turn_id,session_id,status,completed_at_ms FROM local_runtime_turn_ingress ORDER BY completed_at_ms DESC LIMIT 6001");
  while(q.next()){if(n++>=maxRows){result.partial=true;break;}auto s=q.text(1);if(!s||!state.knows(*s))continue;batch.turns.push_back({q.text(0),s,q.text(2),validMs(q.numeric(3))});}
 }
 std::set<std::string> touched;auto emitted=state.apply(batch,touched);result.agents=state.agents();
 for(auto& e:emitted)if(e.response&&e.response->source==SourceKind::MiniMaxCode&&e.response->final&&validMs(e.response->endMs))result.usage.push_back(std::move(*e.response));
 if(state.malformedRows())result.partial=true;
 return result;
}
const char* phase(const Agent& a,std::int64_t t){if(!a.lastLineMs||*a.lastLineMs>t||t-*a.lastLineMs>120000)return "unknown";switch(a.phase){case Phase::Generating:return "generating";case Phase::Tools:return "tools";case Phase::Idle:return "idle";}return "unknown";}
void emit(const std::vector<Result>& sources,bool available,bool partial,const std::string& salt,const std::string& projectSalt,bool persistent,const std::string& instance,int seq){
 const auto t=now();std::map<std::string,const Agent*> agents;std::map<std::string,const ParsedResponse*> responses;std::set<std::string> duplicateSessions,duplicateResponses;std::map<std::string,std::string> byRaw;
 for(const auto& source:sources){partial=partial||source.partial;for(const auto& a:source.agents){if(agents.contains(a.sessionId)){duplicateSessions.insert(a.sessionId);partial=true;}else agents[a.sessionId]=&a;}}
 for(const auto& id:duplicateSessions)agents.erase(id);
 if(agents.size()>maxSessions){
  std::vector<std::pair<std::string,const Agent*>> ordered(agents.begin(),agents.end());
  std::sort(ordered.begin(),ordered.end(),[](const auto&a,const auto&b){return a.second->lastLineMs.value_or(0)>b.second->lastLineMs.value_or(0);});
  for(std::size_t i=maxSessions;i<ordered.size();++i)agents.erase(ordered[i].first);partial=true;
 }
 for(const auto& [id,a]:agents)byRaw[a->id]=hmac(salt,vendor+sep+a->id);
 for(const auto& source:sources)for(const auto& r:source.usage){if(!byRaw.contains(r.agentId)||r.key.empty())continue;if(responses.contains(r.key)){if(responses[r.key]->agentId!=r.agentId){duplicateResponses.insert(r.key);partial=true;}else responses[r.key]=&r;}else responses[r.key]=&r;}
 for(const auto& id:duplicateResponses)responses.erase(id);
 std::vector<const ParsedResponse*> usage;for(const auto& [k,r]:responses)if(r->tokens.input>0||r->tokens.output>0||r->tokens.cachedInput>0||r->tokens.cacheWriteInput>0)usage.push_back(r);
 std::sort(usage.begin(),usage.end(),[](const auto*a,const auto*b){return a->endMs>b->endMs;});if(usage.size()>maxUsage){usage.resize(maxUsage);partial=true;}
 std::cout<<"{\"kind\":\"p1_session_snapshot\",\"collector_instance_id\":\""<<instance<<"\",\"sequence\":"<<seq<<",\"observed_at_ms\":"<<t<<",\"state\":\""<<(available?"running":"no_sources")<<"\",\"scope\":\"module-scoped-v1\",\"enabled_modules\":[\"minimax-code\"],\"observations\":[";
 bool comma=false;auto delim=[&]{if(comma)std::cout<<",";comma=true;};
 for(const auto& [id,a]:agents){delim();std::cout<<"{\"harness\":\"minimax-code\",\"session_key\":\""<<byRaw[a->id]<<"\",\"phase\":\""<<phase(*a,t)<<"\"}";}
 std::cout<<"],\"usage_truncated\":"<<(partial?"true":"false")<<",\"usage_observations\":[";comma=false;
 for(const auto* r:usage){delim();const auto model=r->model?hmac(salt,"model"+sep+vendor+sep+r->provider.value_or("")+sep+*r->model):"";
  std::cout<<"{\"harness\":\"minimax-code\",\"response_key\":\""<<hmac(salt,"usage"+sep+vendor+sep+r->key)<<"\",\"session_key\":\""<<byRaw[r->agentId]<<"\",\"model_key\":"<<(model.empty()?"null":"\""+model+"\"")<<",\"end_ms\":"<<r->endMs<<",\"input\":"<<nvl(r->tokens.input)<<",\"output\":"<<nvl(r->tokens.output)<<",\"cache_read\":"<<nvl(r->tokens.cachedInput)<<",\"cache_write\":"<<nvl(r->tokens.cacheWriteInput)<<",\"reasoning\":"<<nvl(r->tokens.reasoning)<<"}";
 }
 std::cout<<"],\"project_identity_scope\":\""<<(persistent?"device_local":"service_run")<<"\",\"task_capable_modules\":[],\"task_truncated\":"<<(partial?"true":"false")<<",\"task_events\":[],\"usage_task_bindings\":[],\"project_bindings\":[";comma=false;
 for(const auto& [id,a]:agents){const auto& cwd=a->cwdPath;if(!cwd||cwd->empty()||cwd->size()>32768||cwd->find('\0')!=std::string::npos||!fs::path(*cwd).is_absolute())continue;delim();std::cout<<"{\"harness\":\"minimax-code\",\"session_key\":\""<<byRaw[a->id]<<"\",\"project_key\":\""<<hmac(projectSalt,"workspace"+sep+fs::path(*cwd).lexically_normal().generic_string())<<"\",\"evidence\":\"explicit_session_workspace\"}";}
 std::cout<<"],\"session_links\":[]}"<<std::endl;
}
}
int main(int argc,char**argv){
 try{
  // The source DB and WAL are held only in memory, never in core dumps.
  if(::prctl(PR_SET_DUMPABLE,0,0,0,0)!=0)return 1;
  int count=1;if(argc==3&&std::string(argv[1])=="--watch"){std::size_t used=0;std::string v=argv[2];count=std::stoi(v,&used);if(used!=v.size()||count<1||count>120)return 2;}else if(argc!=1)return 2;
  std::string salt=env("AI_CLI_GRAPH_SESSION_SALT"),project=env("AI_CLI_GRAPH_PROJECT_SALT");bool persistent=!project.empty();if(salt.empty())salt=randomKey();if(!validSalt(salt)||(persistent&&!validSalt(project)))return 2;if(!persistent)project=salt;
  fs::path home=env("HOME");if(!home.is_absolute())return 2;home=home.lexically_normal();
  auto configured=text::strip(env("MINIMAX_DATA_DIR"));if(configured.empty())configured=text::strip(env("MAVIS_DATA_DIR"));fs::path root=configured.empty()?home/".minimax":fs::path(configured);
  if(!root.is_absolute())return 2;root=root.lexically_normal();
  const auto instance=randomKey().substr(0,32);std::vector<Result> sources;bool available=false,partial=false;
  for(int i=1;i<=count;++i){
   if(i==1||i%5==0){sources.clear();partial=false;available=false;std::size_t budget=maxTotal;
    for(const auto& file:discover(home,root,partial)){try{auto image=capture(file,budget);if(!image){partial=true;continue;}auto result=parse(std::move(*image),file.string());sources.push_back(std::move(result));available=true;}catch(...){partial=true;}}
   }
   emit(sources,available,partial,salt,project,persistent,instance,i);
   if(i<count)std::this_thread::sleep_for(std::chrono::seconds(1));
  }
  return 0;
 }catch(...){std::cerr<<"MINIMAX_SESSION_ADAPTER_FAILED\n";return 1;}
}
