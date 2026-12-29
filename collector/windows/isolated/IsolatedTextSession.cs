using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AgentSpeed.Core;
using AgentSpeed.Core.Parsing;
using AgentSpeed.Core.IO;
#if CLI_GRAPH_CODEX
using Parser=AgentSpeed.Core.Parsing.CodexParser;
using ZstdSharp;
#elif CLI_GRAPH_DSH
using Parser=AgentSpeed.Core.Parsing.DshParser;
using ZstdSharp;
#elif CLI_GRAPH_KIMI
using Parser=AgentSpeed.Core.Kimi.KimiParser;
#else
#error Only one fixed vendor is allowed
#endif

return IsolatedSession.Run(args);
internal static class IsolatedSession
{
#if CLI_GRAPH_CODEX
    private const string Vendor="codex", HomeVariable="CODEX_HOME", DefaultFolder=".codex";
    private const SourceKind Source=SourceKind.Codex;
    private const bool TaskCapable=true;
    private static bool Named(string n)=>n.StartsWith("rollout-",StringComparison.Ordinal)&&(n.EndsWith(".jsonl",StringComparison.Ordinal)||n.EndsWith(".jsonl.zst",StringComparison.Ordinal));
    private static (string?,string?) Link(Parser p)=>(p.MetaThreadId,p.ParentThreadId);
#elif CLI_GRAPH_DSH
    private const string Vendor="dsh", HomeVariable="DSH_HOME", DefaultFolder=".dsh";
    private const SourceKind Source=SourceKind.DeepSeek;
    private const bool TaskCapable=true;
    private static bool Named(string n)
    {
        const string prefix="session.v";var suffix=n.EndsWith(".jsonl.zstd",StringComparison.Ordinal)?".jsonl.zstd":".jsonl";
        return n.StartsWith(prefix,StringComparison.Ordinal)&&n.EndsWith(suffix,StringComparison.Ordinal)&&n.Length>prefix.Length+suffix.Length&&n[prefix.Length..^suffix.Length].All(c=>c is >= '0' and <= '9');
    }
    private static (string?,string?) Link(Parser p)=>(p.SessionId,p.ParentSession);
#else
    private const string Vendor="kimi-code", HomeVariable="KIMI_CODE_HOME", DefaultFolder=".kimi-code";
    private const SourceKind Source=SourceKind.Kimi;
    private const bool TaskCapable=false;
    private static bool Named(string n)=>n=="wire.jsonl";
    private static (string?,string?) Link(Parser p)=>(null,null);
#endif
    private const int MaxFiles=80,MaxWalk=20000,MaxResponses=1000,MaxTasks=2000;
    private sealed record Track(Parser Parser,Dictionary<string,ParsedResponse> Rows);
    private sealed record Usage(string harness,string response_key,string session_key,string? model_key,long end_ms,long? input,long? output,long? cache_read,long? cache_write,long? reasoning);
    private sealed record Marker(string harness,string session_key,string task_key,string event_key,string kind,long occurred_at_ms,long source_order);
    private sealed class Sink(Parser parser) : IResponseSink, ILineSink
    {
        internal readonly Dictionary<string,ParsedResponse> Rows=new(StringComparer.Ordinal);
        internal bool Partial;
        public void OnLine(ReadOnlySpan<byte> line)=>parser.Feed(line,this);
        public void OnMalformed()=>Partial=true;
        public void OnResponse(ParsedResponse r,bool completed)
        {
            if(r.Source!=Source||!r.Final||r.EndMs<1||r.EndMs>253402300799999||string.IsNullOrEmpty(r.Key))return;
            if(Rows.Count>=100&&!Rows.ContainsKey(r.Key))
            {
                Partial=true;var oldest=Rows.MinBy(x=>x.Value.EndMs);
                if(oldest.Value.EndMs>=r.EndMs)return;
                Rows.Remove(oldest.Key);
            }
            Rows[r.Key]=r;
        }
    }
    private static bool ExactLayout(string root,string file)
    {
#if CLI_GRAPH_KIMI
        var parts=Path.GetRelativePath(root,file).Split(Path.DirectorySeparatorChar,Path.AltDirectorySeparatorChar);
        return parts.Length==5&&parts[2]=="agents"&&parts[4]=="wire.jsonl";
#else
        return true;
#endif
    }
    private static List<string> Discover(string root,ref bool partial)
    {
        var candidates=new List<(string Path,DateTime Modified)>();var pending=new Stack<(string Path,int Depth)>();pending.Push((root,0));int visited=0;
        while(pending.TryPop(out var next))
        {
            try
            {
                foreach(var entry in Directory.EnumerateFileSystemEntries(next.Path))
                {
                    if(++visited>MaxWalk){partial=true;pending.Clear();break;}
                    var a=File.GetAttributes(entry);
                    if((a&FileAttributes.ReparsePoint)!=0)continue;
                    if((a&FileAttributes.Directory)!=0){if(next.Depth<8)pending.Push((entry,next.Depth+1));else partial=true;continue;}
                    if(Named(Path.GetFileName(entry))&&ExactLayout(root,entry))candidates.Add((entry,File.GetLastWriteTimeUtc(entry)));
                }
            }
            catch(Exception e) when(e is IOException or UnauthorizedAccessException){partial=true;}
        }
        if(candidates.Count>MaxFiles)partial=true;
        return candidates.OrderByDescending(c=>c.Modified).ThenBy(c=>c.Path,StringComparer.Ordinal).Take(MaxFiles).Select(c=>c.Path).ToList();
    }
    private static Track? Read(string file,ref long budget,ref bool partial)
    {
        var bytes=SafeTranscript.Read(file,ref budget);
        if(bytes is null){partial=true;return null;}
        var parser=new Parser(file,new Deduper()){GraphMetadataEnabled=true};
        var splitter=new LineSplitter();var sink=new Sink(parser);
        try
        {
#if CLI_GRAPH_CODEX || CLI_GRAPH_DSH
            if(file.EndsWith(".zst",StringComparison.Ordinal)||file.EndsWith(".zstd",StringComparison.Ordinal))
            {
                using var input=new MemoryStream(bytes,false);
                using var decoder=new DecompressionStream(input,1024*1024,checkEndOfStream:true,leaveOpen:true);
                var chunk=new byte[256*1024];long decoded=0;int n;
                while((n=decoder.Read(chunk,0,chunk.Length))>0)
                {
                    decoded+=n;if(decoded>128L*1024*1024){partial=true;return null;}
                    splitter.Consume(chunk.AsSpan(0,n),sink);
                }
            }
            else
#endif
            splitter.Consume(bytes,sink);
        }
        catch(Exception e) when(e is IOException or InvalidDataException
#if CLI_GRAPH_CODEX || CLI_GRAPH_DSH
            or ZstdException
#endif
        ){partial=true;return null;}
        partial|=sink.Partial||splitter.OversizedLines>0||parser.GraphTruncated;
        return parser.LastLineMs is not null?new Track(parser,sink.Rows):null;
    }
    private static bool Salt(string value)=>value.Length==64&&value.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
    private static string Key(byte[] salt,params string[] parts)=>Convert.ToHexStringLower(HMACSHA256.HashData(salt,Encoding.UTF8.GetBytes(string.Join('\0',parts))));
    private static long? Num(long value)=>value>0&&value<=TokenCounts.MaxValue?value:null;
    private static string Phase(Parser p,long now)=>p.LastLineMs is not long t||t>now||now-t>120000?"unknown":p.Phase switch{AgentPhase.Generating=>"generating",AgentPhase.Tools=>"tools",AgentPhase.Idle=>"idle",_=>"unknown"};
    private static object Snapshot(List<Track> tracks,bool available,bool partial,byte[] salt,byte[] project,bool persistent,string instance,int seq)
    {
        var now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        string Session(Parser p)=>Key(salt,Vendor,p.AgentId);
        var threads=tracks.Where(t=>Link(t.Parser).Item1 is not null).GroupBy(t=>Link(t.Parser).Item1!,StringComparer.Ordinal).ToDictionary(g=>g.Key,g=>g.ToArray(),StringComparer.Ordinal);
        var responses=new Dictionary<string,Usage>(StringComparer.Ordinal);var responseTurns=new Dictionary<string,string>(StringComparer.Ordinal);var ambiguous=new HashSet<string>(StringComparer.Ordinal);
        List<Marker> tasks=[];List<object> projects=[];List<object> links=[];
        foreach(var tr in tracks)
        {
            var p=tr.Parser;var sid=Session(p);var (thread,parent)=Link(p);
            if(thread is not null&&threads[thread].Length!=1){partial=true;continue;}
            foreach(var m in p.GraphTasks)
            {
                var task=Key(salt,"task",Vendor,sid,m.TurnKey);
                tasks.Add(new(Vendor,sid,task,Key(salt,"task-event",task,m.SourceOrder.ToString(),m.TimestampMs.ToString(),m.Kind),m.Kind,m.TimestampMs,m.SourceOrder));
            }
            if(p.GraphCwd is {Length:>0} cwd&&Path.IsPathFullyQualified(cwd))
            {
                try{var norm=Path.TrimEndingDirectorySeparator(Path.GetFullPath(cwd));if(OperatingSystem.IsWindows())norm=norm.ToLowerInvariant();projects.Add(new{harness=Vendor,session_key=sid,project_key=Key(project,"workspace",norm),evidence="explicit_session_workspace"});}catch(ArgumentException){}
            }
            if(thread is not null&&parent is not null&&threads.TryGetValue(parent,out var parents)&&parents.Length==1&&Session(parents[0].Parser)!=sid)
                links.Add(new{harness=Vendor,parent_session_key=Session(parents[0].Parser),child_session_key=sid,evidence="explicit_parent_session_header"});
            foreach(var r in tr.Rows.Values)
            {
                var t=r.Tokens;if(t.Input<=0&&t.Output<=0&&t.CachedInput<=0&&t.CacheWriteInput<=0&&t.Reasoning<=0)continue;
                var key=Key(salt,"usage",Vendor,r.Key);
                if(responses.ContainsKey(key)){ambiguous.Add(key);partial=true;continue;}
                responses[key]=new(Vendor,key,sid,r.Model is null?null:Key(salt,"model",Vendor,r.Provider??"",r.Model),r.EndMs,Num(t.Input),Num(t.Output),Num(t.CachedInput),Num(t.CacheWriteInput),r.EstimatedReasoning?null:Num(t.Reasoning));
#if CLI_GRAPH_DSH
                if(r.GraphTurnKey is {Length:>0} turn)responseTurns[key]=Key(salt,"task",Vendor,sid,turn);
#endif
            }
        }
        foreach(var k in ambiguous){responses.Remove(k);responseTurns.Remove(k);}
        if(responses.Count>MaxResponses||tasks.Count>MaxTasks)partial=true;
        var usage=responses.Values.OrderByDescending(r=>r.end_ms).Take(MaxResponses).ToArray();var retained=tasks.OrderByDescending(t=>t.occurred_at_ms).Take(MaxTasks).ToArray();
        var taskKeys=retained.Select(t=>(t.session_key,t.task_key)).ToHashSet();
        var bindings=usage.Where(r=>responseTurns.TryGetValue(r.response_key,out var task)&&taskKeys.Contains((r.session_key,task))).Select(r=>new{harness=Vendor,response_key=r.response_key,session_key=r.session_key,task_key=responseTurns[r.response_key],evidence="explicit_response_turn"}).ToArray();
        return new{kind="p1_session_snapshot",collector_instance_id=instance,sequence=seq,observed_at_ms=now,state=available?"running":"no_sources",scope="module-scoped-v1",enabled_modules=new[]{Vendor},
            observations=tracks.Select(t=>new{harness=Vendor,session_key=Session(t.Parser),phase=Phase(t.Parser,now)}).ToArray(),usage_truncated=partial,usage_observations=usage,project_identity_scope=persistent?"device_local":"service_run",task_capable_modules=TaskCapable?new[]{Vendor}:Array.Empty<string>(),task_truncated=partial,task_events=retained,usage_task_bindings=bindings,project_bindings=projects.ToArray(),session_links=links.ToArray()};
    }
    public static int Run(string[] args)
    {
        try
        {
            int count=1;string? fixture=null;
            for(int i=0;i<args.Length;i++)
            {
                if(args[i]=="--watch"&&i+1<args.Length&&int.TryParse(args[++i],out var n)&&n is >=1 and <=120)count=n;
                else if(args[i]=="--fixture-home"&&i+1<args.Length&&fixture is null)fixture=Path.GetFullPath(args[++i]);
                else return 2;
            }
            if(fixture is not null)
            {
                var build=Path.GetFullPath("build")+Path.DirectorySeparatorChar;
                if(!fixture.StartsWith(build,OperatingSystem.IsWindows()?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal)||!SafeTranscript.PlainPath(fixture)||!Directory.Exists(fixture))return 2;
            }
            else if(!OperatingSystem.IsWindows())return 2;
            var home=fixture??Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if(!Path.IsPathFullyQualified(home))return 2;
            var explicitHome=fixture is null?Environment.GetEnvironmentVariable(HomeVariable):null;
            var root=Path.Combine(string.IsNullOrEmpty(explicitHome)?Path.Combine(home,DefaultFolder):explicitHome,"sessions");
            if(!Path.IsPathFullyQualified(root))return 2;root=Path.GetFullPath(root);
            var saltValue=Environment.GetEnvironmentVariable("AI_CLI_GRAPH_SESSION_SALT")??Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
            var projectValue=Environment.GetEnvironmentVariable("AI_CLI_GRAPH_PROJECT_SALT");
            if(!Salt(saltValue)||(projectValue is not null&&!Salt(projectValue)))return 2;
            var salt=Encoding.UTF8.GetBytes(saltValue);var project=Encoding.UTF8.GetBytes(projectValue??saltValue);
            var instance=Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
            List<Track> tracks=[];bool available=false,partial=false;
            for(int seq=1;seq<=count;seq++)
            {
                if(seq==1||seq%5==0)
                {
                    tracks.Clear();partial=false;available=Directory.Exists(root)&&SafeTranscript.PlainPath(root);long budget=128L*1024*1024;
                    if(available)foreach(var f in Discover(root,ref partial)){var track=Read(f,ref budget,ref partial);if(track is not null)tracks.Add(track);}
                    else partial=true;
                }
                Console.WriteLine(JsonSerializer.Serialize(Snapshot(tracks,available,partial,salt,project,projectValue is not null,instance,seq)));
                if(seq<count)Thread.Sleep(1000);
            }
            return 0;
        }
        catch{Console.Error.WriteLine("ISOLATED_WINDOWS_SESSION_FAILED");return 1;}
    }
}
