using System.Runtime.Versioning;
using System.Text.Json;
using AgentSpeed.Core.Traffic.Windows;
using CliGraph.Windows;

if(args is ["--self-test"]) return SelfTest.Run();
if(!OperatingSystem.IsWindows()||IntPtr.Size!=8)return 2;
try{return RunWindows(Plan.Parse(args));}
catch(ArgumentException){Console.Error.WriteLine("INVALID_WINDOWS_PROCESS_PLAN");return 2;}
catch(Exception){Console.Error.WriteLine("WINDOWS_PROCESS_COLLECTOR_FAILED");return 1;}

[SupportedOSPlatform("windows")]
static int RunWindows(Plan plan)
{
    using var reader=new ProcessReader();
    var sampler=new ProcessSampler(plan,Guid.NewGuid().ToString("N"),NativeProcessResources.Sample);
    var self=ProcessReader.Current();
    for(int seq=1;seq<=plan.Count;seq++)
    {
        Console.WriteLine(JsonSerializer.Serialize(sampler.Sample(reader,seq,self,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())));
        if(seq<plan.Count) Thread.Sleep(1000);
    }
    return 0;
}
