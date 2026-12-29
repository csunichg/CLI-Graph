using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using AgentSpeed.Core;
using AgentSpeed.Core.MinimaxCode;
using AgentSpeed.Core.Parsing;
using AgentSpeed.Core.Work;

return MinimaxSession.Run(args);
internal static class MinimaxSession
{
 private const string Vendor="minimax-code";private const int MaxDb=8,MaxSessions=200,MaxRows=6000,MaxUsage=1000,MaxJson=2*1024*1024;
 private sealed record Result(MinimaxCodeAgent[] Agents,ParsedResponse[] Responses,bool Partial);
 private sealed class Sink:IMinimaxCodeSink
 {
  internal readonly Dictionary<string,ParsedResponse> Rows=new(StringComparer.Ordinal);
  public void OnResponse(ParsedResponse r,bool completion,string? stepKey=null){if(r.Final&&r.Source==SourceKind.MinimaxCode&&Ms(r.EndMs)!=null&&!string.IsNullOrEmpty(r.Key))Rows[r.Key]=r;}
  public void OnCallResult(string agentId,WorkAction action){}
 }
 private static long? Ms(long? value)=>value is >0 and <253402300800000?value:null;
 private static long? Num(long n)=>n>0&&n<=TokenCounts.MaxValue?n:null;
 private static bool Salt(string s)=>s.Length==64&&s.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
 private static string Key(byte[] salt,params string[] fields)=>Convert.ToHexStringLower(HMACSHA256.HashData(salt,Encoding.UTF8.GetBytes(string.Join('\0',fields))));
 private static bool Missing(string p)
 {
  try{_ = File.GetAttributes(p);return false;}
  catch(FileNotFoundException){return true;}catch(DirectoryNotFoundException){return true;}
 }
 private static List<string> Discover(string home,string first,ref bool partial)
 {
  List<string> roots=[first];var count=0;
  if(SafeTranscript.PlainPath(home))try{
   foreach(var p in Directory.EnumerateFileSystemEntries(home))
   {
    if(++count>20000){partial=true;break;}
    var name=Path.GetFileName(p);
    if(Regex.IsMatch(name,@"^\.minimax-[A-Za-z0-9][A-Za-z0-9._-]{0,63}$",RegexOptions.CultureInvariant)&&!name.EndsWith('.')&&!name.Contains(".."))roots.Add(p);
   }
  }catch{partial=true;}
  else partial=true;
  var files=new List<string>();
  foreach(var d in roots.Distinct(StringComparer.OrdinalIgnoreCase))
  {
   var p=Path.Combine(d,"v2","sqlite","runtime-state.sqlite");
   try{
    if(Missing(p))continue;
    if(!SafeTranscript.PlainPath(p)){partial=true;continue;}
    if(files.Count>=MaxDb){partial=true;break;}files.Add(p);
   }catch{partial=true;}
  }
  return files;
 }
 // Double-read both exact files through validated handles. Windows timestamps
 // alone may not prove stability while another process holds an open writer.
 private static byte[]? Image(string db,ref long budget,ref bool partial)
 {
  string wal=db+"-wal",journal=db+"-journal";byte[]? a=null,b=null,c=null,d=null;
  bool NoJournal(){if(Missing(journal))return true;return SafeTranscript.PlainPath(journal)&&new FileInfo(journal).Length==0;}
  byte[]? ReadOptional(string p,ref long current)=>Missing(p)?[]:SafeTranscript.Read(p,ref current);
  try{
   if(!NoJournal())return null;
   a=SafeTranscript.Read(db,ref budget);b=ReadOptional(wal,ref budget);
   if(a is null||b is null)return null;
   c=SafeTranscript.Read(db,ref budget);d=ReadOptional(wal,ref budget);
   if(c is null||d is null||!a.AsSpan().SequenceEqual(c)||!b.AsSpan().SequenceEqual(d)||!NoJournal())return null;
   return WalImage.Merge(a,b,ref partial);
  }finally{foreach(var v in new[]{a,b,c,d})if(v is not null)Array.Clear(v);}
 }
 private static bool Table(MemorySqlite db,string name)
 {
  using var q=db.Prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name IN ('local_runtime_sessions','local_runtime_token_usage','local_runtime_message_rows','local_runtime_turn_ingress')");
  while(q.Next())if(q.String(0)==name)return q.String(1) is {} schema&&!schema.TrimStart().StartsWith("CREATE VIRTUAL TABLE",StringComparison.OrdinalIgnoreCase);
  return false;
 }
 private static string? Model(byte[]? bytes)
 {
  if(bytes is null)return null;
  try{using var doc=JsonDocument.Parse(bytes);return doc.RootElement.ValueKind==JsonValueKind.Object&&doc.RootElement.TryGetProperty("effectiveModel",out var model)&&model.ValueKind==JsonValueKind.String?model.GetString():null;}
  catch(JsonException){return null;}
  finally{Array.Clear(bytes);}
 }
 private static Result Parse(byte[] image,string location)
 {
  using var db=new MemorySqlite(image);bool partial=false;var state=new MinimaxCodeSessions(location,new Deduper());
  foreach(var table in new[]{"local_runtime_sessions","local_runtime_token_usage","local_runtime_message_rows"})if(!Table(db,table))throw new InvalidDataException();
  int n=0;
  using(var q=db.Prepare("SELECT session_id,parent_session_id,workspace_dir,CASE WHEN typeof(extra_data_json)='text' AND length(CAST(extra_data_json AS BLOB))<=524288 THEN extra_data_json END,updated_at_ms FROM local_runtime_sessions ORDER BY updated_at_ms DESC,session_id LIMIT 201"))
   while(q.Next()){
    if(n++>=MaxSessions){partial=true;break;}if(q.String(0) is not {} id){partial=true;continue;}
    state.AddSession(new(id,MinimaxCodePaths.Trimmed(q.String(1)),q.String(2),Model(q.Bytes(3,524288)),Ms(q.Number(4))));
   }
  n=0;
  using(var q=db.Prepare("SELECT msg_id,session_id FROM local_runtime_message_rows ORDER BY id LIMIT 6001"))
   while(q.Next()){
    if(n++>=MaxRows){partial=true;break;}
    if(q.String(0) is {} msg&&q.String(1) is {} sid)state.SetOwner(msg,sid);
   }
  List<MinimaxCodeMessage> messages=[];int parsedBytes=0;n=0;
  using(var q=db.Prepare("SELECT id,session_id,msg_id,role,turn_id,created_at_ms,CASE WHEN typeof(data_json)='text' AND length(CAST(data_json AS BLOB))<=2097152 THEN data_json END FROM local_runtime_message_rows ORDER BY id DESC LIMIT 6001"))
   while(q.Next()){
    if(n++>=MaxRows){partial=true;break;}
    if(q.String(1) is not {} id||!state.Sessions.ContainsKey(id))continue;
    if(q.Number(0) is not {} rowId){partial=true;continue;}
    var raw=q.Bytes(6,MaxJson);MinimaxCodeData? data=null;
    if(raw is not null){try{if(parsedBytes+raw.Length>32*1024*1024){partial=true;break;}parsedBytes+=raw.Length;data=MinimaxCodeData.Parse(raw,q.String(3));}finally{Array.Clear(raw);}}
    var time=Ms(q.Number(5));if(data is null||time is null)partial=true;
    messages.Add(new(rowId,id,q.String(2)??"",q.String(4),time,data));
   }
  messages.Sort((a,b)=>a.Id.CompareTo(b.Id));
  n=0;List<MinimaxCodeToken> tokens=[];
  using(var q=db.Prepare("SELECT id,session_id,turn_id,model,ts,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens FROM local_runtime_token_usage ORDER BY id DESC LIMIT 6001"))
   while(q.Next()){
    if(n++>=MaxRows){partial=true;break;}if(q.String(1) is not {} id||!state.Sessions.ContainsKey(id))continue;
    if(q.Number(0) is not {} rowId||Ms(q.Number(4)) is not {} time){partial=true;continue;}
    long Token(int column)=>TokenCounts.Clamp(q.Number(column)??0);
    tokens.Add(new(rowId,id,q.String(2),q.String(3),time,new(Token(5),Token(6),Token(7),Token(8))));
   }
  tokens.Sort((a,b)=>a.Id.CompareTo(b.Id));n=0;List<MinimaxCodeIngress> ingress=[];
  if(Table(db,"local_runtime_turn_ingress"))
  {
   using var q=db.Prepare("SELECT turn_id,session_id,status,completed_at_ms FROM local_runtime_turn_ingress ORDER BY completed_at_ms DESC LIMIT 6001");
   while(q.Next()){if(n++>=MaxRows){partial=true;break;}if(q.String(1) is {} id&&state.Sessions.ContainsKey(id))ingress.Add(new(q.String(0),id,q.String(2),Ms(q.Number(3))));}
  }
  var sink=new Sink();state.Apply(new(messages,[],tokens,ingress,new(StringComparer.Ordinal)),sink,true);
  return new(state.Agents.ToArray(),sink.Rows.Values.ToArray(),partial||state.MalformedRows>0);
 }
 private static object Snapshot(List<Result> sources,bool available,bool partial,byte[] salt,byte[] project,bool persistent,string instance,int seq)
 {
  long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
  partial|=sources.Any(s=>s.Partial);
  var groups=sources.SelectMany(s=>s.Agents).GroupBy(a=>a.SessionId,StringComparer.Ordinal).ToArray();partial|=groups.Any(g=>g.Count()!=1);
  var agents=groups.Where(g=>g.Count()==1).Select(g=>g.First()).OrderByDescending(a=>a.LastLineMs??0).ToArray();
  if(agents.Length>MaxSessions)partial=true;agents=agents.Take(MaxSessions).ToArray();
  var ids=agents.ToDictionary(a=>a.Id,a=>Key(salt,Vendor,a.Id),StringComparer.Ordinal);
  var rows=sources.SelectMany(s=>s.Responses).Where(r=>ids.ContainsKey(r.AgentId)).GroupBy(r=>r.Key,StringComparer.Ordinal).ToArray();
  partial|=rows.Any(g=>g.Count()!=1);
  var response=rows.Where(g=>g.Count()==1).Select(g=>g.First()).Where(r=>r.Tokens.Input>0||r.Tokens.Output>0||r.Tokens.CachedInput>0||r.Tokens.CacheWriteInput>0).OrderByDescending(r=>r.EndMs).ToArray();
  if(response.Length>MaxUsage)partial=true;
  string Phase(MinimaxCodeAgent a)=>a.LastLineMs is not {} time||time>now||now-time>120000?"unknown":a.Phase switch{AgentPhase.Generating=>"generating",AgentPhase.Tools=>"tools",AgentPhase.Idle=>"idle",_=>"unknown"};
  List<object> projects=[];
  foreach(var a in agents)
   if(a.CwdPath is {Length:>0 and <=32768} cwd&&Path.IsPathFullyQualified(cwd))try{projects.Add(new{harness=Vendor,session_key=ids[a.Id],project_key=Key(project,"workspace",Path.TrimEndingDirectorySeparator(Path.GetFullPath(cwd)).ToLowerInvariant()),evidence="explicit_session_workspace"});}catch(ArgumentException){}
  return new{kind="p1_session_snapshot",collector_instance_id=instance,sequence=seq,observed_at_ms=now,state=available?"running":"no_sources",scope="module-scoped-v1",enabled_modules=new[]{Vendor},
   observations=agents.Select(a=>new{harness=Vendor,session_key=ids[a.Id],phase=Phase(a)}).ToArray(),usage_truncated=partial,
   usage_observations=response.Take(MaxUsage).Select(r=>new{harness=Vendor,response_key=Key(salt,"usage",Vendor,r.Key),session_key=ids[r.AgentId],model_key=r.Model is null?null:Key(salt,"model",Vendor,r.Provider??"",r.Model),end_ms=r.EndMs,input=Num(r.Tokens.Input),output=Num(r.Tokens.Output),cache_read=Num(r.Tokens.CachedInput),cache_write=Num(r.Tokens.CacheWriteInput),reasoning=Num(r.Tokens.Reasoning)}).ToArray(),
   project_identity_scope=persistent?"device_local":"service_run",task_capable_modules=Array.Empty<string>(),task_truncated=partial,task_events=Array.Empty<object>(),usage_task_bindings=Array.Empty<object>(),project_bindings=projects.ToArray(),session_links=Array.Empty<object>()};
 }
 public static int Run(string[] args)
 {
  try{
   if(!OperatingSystem.IsWindows())return 2;
   int count=1;string? fixture=null;
   for(int i=0;i<args.Length;i++)if(args[i]=="--watch"&&i+1<args.Length&&int.TryParse(args[++i],out var n)&&n is >=1 and <=120)count=n;else if(args[i]=="--fixture-home"&&i+1<args.Length&&fixture is null)fixture=Path.GetFullPath(args[++i]);else return 2;
   if(fixture is not null&&(!fixture.StartsWith(Path.GetFullPath("build")+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||!SafeTranscript.PlainPath(fixture)||!Directory.Exists(fixture)))return 2;
   var home=fixture??Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);if(!Path.IsPathFullyQualified(home))return 2;
   var configured=fixture is null?MinimaxCodePaths.Trimmed(Environment.GetEnvironmentVariable("MINIMAX_DATA_DIR"))??MinimaxCodePaths.Trimmed(Environment.GetEnvironmentVariable("MAVIS_DATA_DIR")):null;
   var root=configured??Path.Combine(home,".minimax");if(!Path.IsPathFullyQualified(root))return 2;root=Path.GetFullPath(root);
   var s=Environment.GetEnvironmentVariable("AI_CLI_GRAPH_SESSION_SALT")??Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
   var p=Environment.GetEnvironmentVariable("AI_CLI_GRAPH_PROJECT_SALT");if(!Salt(s)||p is not null&&!Salt(p))return 2;
   byte[] salt=Encoding.UTF8.GetBytes(s),project=Encoding.UTF8.GetBytes(p??s);var instance=Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
   List<Result> sources=[];bool available=false,partial=false;
   for(int seq=1;seq<=count;seq++){
    if(seq==1||seq%5==0){sources.Clear();available=false;partial=false;long budget=128L*1024*1024;
     foreach(var file in Discover(home,root,ref partial))try{var image=Image(file,ref budget,ref partial);if(image is null){partial=true;continue;}sources.Add(Parse(image,file));available=true;}catch{partial=true;}
    }
    Console.WriteLine(JsonSerializer.Serialize(Snapshot(sources,available,partial,salt,project,p is not null,instance,seq)));if(seq<count)Thread.Sleep(1000);
   }
   return 0;
  }catch{Console.Error.WriteLine("ISOLATED_WINDOWS_MINIMAX_FAILED");return 1;}
 }
}
