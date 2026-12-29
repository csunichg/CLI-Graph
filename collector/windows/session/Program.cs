using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AgentSpeed.Core;
using AgentSpeed.Core.MinimaxCode;
using AgentSpeed.Core.Monitoring;
using AgentSpeed.Core.Parsing;

return SessionProbe.Run(args);
internal sealed class SessionProbe : IResponseObserver
{
    private readonly Dictionary<(SourceKind,string),Usage> _usage=new();
    private readonly Dictionary<(SourceKind,string),string> _responseTasks=new();
    private readonly byte[] _salt;
    private readonly byte[] _projectSalt;
    private readonly bool _deviceProject;
    private bool _usageTruncated;
    private readonly HashSet<SourceKind> _enabled;
    private sealed record Usage(string harness,string response_key,string session_key,string? model_key,long end_ms,long? input,long? output,long? cache_read,long? cache_write,long? reasoning);
    private sealed record Marker(string harness,string session_key,string task_key,string event_key,string kind,long occurred_at_ms,long source_order);
    private SessionProbe(HashSet<SourceKind> enabled)
    {
        _enabled=enabled;_salt=Environment.GetEnvironmentVariable("AI_CLI_GRAPH_SESSION_SALT") is {Length:64} salt?Encoding.UTF8.GetBytes(salt):RandomNumberGenerator.GetBytes(32);
        var projectSalt=Environment.GetEnvironmentVariable("AI_CLI_GRAPH_PROJECT_SALT");
        if(projectSalt is not null&&(projectSalt.Length!=64||projectSalt.Any(c=>!(c is >='0' and <='9' or >='a' and <='f'))))throw new ArgumentException();
        _deviceProject=projectSalt is not null;_projectSalt=projectSalt is null?_salt:Encoding.UTF8.GetBytes(projectSalt);
    }
    private string Key(params string[] parts)=>Convert.ToHexStringLower(HMACSHA256.HashData(_salt,Encoding.UTF8.GetBytes(string.Join('\0',parts))));
    private string WorkspaceKey(string value)=>Convert.ToHexStringLower(HMACSHA256.HashData(_projectSalt,Encoding.UTF8.GetBytes("workspace\0"+value)));
    private static string? Name(SourceKind s)=>s switch {SourceKind.Codex=>"codex",SourceKind.DeepSeek=>"dsh",SourceKind.Kimi=>"kimi-code",SourceKind.MinimaxCode=>"minimax-code",_=>null};
    private static SourceKind Kind(string h)=>h switch {"codex"=>SourceKind.Codex,"dsh"=>SourceKind.DeepSeek,"kimi-code"=>SourceKind.Kimi,"minimax-code"=>SourceKind.MinimaxCode,_=>throw new ArgumentException()};
    public void OnResponse(ParsedResponse r,bool isCompletion,bool seeded)
    {
        var name=Name(r.Source);if(name is null||!_enabled.Contains(r.Source)||r.Host!="local"||!r.Final||r.EndMs<1||string.IsNullOrEmpty(r.AgentId)||string.IsNullOrEmpty(r.Key))return;
        long? Num(long n)=>n>0&&n<=TokenCounts.MaxValue?n:null;
        var t=r.Tokens;
        if(t.Input<=0&&t.Output<=0&&t.CachedInput<=0&&t.CacheWriteInput<=0&&t.Reasoning<=0)return;
        var row=new Usage(name,Key("usage",name,r.Key),Key(name,r.AgentId),r.Model is null?null:Key("model",name,r.Provider??"",r.Model),r.EndMs,Num(t.Input),Num(t.Output),Num(t.CachedInput),Num(t.CacheWriteInput),r.EstimatedReasoning?null:Num(t.Reasoning));
        var id=(r.Source,row.response_key);
        if(!_usage.ContainsKey(id)&&_usage.Count>=1000)
        {
            _usageTruncated=true;
            var oldest=_usage.MinBy(x=>x.Value.end_ms);
            if(oldest.Value.end_ms>=row.end_ms)return;
            _usage.Remove(oldest.Key);_responseTasks.Remove(oldest.Key);
        }
        _usage[id]=row;
        if(r.Source==SourceKind.DeepSeek&&r.GraphTurnKey is {Length:>0} turn)
            _responseTasks[id]=Key("task",name,row.session_key,turn);
        else _responseTasks.Remove(id);
    }
    private object Snapshot(MonitorCore core,SpeedSnapshot snapshot,string instance,int seq,long now,string[] modules)
    {
        var parsers=core.GraphParsers.Where(p=>_enabled.Contains(p.Source)&&Name(p.Source) is not null&&p.LastLineMs is not null).OrderByDescending(p=>p.LastLineMs).ToArray();
        string Session(TranscriptParser p)=>Key(Name(p.Source)!,p.AgentId);
        string Phase(AgentPhase phase,long? last)=>last is null||last>now||now-last>120000?"unknown":phase switch {AgentPhase.Generating=>"generating",AgentPhase.Tools=>"tools",AgentPhase.Idle=>"idle",_=>"unknown"};
        var obs=new Dictionary<(string,string),string>();
        foreach(var p in parsers.Take(200)) obs[(Name(p.Source)!,Session(p))]=Phase(p.Phase,p.LastLineMs);
        foreach(var a in snapshot.Agents.Concat(snapshot.RestingAgents).Where(a=>a.IsLocal&&_enabled.Contains(a.Source)&&Name(a.Source) is not null))
        {
            if(obs.Count>=200)break;
            obs.TryAdd((Name(a.Source)!,Key(Name(a.Source)!,a.Id)),Phase(a.Phase,a.LastActivity.ToUnixTimeMilliseconds()));
        }
        var selected=parsers.Where(p=>obs.ContainsKey((Name(p.Source)!,Session(p)))).ToArray();
        (string? Thread,string? Parent) Link(TranscriptParser p)=>p switch {CodexParser c=>(c.MetaThreadId,c.ParentThreadId),DshParser d=>(d.SessionId,d.ParentSession),_=>(null,null)};
        var threads=selected.Where(p=>Link(p).Thread is not null).GroupBy(p=>(Name(p.Source)!,Link(p).Thread!)).ToDictionary(g=>g.Key,g=>g.ToArray());
        List<Marker> tasks=[];List<object> projects=[];List<object> links=[];
        bool taskTruncated=parsers.Any(p=>p.GraphTruncated||(!selected.Contains(p)&&p.GraphTasks.Count>0));
        foreach(var p in selected)
        {
            var n=Name(p.Source)!;var session=Session(p);var l=Link(p);
            if(l.Thread is not null&&threads[(n,l.Thread)].Length!=1){if(p.GraphTasks.Count>0)taskTruncated=true;}
            else foreach(var m in p.GraphTasks)
            {
                var task=Key("task",n,session,m.TurnKey);
                tasks.Add(new Marker(n,session,task,Key("task-event",task,m.SourceOrder.ToString(),m.TimestampMs.ToString(),m.Kind),m.Kind,m.TimestampMs,m.SourceOrder));
            }
            // Full workspace path stays in the process; use only explicit cwd,
            // normalize using native platform syntax (never basename inference).
            if(n is ("codex" or "dsh")&&p.GraphCwd is {Length:>0} cwd&&Path.IsPathFullyQualified(cwd))
            {
                try {var norm=Path.TrimEndingDirectorySeparator(Path.GetFullPath(cwd));if(OperatingSystem.IsWindows())norm=norm.ToLowerInvariant();projects.Add(new{harness=n,session_key=session,project_key=WorkspaceKey(norm),evidence="explicit_session_workspace"});}
                catch(ArgumentException){}
            }
            if(l.Thread is not null&&l.Parent is not null&&threads[(n,l.Thread)].Length==1&&threads.TryGetValue((n,l.Parent),out var parents)&&parents.Length==1&&Session(parents[0])!=session)
                links.Add(new{harness=n,parent_session_key=Session(parents[0]),child_session_key=session,evidence="explicit_parent_session_header"});
        }
        if(tasks.Count>2000)taskTruncated=true;
        var retained=tasks.OrderByDescending(t=>t.occurred_at_ms).ThenBy(t=>t.event_key).Take(2000).ToArray();
        var observed=retained.Select(t=>(t.harness,t.session_key,t.task_key)).ToHashSet();
        var usageBindings=_responseTasks.Where(x=>_usage.ContainsKey(x.Key))
            .Select(x=>(Row:_usage[x.Key],Task:x.Value))
            .Where(x=>observed.Contains((x.Row.harness,x.Row.session_key,x.Task)))
            .Select(x=>new {harness=x.Row.harness,response_key=x.Row.response_key,session_key=x.Row.session_key,task_key=x.Task,evidence="explicit_response_turn"}).ToArray();
        return new{kind="p1_session_snapshot",collector_instance_id=instance,sequence=seq,observed_at_ms=now,state=core.AnyEnabledRootAvailable?"running":"no_sources",scope="module-scoped-v1",
            enabled_modules=modules,observations=obs.Select(x=>new{harness=x.Key.Item1,session_key=x.Key.Item2,phase=x.Value}).ToArray(),
            usage_truncated=_usageTruncated,usage_observations=_usage.Values.OrderByDescending(x=>x.end_ms).ToArray(),
            project_identity_scope=_deviceProject?"device_local":"service_run",task_capable_modules=modules.Where(h=>h is "codex" or "dsh").ToArray(),task_truncated=taskTruncated,task_events=retained,usage_task_bindings=usageBindings,project_bindings=projects.ToArray(),session_links=links.ToArray()};
    }
    public static int Run(string[] args)
    {
        try
        {
            int count=1;long? fixtureDay=null;string? fixtureHome=null;var modules=new SortedSet<string>(StringComparer.Ordinal);
            for(int i=0;i<args.Length;i++)
            {
                var flag=args[i];string Next()=>++i<args.Length?args[i]:throw new ArgumentException();
                if(flag=="--watch"){if(!int.TryParse(Next(),out count)||count<1||count>120)return 2;}
                else if(flag=="--module"){var h=Next();_ = Kind(h);if(!modules.Add(h))return 2;}
                else if(flag=="--fixture-home")fixtureHome=Path.GetFullPath(Next());
                else if(flag=="--fixture-day-start"){if(!long.TryParse(Next(),out var day)||day<1)return 2;fixtureDay=day;}
                else return 2;
            }
            if(!modules.Contains("codex")||(fixtureHome is null&&(!OperatingSystem.IsWindows()||fixtureDay is not null)))return 2;
            // Cloud use is fixture-only; fixture is generated by the test under
            // build, no fallback to actual profile or configuration.
            if(fixtureHome is not null)
            {
                var build=Path.GetFullPath("build")+Path.DirectorySeparatorChar;
                if(!fixtureHome.StartsWith(build,OperatingSystem.IsWindows()?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal)||!Directory.Exists(fixtureHome)||fixtureDay is null)return 2;
                for(var dir=new DirectoryInfo(fixtureHome);dir.FullName.Length>=build.Length;dir=dir.Parent!)
                    if((dir.Attributes&FileAttributes.ReparsePoint)!=0)return 2;
            }
            string Root(string name,string runtime)=>!modules.Contains(name)?"":fixtureHome is null?runtime:Path.Combine(fixtureHome,name switch {"codex"=>".codex","dsh"=>".dsh",_=>".kimi-code"},"sessions");
            // Evaluate runtime root getters only when a module is enabled and
            // never in fixture mode. No automatic resolution of all vendors.
            string Codex()=>Root("codex",fixtureHome is null?LiveMonitor.DefaultCodexRoot:"");
            string Dsh()=>modules.Contains("dsh")?Root("dsh",fixtureHome is null?LiveMonitor.DefaultDshRoot:""):"";
            string Kimi()=>modules.Contains("kimi-code")?Root("kimi-code",fixtureHome is null?LiveMonitor.DefaultKimiRoot:""):"";
            var minimax=modules.Contains("minimax-code")?(fixtureHome is null?
                LiveMonitor.DefaultMinimaxCodeFolders.Select(MinimaxCodeRoot.DataFolder).ToArray():
                new[]{MinimaxCodeRoot.DataFolder(Path.Combine(fixtureHome,".minimax")),MinimaxCodeRoot.DataFolder(Path.Combine(fixtureHome,".minimax-work"))}):[];
            var loc=new SourceLocations(Codex(),"",Dsh(),"",[],KimiRoot:Kimi(),CodexAutomatic:false,OpenClawAutomatic:false,PiAutomatic:false,OmpAutomatic:false){MinimaxCodeRoots=minimax,OrcaConfig=""};
            // A fixture is a controlled copy of public upstream data. Reject
            // reparse points in selected roots; never inspect disabled roots.
            if(fixtureHome is not null)
            {
                var roots=new[]{loc.CodexRoot,loc.DshRoot,loc.KimiRoot}.Concat(minimax.Select(x=>x.Path)).Where(x=>x.Length>0);
                foreach(var r in roots)
                {
                    for(var dir=new DirectoryInfo(r);dir.FullName.Length>=fixtureHome.Length;dir=dir.Parent!)
                    {if(dir.Exists&&(dir.Attributes&FileAttributes.ReparsePoint)!=0)return 2;}
                    if(!Directory.Exists(r))continue;
                    var pending=new Stack<string>();pending.Push(r);
                    while(pending.Count>0)
                    {
                        foreach(var child in Directory.EnumerateFileSystemEntries(pending.Pop()))
                        {
                            var attrs=File.GetAttributes(child);
                            if((attrs&FileAttributes.ReparsePoint)!=0)return 2;
                            if((attrs&FileAttributes.Directory)!=0)pending.Push(child);
                        }
                    }
                }
            }
            var kinds=modules.Select(Kind).ToHashSet();var probe=new SessionProbe(kinds);
            long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),dayStart=fixtureDay??new DateTimeOffset(DateTime.Today).ToUnixTimeMilliseconds();
            using var core=new MonitorCore(new MonitorConfiguration(kinds){SkydiveEnabled=false},loc,dayStart,probe){GraphOnly=true};
            // No LiveMonitor/remote/quota/configuration service is constructed.
            core.Seed(now,dayStart,CancellationToken.None);
            var instance=Guid.NewGuid().ToString("N");
            for(int seq=1;seq<=count;seq++)
            {
                now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if(seq==1||seq%5==0)core.Rediscover(now,dayStart,CancellationToken.None);
                var (snapshot,_)=core.BuildSnapshot(now,dayStart,core.AnyEnabledRootAvailable?MonitorState.Running:MonitorState.NoSources,observeLive:false);
                Console.WriteLine(JsonSerializer.Serialize(probe.Snapshot(core,snapshot,instance,seq,now,modules.ToArray())));
                if(seq<count)Thread.Sleep(1000);
            }
            return 0;
        }
        catch(ArgumentException){Console.Error.WriteLine("INVALID_SESSION_OPTIONS");return 2;}
        catch(Exception){Console.Error.WriteLine("WINDOWS_SESSION_EXPORT_FAILED");return 1;}
    }
}
