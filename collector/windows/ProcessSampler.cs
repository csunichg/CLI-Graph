using System.Text.RegularExpressions;
using AgentSpeed.Core.Traffic.Engine;
using AgentSpeed.Core.Traffic.Monitor;

namespace CliGraph.Windows;

internal sealed record Rule(string Module,string Host,string Selector,string? Role,bool Script);
internal sealed record Plan(int Count,string[] Modules,Rule[] Rules,bool DshDesktopWrapper)
{
    private static bool Atom(string s,int max) => s.Length > 0 && s.Length <= max && Regex.IsMatch(s,@"\A[a-zA-Z0-9_.-]+\z");
    private static bool Id(string s) => s.Length <= 48 && Regex.IsMatch(s,@"\A[a-z][a-z0-9-]*\z");
    private static bool Suffix(string s) => s.Length <= 180 && Regex.IsMatch(s,@"\Anode_modules/(?:@[a-z0-9][a-z0-9_-]*/)?[a-z0-9][a-z0-9_.-]*/(?:[a-zA-Z0-9][a-zA-Z0-9_.-]*/)*[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(?:js|mjs|cjs)\z");
    public static Plan Parse(string[] args)
    {
        int count=1; bool dshDesktopWrapper=false; var modules=new SortedSet<string>(StringComparer.Ordinal); var rules=new List<Rule>();
        for(int i=0;i<args.Length;i++)
        {
            string flag=args[i];
            string Next() => ++i<args.Length ? args[i] : throw new ArgumentException();
            if(flag=="--watch") { if(!int.TryParse(Next(),out count)||count<1||count>120)throw new ArgumentException(); }
            else if(flag=="--module") { string id=Next(); if(!Id(id)||!modules.Add(id)||modules.Count>32)throw new ArgumentException(); }
            else if(flag=="--dsh-desktop-wrapper") { if(dshDesktopWrapper)throw new ArgumentException(); dshDesktopWrapper=true; }
            else if(flag is "--native" or "--native-role" or "--script" or "--script-role")
            {
                string id=Next(); bool script=flag.StartsWith("--script",StringComparison.Ordinal);
                string host=script?Next():"",selector=Next(); string? role=flag.EndsWith("-role",StringComparison.Ordinal)?Next():null;
                if(!Id(id)||(!script&&(!Atom(selector,80)||selector is "." or ".."))||(script&&(!(host is "node" or "nodejs" or "bun" or "deno")||!Suffix(selector)))||
                    (role is not null&&(id!="codex"||role!=(script?"codex_launcher":"codex_native"))))throw new ArgumentException();
                rules.Add(new Rule(id,host,selector,role,script)); if(rules.Count>128)throw new ArgumentException();
            }
            else throw new ArgumentException();
        }
        if(modules.Count==0||modules.Any(m=>!rules.Any(r=>r.Module==m))||rules.Any(r=>!modules.Contains(r.Module))||(dshDesktopWrapper&&!modules.Contains("dsh")))throw new ArgumentException();
        return new Plan(count,modules.ToArray(),rules.ToArray(),dshDesktopWrapper);
    }
}

internal sealed class ProcessSampler(Plan plan, string instance, Func<ProcessEntry,ResourceSample?>? sampleResources=null)
{
    private readonly Dictionary<ProcessIdentity,(string Harness,int FirstMissing)> known=new();
    private static string Normalize(string path)=>path.Replace('\\','/').ToLowerInvariant();
    private static string Name(string path) { string name=Normalize(path).Split('/').Last();return name.EndsWith(".exe",StringComparison.Ordinal)?name[..^4]:name; }
    private static bool AbsoluteSelector(string selector)
    {
        if(selector.Length>32768||selector.Contains('\0'))return false;
        string p=Normalize(selector);
        return Regex.IsMatch(p,@"\A[a-z]:/")&&!p.Split('/').Any(s=>s is "." or "..");
    }
    // Only the first script selector is used for optional JS-based CLIs.
    // Known Store/desktop Codex executables do not belong to the CLI-only core.
    private static bool DesktopCodex(string p)=>p.Contains("/windowsapps/openai.codex_",StringComparison.Ordinal)||p.Contains("/windowsapps/openai.codex",StringComparison.Ordinal)||p.Contains("/codex/resources/app/",StringComparison.Ordinal)||p.Contains("/programs/codex/",StringComparison.Ordinal);
    // The observed DSH Windows desktop CLI invokes its own Electron binary
    // in Node mode with one fixed flag and a sibling packaged script. Never
    // search the remaining arguments: these can contain private prompt text.
    private static bool IsDshDesktopCli(string executable,IReadOnlyList<string>? argv)
    {
        if(argv is not {Count:>=3}||argv[1]!="--expose-internals"||!AbsoluteSelector(executable)||!AbsoluteSelector(argv[2]))return false;
        string directory=executable[..executable.LastIndexOf('/')];
        return Normalize(argv[2])==directory+"/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js";
    }
    private (string Harness,string? Role)? Match(IProcessInspector reader, ProcessEntry e,ref bool degraded)
    {
        string? absolute=reader.ExecutablePath(e);
        if(string.IsNullOrEmpty(absolute)){degraded=true;return null;}
        string p=Normalize(absolute),name=Name(p);
        var candidates=plan.Rules.Where(r=>r.Script?r.Host==name:r.Selector.ToLowerInvariant()==name).ToArray();
        bool dshDesktop=plan.DshDesktopWrapper&&p.EndsWith("/deepseek harness.exe",StringComparison.Ordinal)&&AbsoluteSelector(p);
        if(candidates.Length==0&&!dshDesktop)return null;
        if(DesktopCodex(p))candidates=candidates.Where(r=>r.Module!="codex").ToArray();
        if(candidates.Length==0&&!dshDesktop)return null;
        IReadOnlyList<string>? argv=null;
        if(dshDesktop||candidates.Any(r=>r.Script||r.Role=="codex_native"))
        {
            argv=reader.Arguments(e); if(argv is null)degraded=true;
        }
        var matching=candidates.Where(r=>!r.Script||(argv is {Count:>=2}&&AbsoluteSelector(argv[1])&&Normalize(argv[1]).EndsWith("/"+r.Selector.ToLowerInvariant(),StringComparison.Ordinal)))
            .Select(r=>(r.Module,r.Role)).ToList();
        if(dshDesktop&&IsDshDesktopCli(p,argv))matching.Add(("dsh",null));
        var matches=matching.Distinct().ToArray();
        if(matches.Length!=1){if(matches.Length>1)degraded=true;return null;}
        var m=matches[0];
        string? role=m.Role;
        if(role=="codex_native"&&argv is {Count:>=2})role=argv[1] switch {"app-server"=>"codex_app_server","exec"=>"codex_exec",_=>role};
        return (m.Module,role);
    }
    public object Sample(IProcessLister reader,int seq,ProcessIdentity? self,long nowMs)
    {
        List<ProcessEntry> entries=[];
        bool complete=reader.List(entries)&&self is not null&&entries.Any(e=>e.Identity==self.Value)
            &&entries.All(e=>e.Pid>4&&e.StartUs>0)&&entries.Select(e=>e.Pid).Distinct().Count()==entries.Count;
        bool degraded=!complete;
        var byPid=complete?entries.ToDictionary(e=>e.Pid):new Dictionary<int,ProcessEntry>();
        List<ProcessEntry> Ancestors(ProcessEntry p)
        {
            List<ProcessEntry> path=[];var seen=new HashSet<ProcessIdentity>{p.Identity};
            for(int hop=0;hop<32;hop++){if(!byPid.TryGetValue(p.ParentPid,out var parent)||parent.StartUs>p.StartUs||!seen.Add(parent.Identity))break;path.Add(parent);p=parent;}return path;
        }
        var relevant=new Dictionary<ProcessIdentity,ProcessEntry>();
        var targets=new Dictionary<ProcessIdentity,(string Harness,string? Role)>();
        foreach(var e in byPid.Values)
        {
            var match=Match(reader,e,ref degraded);
            if(match is null)continue;
            targets[e.Identity]=match.Value;relevant[e.Identity]=e;
            foreach(var a in Ancestors(e))relevant[a.Identity]=a;
            known[e.Identity]=(match.Value.Harness,0);
        }
        List<object> exits=[];
        foreach(var k in known.Keys.ToArray())
        {
            var state=known[k];
            if(!complete||(byPid.TryGetValue(k.Pid,out var current)&&current.Identity==k)){known[k]=(state.Harness,0);continue;}
            if(state.FirstMissing>0&&state.FirstMissing==seq-1){exits.Add(new{pid=k.Pid,start_time_us=k.StartUs,harness=state.Harness,evidence="two_complete_native_listings_missing",first_missing_sequence=state.FirstMissing,second_missing_sequence=seq});known.Remove(k);}
            else known[k]=(state.Harness,seq);
        }
        var rows=relevant.Values.OrderBy(e=>e.StartUs).ThenBy(e=>e.Pid).Select(e=>{
            var chain=Ancestors(e);
            bool ok=chain.Count>0&&relevant.ContainsKey(chain[0].Identity);
            var parent=ok?chain[0]:default;
            bool isTarget=targets.TryGetValue(e.Identity,out var target);
            var row=new Dictionary<string,object?>{{"pid",e.Pid},{"start_time_us",e.StartUs},{"parent_pid",ok?parent.Pid:null},{"parent_start_time_us",ok?parent.StartUs:null},{"role",isTarget?"target":"ancestor"},{"harness",isTarget?target.Harness:null}};
            if(isTarget&&target.Role is not null)row["runtime_role"]=target.Role;
            if(isTarget&&sampleResources?.Invoke(e) is ResourceSample sample)row["resource_sample"]=new { clock_ms=sample.ClockMs,cpu_time_us=sample.CpuUs,resident_bytes=sample.ResidentBytes };
            return row;
        }).ToArray();
        return new{kind="p0_process_snapshot",collector_instance_id=instance,sequence=seq,snapshot_id=instance+"-"+seq,observed_at_ms=nowMs,
            source="cli-graph-windows-modular",quality=complete?"complete_os_listing":"unavailable",native_listing_complete=complete,
            classification_degraded=degraded,scope="module-scoped-v1",enabled_modules=plan.Modules,rows,exit_evidence=exits};
    }
}
