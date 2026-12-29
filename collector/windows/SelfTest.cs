using System.Text.Json;
using AgentSpeed.Core.Traffic.Engine;
using AgentSpeed.Core.Traffic.Monitor;

namespace CliGraph.Windows;
internal static class SelfTest
{
    private sealed class Fake : IProcessLister
    {
        public bool Complete=true;
        public List<ProcessEntry> Entries=[];
        public Dictionary<int,string> Paths=[];
        public Dictionary<int,string[]> Args=[];
        public List<int> Reads=[];
        public bool List(List<ProcessEntry> entries){entries.Clear();entries.AddRange(Entries);return Complete;}
        public string? ExecutablePath(in ProcessEntry e)=>Paths.GetValueOrDefault(e.Pid);
        public IReadOnlyList<string>? Arguments(in ProcessEntry e){Reads.Add(e.Pid);return Args.GetValueOrDefault(e.Pid);}
        public string? WorkingDirectory(in ProcessEntry e)=>throw new Exception("Unexpected metadata access");
        public string? BundleId(in ProcessEntry e)=>throw new Exception("Unexpected metadata access");
        public IReadOnlyCollection<string> OpenFiles(in ProcessEntry e,long now)=>throw new Exception("Unexpected metadata access");
    }
    private static void Check(bool ok){if(!ok)throw new Exception("Self-test failed");}
    public static int Run()
    {
        var core=Plan.Parse(["--module","codex","--native-role","codex","codex","codex_native","--script-role","codex","node","node_modules/@openai/codex/bin/codex.js","codex_launcher"]);
        var withDsh=Plan.Parse(["--module","dsh","--module","codex",..core.Rules.SelectMany(r=>r.Script?new[]{"--script-role",r.Module,r.Host,r.Selector,r.Role!}:new[]{"--native-role",r.Module,r.Selector,r.Role!}),"--script","dsh","node","node_modules/@deepseek-ai/dsh/lib/bin.js"]);
        Fake f=new(){Entries=[new(100,0,10),new(101,100,20),new(102,101,30),new(103,100,40),new(104,100,50),new(105,100,60),new(106,100,70)],Paths=new(){[100]=@"C:\graph\probe.exe",[101]=@"C:\Node\node.exe",[102]=@"C:\CLI\codex.exe",[103]=@"C:\Node\node.exe",[104]=@"C:\Program Files\WindowsApps\OpenAI.Codex_1\Codex.exe",[105]=@"C:\unrelated\other.exe",[106]=@"C:\Node\node.exe"},
        Args=new(){[101]=["node",@"C:\global\node_modules\@openai\codex\bin\codex.js","raw-secret-prompt"],[102]=["codex","exec","raw-secret-prompt"],[103]=["node",@"C:\global\node_modules\@deepseek-ai\dsh\lib\bin.js"],[106]=["node",@"C:\global\node_modules\other\index.js",@"C:\global\node_modules\@deepseek-ai\dsh\lib\bin.js"]}};
        var self=new ProcessIdentity(100,10);
        JsonElement Snap(ProcessSampler sampler,int seq)=>JsonSerializer.SerializeToElement(sampler.Sample(f,seq,self,1000+seq));
        var a=new ProcessSampler(core,"fixture");
        var s=Snap(a,1);var rows=s.GetProperty("rows").EnumerateArray().ToArray();
        Check(rows.Length==3&&rows.Single(r=>r.GetProperty("pid").GetInt32()==102).GetProperty("runtime_role").GetString()=="codex_exec");
        Check(!s.GetRawText().Contains("raw-secret")&&!s.GetRawText().Contains("node_modules")&&!f.Reads.Contains(105)&&!f.Reads.Contains(104));
        var b=new ProcessSampler(withDsh,"fixture2");
        var t=Snap(b,1);Check(t.GetProperty("rows").EnumerateArray().Any(r=>r.GetProperty("pid").GetInt32()==103&&r.GetProperty("harness").GetString()=="dsh"));
        Check(!t.GetProperty("rows").EnumerateArray().Any(r=>r.GetProperty("pid").GetInt32()==106));
        f.Entries.RemoveAll(e=>e.Pid==102);
        Check(Snap(a,2).GetProperty("exit_evidence").GetArrayLength()==0);
        f.Complete=false;Check(!Snap(a,3).GetProperty("native_listing_complete").GetBoolean());
        f.Complete=true;Check(Snap(a,4).GetProperty("exit_evidence").GetArrayLength()==0);
        Check(Snap(a,5).GetProperty("exit_evidence").EnumerateArray().Single().GetProperty("pid").GetInt32()==102);
        f.Entries.RemoveAll(e=>e.Pid==100);Check(!Snap(a,6).GetProperty("native_listing_complete").GetBoolean());
        Console.WriteLine("WINDOWS_PURE_PROCESS_SELF_TEST_OK");
        return 0;
    }
}
