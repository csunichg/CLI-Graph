using System.Diagnostics;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class Program
{
 private static readonly HashSet<string> Optional=["dsh","kimi-code","minimax-code"];
 [STAThread]
 private static int Main(string[] args)
 {
  bool test=false;List<string> options=[];HashSet<string> dlcs=[],sessions=[];bool optIn=false,remember=false;
  try{
   for(int i=0;i<args.Length;i++)
   {
    var a=args[i];
    if(a=="--self-test")test=true;
    else if(a=="--sessions"){optIn=true;options.Add(a);}
    else if(a=="--remember-workspaces"){remember=true;options.Add(a);}
    else if((a=="--dlc"||a=="--session-dlc")&&i+1<args.Length&&Optional.Contains(args[i+1]))
    {
     var id=args[++i];if(!(a=="--dlc"?dlcs:sessions).Add(id))throw new ArgumentException();
     options.Add(a);options.Add(id);
    }
    else throw new ArgumentException();
   }
   if((sessions.Count>0||remember)&&!optIn||!sessions.IsSubsetOf(dlcs)||test&&optIn)throw new ArgumentException();
   if(!File.Exists(Path.Combine(Environment.CurrentDirectory,"graph","windows-core-server.mjs")))throw new InvalidOperationException("请从 CLI Graph 目录启动。");
   ApplicationConfiguration.Initialize();
   using var child=new GraphChild(options);
   if(test)
   {
    using var icon=new NotifyIcon{Icon=System.Drawing.SystemIcons.Application,Text="CLI Graph",Visible=false};
    child.SelfTest().GetAwaiter().GetResult();Console.WriteLine("TRAY_SELF_TEST_OK");return 0;
   }
   using var tray=new GraphTray(child);Application.Run(tray);return 0;
  }catch{
   if(test)Console.Error.WriteLine("TRAY_SELF_TEST_FAILED");
   else MessageBox.Show("无法启动 CLI Graph 托盘。请确认 Node.js、.NET 10 Desktop Runtime 和图谱目录完整。","CLI Graph",MessageBoxButtons.OK,MessageBoxIcon.Warning);
   return 1;
  }
 }
}
internal sealed class GraphChild:IDisposable
{
 private readonly Process child;private readonly HttpClient http=new(new HttpClientHandler{UseProxy=false,AllowAutoRedirect=false}){Timeout=System.Threading.Timeout.InfiniteTimeSpan};
 private readonly TaskCompletionSource<Uri> ready=new(TaskCreationOptions.RunContinuationsAsynchronously);
 private bool disposed,closing;
 internal GraphChild(IEnumerable<string> options)
 {
  var p=new ProcessStartInfo("node.exe"){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,WorkingDirectory=Environment.CurrentDirectory};
  p.ArgumentList.Add("graph/windows-core-server.mjs");p.ArgumentList.Add("--tray-control");
  foreach(var arg in options)p.ArgumentList.Add(arg);
  child=new Process{StartInfo=p,EnableRaisingEvents=true};
  child.OutputDataReceived+=(_,e)=>{
   if(e.Data is { } line&&line.StartsWith("GRAPH_READY ",StringComparison.Ordinal)&&Uri.TryCreate(line[12..],UriKind.Absolute,out var uri)&&uri.Scheme=="http"&&uri.Host=="127.0.0.1"&&uri.Port>0&&uri.AbsolutePath=="/"&&string.IsNullOrEmpty(uri.UserInfo)&&string.IsNullOrEmpty(uri.Query)&&Regex.IsMatch(uri.Fragment,"^#[0-9a-f]{64}$"))ready.TrySetResult(uri);
  };
  child.ErrorDataReceived+=(_,_)=>{}; // no raw CLI output or capability in tray logs
  child.Exited+=(_,_)=>ready.TrySetException(new InvalidOperationException("Graph stopped"));
  if(!child.Start())throw new InvalidOperationException("Graph process start failed");
  child.BeginOutputReadLine();child.BeginErrorReadLine();
 }
 internal bool Exited=>child.HasExited;
 private async Task<Uri> Address()=>await ready.Task.WaitAsync(TimeSpan.FromSeconds(15));
 internal async Task Open()
 {
  var uri=await Address();if(Exited)throw new InvalidOperationException();
  Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true});
 }
 private async Task<JsonDocument> Request(string route,bool post)
 {
  var uri=await Address();var origin=uri.GetLeftPart(UriPartial.Authority);
  using var req=new HttpRequestMessage(post?HttpMethod.Post:HttpMethod.Get,origin+route);
  req.Headers.TryAddWithoutValidation("X-Graph-Token",uri.Fragment[1..]);
  if(post){req.Headers.TryAddWithoutValidation("Origin",origin);req.Content=new ByteArrayContent([]);}
  // Resume reconstructs the collector, including a bounded Windows boot-time query (up to 5s).
  // Keep ordinary state/control calls short; wait for the same resume request, never retry it.
  using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(route=="/api/monitor/resume"?12:3));
  using var res=await http.SendAsync(req,deadline.Token);res.EnsureSuccessStatusCode();
  return JsonDocument.Parse(await res.Content.ReadAsByteArrayAsync(deadline.Token));
 }
 internal async Task<(bool paused,int generation)> State()
 {
  using var doc=await Request("/api/monitor/state",false);var c=doc.RootElement;return(c.GetProperty("paused").GetBoolean(),c.GetProperty("generation").GetInt32());
 }
 internal async Task Control(bool pause)
 {
  using var doc=await Request(pause?"/api/monitor/pause":"/api/monitor/resume",true);
  if(doc.RootElement.GetProperty("paused").GetBoolean()!=pause)throw new InvalidOperationException("Control was not applied");
 }
 internal async Task Close()
 {
  if(closing)return;closing=true;
  if(!Exited)
  {
   try{using var doc=await Request("/api/monitor/shutdown",true);}catch{}
   // EOF on this dedicated parent pipe also tells the owned server to shut down.
   try{child.StandardInput.Close();}catch{}
   try{await child.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(8));}
   catch(TimeoutException){if(!Exited)child.Kill(entireProcessTree:true);await child.WaitForExitAsync();}
  }
 }
 internal async Task SelfTest()
 {
  string stage="initial";
  try{
   var initial=await State();if(initial.paused||initial.generation!=1)throw new InvalidOperationException();
   stage="pause";await Control(true);var paused=await State();if(!paused.paused)throw new InvalidOperationException();
   stage="resume";await Control(false);var resumed=await State();if(resumed.paused||resumed.generation!=2)throw new InvalidOperationException();
   stage="close";await Close();if(!Exited)throw new InvalidOperationException();
  }catch(Exception e){Console.Error.WriteLine("TRAY_SELF_TEST_STAGE="+stage+" TYPE="+e.GetType().Name);throw;}
 }
 public void Dispose()
 {
  if(disposed)return;disposed=true;
  try{if(!Exited){child.StandardInput.Close();if(!child.WaitForExit(8000)){child.Kill(entireProcessTree:true);child.WaitForExit();}}}catch{}
  http.Dispose();child.Dispose();
 }
}
internal sealed class GraphTray:ApplicationContext
{
 private readonly GraphChild graph;private readonly NotifyIcon icon;private readonly ContextMenuStrip menu=new();
 private readonly ToolStripMenuItem status=new("正在启动…"){Enabled=false},open=new("打开图谱"),pause=new("暂停监控"),resume=new("恢复监控"),exit=new("退出图谱");
 private readonly System.Windows.Forms.Timer timer=new(){Interval=1000};private bool busy,closing;
 internal GraphTray(GraphChild child)
 {
  graph=child;menu.Items.AddRange([status,new ToolStripSeparator(),open,pause,resume,new ToolStripSeparator(),exit]);open.Enabled=pause.Enabled=resume.Enabled=false;
  icon=new NotifyIcon{Icon=System.Drawing.SystemIcons.Application,Text="CLI Graph",ContextMenuStrip=menu,Visible=true};
  icon.DoubleClick+=async(_,_)=>await Run(async()=>await graph.Open());open.Click+=async(_,_)=>await Run(async()=>await graph.Open());
  pause.Click+=async(_,_)=>await Run(async()=>await graph.Control(true));resume.Click+=async(_,_)=>await Run(async()=>await graph.Control(false));
  exit.Click+=async(_,_)=>{if(closing)return;closing=true;timer.Stop();status.Text="正在退出…";open.Enabled=pause.Enabled=resume.Enabled=exit.Enabled=false;try{await graph.Close();}finally{ExitThread();}};
  timer.Tick+=async(_,_)=>await RefreshState();timer.Start();
 }
 private async Task Run(Func<Task> action)
 {
  if(busy||closing)return;busy=true;
  try{await action();}catch{status.Text="操作未完成；请重试";}finally{busy=false;}
  await RefreshState();
 }
 private async Task RefreshState()
 {
  if(busy||closing)return;busy=true;
  try{
   if(graph.Exited){status.Text="图谱已停止";open.Enabled=pause.Enabled=resume.Enabled=false;return;}
   var (paused,_)=await graph.State();
   status.Text=paused?"监控已暂停（CLI 仍运行）":"监控运行中";
   icon.Text=paused?"CLI Graph · 已暂停":"CLI Graph · 运行中";open.Enabled=true;pause.Enabled=!paused;resume.Enabled=paused;
  }catch{status.Text="正在连接本地图谱";open.Enabled=pause.Enabled=resume.Enabled=false;}
  finally{busy=false;}
 }
 protected override void ExitThreadCore(){timer.Stop();icon.Visible=false;base.ExitThreadCore();}
 protected override void Dispose(bool disposing){if(disposing){timer.Dispose();icon.Visible=false;icon.Dispose();menu.Dispose();}base.Dispose(disposing);}
}
