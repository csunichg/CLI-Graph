using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

// A bounded byte snapshot. Windows handle is opened without following the final
// reparse point, after ancestor checks; verify resolved handle path, file link
// count and stable identity before/after reading. Never expose source paths.
internal static class SafeTranscript
{
    private const uint ReadAccess=0x80000000, Share=1|2|4, OpenExisting=3,
        FlagOpenReparsePoint=0x00200000, FlagSequentialScan=0x08000000;
    [StructLayout(LayoutKind.Sequential)]
    private struct Info
    {
        public uint Attributes, CreationLow, CreationHigh, AccessLow, AccessHigh, WriteLow, WriteHigh,
            Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
        public long Length=>((long)SizeHigh<<32)|SizeLow;
        public bool Same(Info b)=>Volume==b.Volume&&IndexHigh==b.IndexHigh&&IndexLow==b.IndexLow&&Length==b.Length&&WriteLow==b.WriteLow&&WriteHigh==b.WriteHigh&&Links==b.Links;
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    private static extern SafeFileHandle CreateFileW(string name,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle handle,out Info info);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    private static extern uint GetFinalPathNameByHandleW(SafeFileHandle handle,StringBuilder path,uint count,uint flags);
    public static bool PlainPath(string path)
    {
        try
        {
            if(!Path.IsPathFullyQualified(path))return false;
            for(var current=Path.GetFullPath(path);!string.IsNullOrEmpty(current);)
            {
                if((File.GetAttributes(current)&FileAttributes.ReparsePoint)!=0)return false;
                var parent=Path.GetDirectoryName(current);
                if(parent is null||parent==current)break;
                current=parent;
            }
            return true;
        }
        catch(Exception e) when(e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException){return false;}
    }
    private static string NormalFinal(string path)=>path.StartsWith(@"\\?\UNC\",StringComparison.OrdinalIgnoreCase)?@"\\"+path[8..]:path.StartsWith(@"\\?\",StringComparison.Ordinal)?path[4..]:path;
    public static byte[]? Read(string path,ref long budget)
    {
        try
        {
            if(!PlainPath(path))return null;
            var full=Path.GetFullPath(path);
            if(OperatingSystem.IsWindows())
            {
                using var handle=CreateFileW(full,ReadAccess,Share,IntPtr.Zero,OpenExisting,FlagOpenReparsePoint|FlagSequentialScan,IntPtr.Zero);
                if(handle.IsInvalid||!GetFileInformationByHandle(handle,out var before)||before.Links!=1||
                    (before.Attributes&((uint)FileAttributes.ReparsePoint|(uint)FileAttributes.Directory))!=0||
                    before.Length<0||before.Length>64L*1024*1024||before.Length>budget)return null;
                var output=new StringBuilder(32768);var n=GetFinalPathNameByHandleW(handle,output,(uint)output.Capacity,0);
                if(n==0||n>=output.Capacity||!string.Equals(NormalFinal(output.ToString()),full,StringComparison.OrdinalIgnoreCase))return null;
                var bytes=ReadAll(handle,before.Length,ref budget);
                if(bytes is null||!GetFileInformationByHandle(handle,out var after)||!before.Same(after))return null;
                return bytes;
            }
            // Linux execution is restricted to test fixture roots by the entry
            // point; production Windows validates handles above.
            using var testHandle=File.OpenHandle(full,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete);
            var length=RandomAccess.GetLength(testHandle);var write=File.GetLastWriteTimeUtc(testHandle);
            if(length<0||length>64L*1024*1024||length>budget)return null;
            var result=ReadAll(testHandle,length,ref budget);
            return result is not null&&length==RandomAccess.GetLength(testHandle)&&write==File.GetLastWriteTimeUtc(testHandle)?result:null;
        }
        catch(Exception e) when(e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException){return null;}
    }
    private static byte[]? ReadAll(SafeFileHandle h,long length,ref long budget)
    {
        var bytes=new byte[(int)length];budget-=length;
        var at=0;while(at<bytes.Length){var n=RandomAccess.Read(h,bytes.AsSpan(at),at);if(n<=0)return null;at+=n;}
        return bytes;
    }
}
