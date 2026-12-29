using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using AgentSpeed.Core.Traffic.Engine;
using AgentSpeed.Core.Traffic.Windows;

namespace CliGraph.Windows;
internal readonly record struct ResourceSample(long ClockMs, long? CpuUs, long? ResidentBytes);
// Same handle proves the kernel creation time and reads counters. No process
// handle is opened for an unclassified process or for a synthetic fixture.
[SupportedOSPlatform("windows")]
internal static class NativeProcessResources
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Counters
    {
        public uint Size, PageFaults;
        public nuint PeakWorkingSet, WorkingSet, QuotaPeakPagedPool, QuotaPagedPool,
            QuotaPeakNonPagedPool, QuotaNonPagedPool, Pagefile, PeakPagefile;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool K32GetProcessMemoryInfo(IntPtr process, ref Counters counters, uint size);
    public static ResourceSample? Sample(ProcessEntry entry)
    {
        const long max=9_007_199_254_740_991;
        IntPtr handle=TrafficNative.OpenProcess(TrafficNative.ProcessQueryLimitedInformation,false,(uint)entry.Pid);
        if(handle==IntPtr.Zero)return null;
        try
        {
            if(!TrafficNative.GetProcessTimes(handle,out long created,out _,out long kernel,out long user)||created<=0||
                ProcessIdentity.FromFileTime((uint)entry.Pid,(ulong)created)!=entry.Identity)return null;
            long? cpu=null,rss=null;
            if(kernel>=0&&user>=0&&kernel<=long.MaxValue-user&&(kernel+user)/10<=max)cpu=(kernel+user)/10;
            var counters=new Counters {Size=(uint)Marshal.SizeOf<Counters>()};
            try { if(K32GetProcessMemoryInfo(handle,ref counters,counters.Size)&&(ulong)counters.WorkingSet<=max)rss=(long)counters.WorkingSet; }
            catch(EntryPointNotFoundException) { /* memory remains unknown */ }
            catch(DllNotFoundException) { /* memory remains unknown */ }
            return new ResourceSample(Environment.TickCount64,cpu,rss);
        }
        finally { TrafficNative.CloseHandle(handle); }
    }
}
