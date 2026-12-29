using System.Buffers.Binary;
using System.Runtime.InteropServices;
using System.Text;

// Source database remains closed to SQLite. Only a bounded, stable copy is
// deserialized into a read-only private in-memory connection. WAL handling is
// based on SQLite fileformat2 sections 4.1/4.2/4.5 (no bytes written to source).
internal static class WalImage
{
 internal const int Max=64*1024*1024;
 private static uint Be(ReadOnlySpan<byte> b)=>BinaryPrimitives.ReadUInt32BigEndian(b);
 private static int PageSize(ReadOnlySpan<byte> db)
 {
  if(db.Length<100||!db[..16].SequenceEqual("SQLite format 3\0"u8)||db[18] is not (1 or 2)||db[19] is not (1 or 2))throw new InvalidDataException();
  var size=(int)BinaryPrimitives.ReadUInt16BigEndian(db[16..]);if(size==1)size=65536;
  if(size<512||size>65536||(size&(size-1))!=0||db.Length%size!=0)throw new InvalidDataException();
  return size;
 }
 private static void Checksum(ReadOnlySpan<byte> b,bool big,ref uint a,ref uint c)
 {
  if(b.Length%8!=0)throw new InvalidDataException();
  for(int i=0;i<b.Length;i+=8)
  {
   uint Read(ReadOnlySpan<byte> bytes)=>big?BinaryPrimitives.ReadUInt32BigEndian(bytes):BinaryPrimitives.ReadUInt32LittleEndian(bytes);
   unchecked{a+=Read(b[i..])+c;c+=Read(b[(i+4)..])+a;}
  }
 }
 internal static byte[] Merge(byte[] db,byte[] wal,ref bool partial)
 {
  if(db.Length>Max||wal.Length>Max)throw new InvalidDataException();
  int page=PageSize(db),count=db.Length/page;
  int last=0,commitPages=count;
  if(wal.Length>0)
  {
   if(wal.Length<32)throw new InvalidDataException();
   uint magic=Be(wal);if(magic is not (0x377f0682 or 0x377f0683)||Be(wal.AsSpan(4))!=3007000||Be(wal.AsSpan(8))!=page)throw new InvalidDataException();
   bool big=magic==0x377f0683;uint a=0,c=0;
   Checksum(wal.AsSpan(0,24),big,ref a,ref c);
   if(a!=Be(wal.AsSpan(24))||c!=Be(wal.AsSpan(28)))throw new InvalidDataException();
   int frame=24+page;
   for(int at=32;at<=wal.Length-frame;at+=frame)
   {
    var h=wal.AsSpan(at,24);
    // A prior WAL generation may remain in the physical file; never read it.
    if(!h.Slice(8,8).SequenceEqual(wal.AsSpan(16,8)))break;
    var pg=Be(h);var commit=Be(h[4..]);
    if(pg==0||pg>Max/page||commit>Max/page){partial=true;break;}
    Checksum(h[..8],big,ref a,ref c);Checksum(wal.AsSpan(at+24,page),big,ref a,ref c);
    if(a!=Be(h[16..])||c!=Be(h[20..])){partial=true;break;}
    if(commit!=0){last=at+frame;commitPages=(int)commit;}
   }
   if(last==0&&db[18]==1)partial=true;
  }
  if(commitPages<1||commitPages>Max/page)throw new InvalidDataException();
  int length=checked(commitPages*page);var output=new byte[length+20];db.AsSpan(0,Math.Min(db.Length,length)).CopyTo(output);
  if(last!=0)
  {
   var extra=new HashSet<int>();
   for(int at=32;at<last;at+=24+page)
   {
    int pg=(int)Be(wal.AsSpan(at));if(pg>commitPages)continue;
    wal.AsSpan(at+24,page).CopyTo(output.AsSpan((pg-1)*page,page));
    if(pg>count)extra.Add(pg);
   }
   if(commitPages>count&&extra.Count!=commitPages-count)throw new InvalidDataException();
  }
  if(PageSize(output.AsSpan(0,length))!=page)throw new InvalidDataException();
  // Documented sqlite3_deserialize WAL-mode workaround, only on RAM copy.
  output[18]=output[19]=1;
  return output;
 }
}
internal sealed class MemorySqlite:IDisposable
{
 private const string Lib="winsqlite3.dll";
 private const int OK=0,Row=100,Done=101,Text=3,Integer=1,Float=2;
 private static readonly HashSet<string> Tables=["sqlite_master","sqlite_schema","local_runtime_sessions","local_runtime_message_rows","local_runtime_token_usage","local_runtime_turn_ingress"];
 private static readonly HashSet<string> Functions=["typeof","length"];
 [UnmanagedFunctionPointer(CallingConvention.Cdecl)]private delegate int Authorizer(IntPtr p,int action,IntPtr first,IntPtr second,IntPtr db,IntPtr source);
 [UnmanagedFunctionPointer(CallingConvention.Cdecl)]private delegate int Progress(IntPtr p);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_open_v2([MarshalAs(UnmanagedType.LPUTF8Str)]string filename,out IntPtr db,int flags,IntPtr vfs);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_close(IntPtr db);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_deserialize(IntPtr db,[MarshalAs(UnmanagedType.LPUTF8Str)]string schema,IntPtr data,long size,long buffer,uint flags);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_db_config(IntPtr db,int op,int value,out int result);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_limit(IntPtr db,int id,int value);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_exec(IntPtr db,[MarshalAs(UnmanagedType.LPUTF8Str)]string query,IntPtr cb,IntPtr context,IntPtr error);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_set_authorizer(IntPtr db,Authorizer cb,IntPtr p);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern void sqlite3_progress_handler(IntPtr db,int steps,Progress cb,IntPtr p);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_prepare_v2(IntPtr db,[MarshalAs(UnmanagedType.LPUTF8Str)]string sql,int size,out IntPtr stmt,IntPtr tail);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_finalize(IntPtr stmt);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_step(IntPtr stmt);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_column_type(IntPtr stmt,int column);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern long sqlite3_column_int64(IntPtr stmt,int column);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern double sqlite3_column_double(IntPtr stmt,int column);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern IntPtr sqlite3_column_text(IntPtr stmt,int column);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)]private static extern int sqlite3_column_bytes(IntPtr stmt,int column);
 private IntPtr db;private GCHandle buffer;private byte[] image;private readonly Authorizer auth;private readonly Progress progress;private readonly long deadline;
 private static void Check(int code){if(code!=OK)throw new InvalidDataException();}
 private static string? S(IntPtr v)=>v==IntPtr.Zero?null:Marshal.PtrToStringUTF8(v);
 private static int Authorize(IntPtr p,int action,IntPtr first,IntPtr second,IntPtr database,IntPtr source)
 {
  try{
   if(source!=IntPtr.Zero||database!=IntPtr.Zero&&S(database)!="main")return 1;
   if(action==21)return 0; // SQLITE_SELECT
   if(action==31)return S(second) is {} function&&Functions.Contains(function)?0:1;
   if(action==20)return S(first) is {} table&&Tables.Contains(table)?0:1;
   return 1;
  }catch{return 1;}
 }
 internal MemorySqlite(byte[] bytes)
 {
  image=bytes;auth=Authorize;deadline=Environment.TickCount64+1800;progress=_=>Environment.TickCount64>deadline?1:0;
  try{
   Check(sqlite3_open_v2(":memory:",out db,2|4|0x8000,IntPtr.Zero));
   // 20 extra bytes per the SQLite deserialize API safety recommendation.
   buffer=GCHandle.Alloc(image,GCHandleType.Pinned);
   Check(sqlite3_deserialize(db,"main",buffer.AddrOfPinnedObject(),image.Length-20,image.Length,4));
   Check(sqlite3_db_config(db,1005,0,out _)); // ENABLE_LOAD_EXTENSION
   Check(sqlite3_db_config(db,1010,1,out _)); // DEFENSIVE
   Check(sqlite3_db_config(db,1017,0,out _)); // TRUSTED_SCHEMA
   sqlite3_limit(db,0,2*1024*1024+65536);sqlite3_limit(db,1,16384);sqlite3_limit(db,2,64);sqlite3_limit(db,7,0);sqlite3_limit(db,5,100000);
   sqlite3_progress_handler(db,10000,progress,IntPtr.Zero);
   Check(sqlite3_exec(db,"PRAGMA temp_store=MEMORY; PRAGMA query_only=ON;",IntPtr.Zero,IntPtr.Zero,IntPtr.Zero));
   Check(sqlite3_set_authorizer(db,auth,IntPtr.Zero));
  }catch{Dispose();throw;}
 }
 internal Query Prepare(string sql)=>new(db,sql);
 public void Dispose(){if(db!=IntPtr.Zero){sqlite3_close(db);db=IntPtr.Zero;}if(buffer.IsAllocated)buffer.Free();Array.Clear(image);}
 internal sealed class Query:IDisposable
 {
  private IntPtr stmt;
  internal Query(IntPtr db,string sql){try{Check(sqlite3_prepare_v2(db,sql,-1,out stmt,IntPtr.Zero));}catch{Dispose();throw;}}
  internal bool Next(){int code=sqlite3_step(stmt);if(code==Row)return true;if(code==Done)return false;throw new InvalidDataException();}
  internal byte[]? Bytes(int col,int max=32768)
  {
   if(sqlite3_column_type(stmt,col)!=Text)return null;var p=sqlite3_column_text(stmt,col);int n=sqlite3_column_bytes(stmt,col);
   if(p==IntPtr.Zero||n<1||n>max)return null;var b=new byte[n];Marshal.Copy(p,b,0,n);if(b.Contains((byte)0))return null;return b;
  }
  internal string? String(int col,int max=32768){var b=Bytes(col,max);return b is null?null:Encoding.UTF8.GetString(b);}
  internal long? Number(int col){var t=sqlite3_column_type(stmt,col);if(t==Integer)return sqlite3_column_int64(stmt,col);if(t==Float){var d=sqlite3_column_double(stmt,col);if(double.IsFinite(d)&&d>=-9007199254740991d&&d<=9007199254740991d)return (long)d;}return null;}
  public void Dispose(){if(stmt!=IntPtr.Zero){sqlite3_finalize(stmt);stmt=IntPtr.Zero;}}
 }
}

