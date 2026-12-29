using System.Diagnostics;
using System.Drawing;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        string? testMode = args.Length == 1 && (args[0] == "--self-test" || args[0] == "--self-test-fallback" || args[0] == "--self-test-export-cancel" || args[0] == "--self-test-export-block") ? args[0] : null;
        bool test = testMode != null;
        if (args.Length != 0 && !test) return 2;
        string root = AppContext.BaseDirectory;
        string id = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar).ToUpperInvariant())))[..24];
        using var mutex = new Mutex(false, @"Local\CLI-Graph-Desktop-" + id);
        bool owned = false;
        try
        {
            try { owned = mutex.WaitOne(0); } catch (AbandonedMutexException) { owned = true; }
            if (!owned)
            {
                if (!test) MessageBox.Show("CLI Graph 已经在运行，请通过任务栏或托盘打开。", "CLI Graph");
                return 3;
            }
            ApplicationConfiguration.Initialize();
            using var graph = new OwnedGraph(root, test);
            using var form = new WorkbenchForm(root, graph, testMode);
            Application.Run(form);
            return form.ExitCode;
        }
        catch (Exception ex)
        {
            if (test) Console.Error.WriteLine("DESKTOP_SELF_TEST_FAILED: " + ex.GetType().Name);
            else MessageBox.Show("无法启动 CLI Graph。请确认便携目录完整，或使用 Start-Portable-Easy.cmd 打开浏览器版。", "CLI Graph", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
        finally { if (owned) mutex.ReleaseMutex(); }
    }
}
internal sealed class OwnedGraph : IDisposable
{
    private readonly Process process;
    private readonly TaskCompletionSource<Uri> ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly HttpClient http = new(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(3) };
    private Task? closing;
    private bool disposed;
    public bool CleanExit { get; private set; }
    public OwnedGraph(string root, bool test = false)
    {
        string core = Path.Combine(root, "core");
        string node = Path.Combine(core, "tools", "node", "node.exe");
        string dotnet = Path.Combine(core, "tools", "dotnet10");
        if (!File.Exists(node) || !File.Exists(Path.Combine(core, "graph", "windows-core-server.mjs")) || !File.Exists(Path.Combine(dotnet, "dotnet.exe")))
            throw new FileNotFoundException("Bundled runtime");
        var start = new ProcessStartInfo(node) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = core, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true };
        start.ArgumentList.Add("graph/windows-core-server.mjs");
        start.ArgumentList.Add("--consumer");
        if (test) start.ArgumentList.Add("--without-codex");
        start.ArgumentList.Add("--tray-control");
        start.Environment["DOTNET_ROOT"] = dotnet;
        start.Environment["DOTNET_ROOT_X64"] = dotnet;
        start.Environment["PATH"] = Path.Combine(core, "tools", "node") + ";" + dotnet + ";" + (Environment.GetEnvironmentVariable("PATH") ?? "");
        start.Environment.Remove("NODE_OPTIONS");
        start.Environment.Remove("NODE_PATH");
        process = new Process { StartInfo = start, EnableRaisingEvents = true };
        process.OutputDataReceived += (_, e) =>
        {
            if (e.Data is { } line && line.StartsWith("GRAPH_READY ", StringComparison.Ordinal) && ValidReady(line[12..], out Uri? address))
                ready.TrySetResult(address!);
        };
        process.ErrorDataReceived += (_, _) => { }; // Never persist child output or local capability.
        process.Exited += (_, _) => ready.TrySetException(new InvalidOperationException("Graph exited"));
        if (!process.Start()) throw new InvalidOperationException("Graph start failed");
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
    }
    internal static bool ValidReady(string s, out Uri? uri)
    {
        return Uri.TryCreate(s, UriKind.Absolute, out uri) && uri.Scheme == "http" && uri.Host == "127.0.0.1" && uri.Port > 0 && uri.AbsolutePath == "/" && uri.UserInfo.Length == 0 && uri.Query.Length == 0 && Regex.IsMatch(uri.Fragment, "^#[a-f0-9]{64}$", RegexOptions.CultureInvariant);
    }
    public bool Exited => disposed || process.HasExited;
    public Task<Uri> Address() => ready.Task.WaitAsync(TimeSpan.FromSeconds(15));
    public async Task<bool> Paused()
    {
        Uri uri = await Address();
        using var req = new HttpRequestMessage(HttpMethod.Get, uri.GetLeftPart(UriPartial.Authority) + "/api/monitor/state");
        req.Headers.TryAddWithoutValidation("X-Graph-Token", uri.Fragment[1..]);
        using var res = await http.SendAsync(req);
        res.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await res.Content.ReadAsByteArrayAsync());
        return json.RootElement.GetProperty("paused").GetBoolean();
    }
    public async Task<bool> SetupBusy()
    {
        Uri uri = await Address();
        using var req = new HttpRequestMessage(HttpMethod.Get, uri.GetLeftPart(UriPartial.Authority) + "/api/graph");
        req.Headers.TryAddWithoutValidation("X-Graph-Token", uri.Fragment[1..]);
        using var res = await http.SendAsync(req);
        res.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await res.Content.ReadAsByteArrayAsync());
        if (json.RootElement.TryGetProperty("monitor_mode", out var monitor) && monitor.ValueKind == JsonValueKind.Object && monitor.TryGetProperty("downloading", out var downloading) && downloading.ValueKind == JsonValueKind.True) return true;
        if (!json.RootElement.TryGetProperty("consumer", out var c)) return false;
        return (c.TryGetProperty("preparing", out var preparing) && preparing.ValueKind == JsonValueKind.True) ||
               (c.TryGetProperty("job", out var job) && job.ValueKind == JsonValueKind.Object &&
                job.TryGetProperty("running", out var running) && running.ValueKind == JsonValueKind.True);
    }
    public Task Close() => closing ??= CloseOwned();
    private async Task CloseOwned()
    {
        if (Exited) { CleanExit = process.ExitCode == 0; return; }
        // Dedicated stdin EOF asks only this server to cleanly close.
        try { process.StandardInput.Close(); } catch { }
        try { await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(8)); CleanExit = process.ExitCode == 0; }
        catch (TimeoutException)
        {
            if (!Exited) process.Kill(entireProcessTree: true);
            await process.WaitForExitAsync();
            CleanExit = false;
        }
    }
    public void Dispose()
    {
        if (disposed) return;
        try
        {
            if (!Exited)
            {
                process.StandardInput.Close();
                if (!process.WaitForExit(8000) && !Exited) { process.Kill(entireProcessTree: true); process.WaitForExit(); }
            }
        }
        catch { }
        disposed = true;
        http.Dispose();
        process.Dispose();
    }
}

internal sealed class WorkbenchForm : Form
{
    private static readonly HashSet<string> OfficialLinks = new(StringComparer.Ordinal)
    {
        "https://github.com/csunichg/CLI-Graph/releases",
        "https://github.com/openai/codex#quickstart",
        "https://learn.chatgpt.com/docs/auth",
        "https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/index.md",
        "https://github.com/MiniMax-AI/minimax-code#2-sign-in-or-bring-your-own-api-key",
        "https://github.com/openai/codex/releases/latest",
        "https://github.com/deepseek-ai/deepseek-harness",
        "https://www.deepseek.com/en/harness/",
        "https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html",
        "https://github.com/MiniMax-AI/minimax-code/blob/main/docs/installation.md",
        "https://github.com/MiniMax-AI/minimax-code#quick-start"
    };
    private static readonly HashSet<string> ExportNames = new(StringComparer.Ordinal)
    {
        "CLI-Graph-diagnostics.json", "CLI-Graph-anonymous-history.json", "CLI-Graph-problem-report.json"
    };
    private static readonly Uri RuntimeHelpUri = new("https://developer.microsoft.com/en-us/microsoft-edge/webview2/");
    private OwnedGraph graph;
    private readonly bool selfTest;
    private readonly string? testMode;
    private readonly string root;
    private WebView2 web = NewWebView();
    private static WebView2 NewWebView() => new() { Dock = DockStyle.Fill, Visible = false };
    private readonly Label loading = new() { Dock = DockStyle.Fill, Text = "正在启动 CLI Graph…", TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 12), Padding = new Padding(28), UseMnemonic = false };
    private readonly FlowLayoutPanel recoveryActions = new() { Dock = DockStyle.Bottom, AutoSize = true, WrapContents = true, Padding = new Padding(16), Visible = false };
    private readonly Button browserFallback = new() { Text = "打开浏览器版（无需安装）", AutoSize = true, Visible = false, MinimumSize = new Size(180, 40) };
    private readonly Button runtimeHelp = new() { Text = "Microsoft 官方下载说明", AutoSize = true, Visible = false, MinimumSize = new Size(180, 40) };
    private readonly Button restartCore = new() { Text = "重新启动本地服务", AutoSize = true, Visible = false, MinimumSize = new Size(180, 40) };
    private readonly NotifyIcon tray;
    private readonly ContextMenuStrip menu = new();
    private readonly System.Windows.Forms.Timer coreWatch = new() { Interval = 750 };
    private bool closing, finished, initialized, disposed, checkingClose, initializing, restarting, coreStopped;
    private Uri? address;
    private string stage = "startup";
    // Only set by explicit --self-test modes. Never use the user's default browser/save dialog in tests.
    private readonly List<Uri> testBrowserLaunches = [];
    private string? testProfile, testSavePath;
    private int testBlockedDownloads, testCanceledDownloads, testAcceptedDownloads;
    private bool testRestartFinished;
    public int ExitCode { get; private set; } = 1;

    public WorkbenchForm(string root, OwnedGraph graph, string? testMode)
    {
        this.root = root; this.graph = graph; this.testMode = testMode; selfTest = testMode != null;
        Text = "CLI Graph";
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        Size = new Size(1220, 820);
        MinimumSize = new Size(760, 520);
        BackColor = Color.White;
        if (Environment.ProcessPath is string exe) Icon = Icon.ExtractAssociatedIcon(exe);
        if (selfTest) { ShowInTaskbar = false; Opacity = 0; }
        Controls.Add(web);
        Controls.Add(loading);
        recoveryActions.Controls.AddRange(new Control[] { browserFallback, runtimeHelp, restartCore });
        Controls.Add(recoveryActions);
        var open = new ToolStripMenuItem("打开工作台");
        var hide = new ToolStripMenuItem("隐藏至托盘（保持运行）");
        var restart = new ToolStripMenuItem("重新启动本地服务（需重新确认开始）");
        var exit = new ToolStripMenuItem("退出 CLI Graph");
        menu.Items.AddRange(new ToolStripItem[] { open, hide, new ToolStripSeparator(), restart, exit });
        tray = new NotifyIcon { Text = "CLI Graph", Icon = Icon ?? SystemIcons.Application, ContextMenuStrip = menu, Visible = !selfTest };
        open.Click += (_, _) => RestoreWindow();
        tray.DoubleClick += (_, _) => RestoreWindow();
        hide.Click += (_, _) => HideToTray();
        restart.Click += async (_, _) => await RestartOwnedCore();
        exit.Click += (_, _) => Close();
        browserFallback.Click += (_, _) =>
        {
            // The current local session opens only in response to this button.
            if (address != null && !graph.Exited && OpenBrowser(address))
                loading.Text = "浏览器版已请求打开。请保持 CLI Graph 窗口或托盘运行；退出此应用会停止本地服务。";
        };
        runtimeHelp.Click += (_, _) => OpenBrowser(RuntimeHelpUri);
        restartCore.Click += async (_, _) => await RestartOwnedCore();
        coreWatch.Tick += (_, _) =>
        {
            if (!closing && !restarting && !initializing && graph.Exited && !coreStopped)
                ShowCoreStopped();
        };
        Shown += async (_, _) => { coreWatch.Start(); await InitializeDesktop(); };
        FormClosing += CloseRequested;
    }

    private void RestoreWindow()
    {
        if (closing) return;
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }
    private void HideToTray()
    {
        if (closing) return;
        Hide(); // explicit menu action only; normal Close always stops the owned observation process.
        tray.Text = "CLI Graph · 后台";
        if (!selfTest) tray.ShowBalloonTip(1500, "CLI Graph", "工作台仍在后台运行，可从托盘重新打开或退出。", ToolTipIcon.Info);
    }
    private bool OpenBrowser(Uri uri)
    {
        if (selfTest) { testBrowserLaunches.Add(uri); return true; }
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); return true; }
        catch { MessageBox.Show("无法打开浏览器。请检查系统默认浏览器设置。", "CLI Graph"); return false; }
    }
    private bool IsLocal(string raw) =>
        address != null && Uri.TryCreate(raw, UriKind.Absolute, out var uri) &&
        uri.Scheme == "http" && uri.Host == "127.0.0.1" && uri.Port == address.Port && uri.UserInfo.Length == 0;
    private bool LocalNavigation(string raw) => IsLocal(raw) && Uri.TryCreate(raw, UriKind.Absolute, out var uri) && uri.AbsolutePath == "/" && uri.Query.Length == 0;
    private void MaybeOfficial(string raw, bool byUser)
    {
        if (byUser && OfficialLinks.Contains(raw) && Uri.TryCreate(raw, UriKind.Absolute, out var uri)) OpenBrowser(uri);
    }

    private async Task InitializeDesktop()
    {
        if (initialized || closing) return; initialized = true; initializing = true;
        try
        {
            stage = "local graph";
            address = await graph.Address();
            if (closing) return;
            if (!await graph.Paused()) throw new InvalidOperationException("Welcome must precede observation");
            stage = "WebView2 Runtime availability";
            foreach (string name in new[] { "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", "WEBVIEW2_USER_DATA_FOLDER", "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "WEBVIEW2_RELEASE_CHANNEL_PREFERENCE", "WEBVIEW2_CHANNEL_SEARCH_KIND", "WEBVIEW2_RELEASE_CHANNELS", "WEBVIEW2_WAIT_FOR_SCRIPT_DEBUGGER", "WEBVIEW2_PIPE_FOR_SCRIPT_DEBUGGER" })
                Environment.SetEnvironmentVariable(name, null, EnvironmentVariableTarget.Process);
            // The deterministic fallback test exercises the exact missing-runtime branch without uninstalling anything.
            if (testMode == "--self-test-fallback" || string.IsNullOrWhiteSpace(CoreWebView2Environment.GetAvailableBrowserVersionString()))
                throw new WebView2RuntimeNotFoundException();
            stage = "isolated WebView2";
            string profile = Path.GetFullPath(Path.Combine(root, "core", "data", selfTest ? "desktop-self-test-" + Guid.NewGuid().ToString("N") : "desktop-webview2"));
            string data = Path.GetDirectoryName(profile)!;
            string core = Path.GetDirectoryName(data)!;
            if ((File.GetAttributes(core) & FileAttributes.ReparsePoint) != 0 ||
                (Directory.Exists(data) && (File.GetAttributes(data) & FileAttributes.ReparsePoint) != 0) ||
                (Directory.Exists(profile) && (File.GetAttributes(profile) & FileAttributes.ReparsePoint) != 0))
                throw new InvalidOperationException("Unsafe desktop profile path");
            Directory.CreateDirectory(profile);
            if (selfTest) testProfile = profile;
            // Never use a user's Edge profile or an inherited debugging override.
            var env = await CoreWebView2Environment.CreateAsync(null, profile, new CoreWebView2EnvironmentOptions("--no-proxy-server"));
            if (closing) return;
            // Enterprise policy can override user-data paths; fail closed if not app-local.
            if (!string.Equals(Path.GetFullPath(env.UserDataFolder).TrimEnd(Path.DirectorySeparatorChar), profile.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Unexpected WebView2 profile");
            await web.EnsureCoreWebView2Async(env);
            if (closing) return;
            var view = web.CoreWebView2;
            if (selfTest) view.Profile.DefaultDownloadFolderPath = profile;
            view.Settings.AreDevToolsEnabled = false;
            view.Settings.AreDefaultContextMenusEnabled = false;
            view.Settings.IsStatusBarEnabled = false;
            view.Settings.IsWebMessageEnabled = false;
            view.Settings.AreHostObjectsAllowed = false;
            view.NavigationStarting += (_, e) => { if (!LocalNavigation(e.Uri)) { e.Cancel = true; MaybeOfficial(e.Uri, e.IsUserInitiated); } };
            view.FrameNavigationStarting += (_, e) => e.Cancel = true;
            view.NewWindowRequested += (_, e) => { e.Handled = true; MaybeOfficial(e.Uri, e.IsUserInitiated); };
            foreach (string pattern in new[] { "http://*/*", "https://*/*" })
                view.AddWebResourceRequestedFilter(pattern, CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            view.WebResourceRequested += (_, e) =>
            {
                if (!IsLocal(e.Request.Uri)) e.Response = env.CreateWebResourceResponse(new MemoryStream(), 403, "Blocked", "Content-Type: text/plain");
            };
            view.PermissionRequested += (_, e) =>
            {
                if (!AllowsPermission(e.Uri, e.PermissionKind, e.IsUserInitiated))
                    e.State = CoreWebView2PermissionState.Deny;
            };
            view.DownloadStarting += Download;
            WebView2 viewControl = web;
            view.ProcessFailed += (_, _) =>
            {
                if (!closing && !selfTest && ReferenceEquals(web, viewControl)) BeginInvoke(new Action(() => { if (!closing && ReferenceEquals(web, viewControl)) ShowFallback("独立窗口发生错误，可先打开浏览器版；若本地服务异常，请重新启动本地服务。", true); }));
            };
            stage = "local navigation";
            // WebView2 may finish an earlier, cancelled navigation after this one starts.
            // Only the explicit new localhost document can satisfy the startup/restart gate.
            Uri target = address ?? throw new InvalidOperationException("Missing local address");
            ulong? navigationId = null;
            int unrelatedCompletions = 0;
            var navigation = new TaskCompletionSource<(bool Success, CoreWebView2WebErrorStatus Error)>(TaskCreationOptions.RunContinuationsAsynchronously);
            EventHandler<CoreWebView2NavigationStartingEventArgs> started = (_, e) =>
            {
                if (!e.Cancel && navigationId == null &&
                    Uri.TryCreate(e.Uri, UriKind.Absolute, out var requested) &&
                    string.Equals(requested.AbsoluteUri, target.AbsoluteUri, StringComparison.Ordinal))
                    navigationId = e.NavigationId;
            };
            EventHandler<CoreWebView2NavigationCompletedEventArgs> complete = (_, e) =>
            {
                if (navigationId.HasValue && e.NavigationId == navigationId.Value)
                    navigation.TrySetResult((e.IsSuccess, e.WebErrorStatus));
                else unrelatedCompletions++;
            };
            view.NavigationStarting += started;
            view.NavigationCompleted += complete;
            try
            {
                web.Visible = true;
                web.BringToFront();
                // In the isolated restart test, queue a disallowed loopback navigation first.
                // The existing guards cancel it; it must not become the new document result.
                if (selfTest && restarting) view.Navigate("http://127.0.0.1:1/");
                view.Navigate(target.AbsoluteUri);
                var result = await navigation.Task.WaitAsync(TimeSpan.FromSeconds(20));
                if (closing) return;
                if (!result.Success || !LocalNavigation(view.Source))
                {
                    if (selfTest) Console.Error.WriteLine("DESKTOP_LOCAL_NAVIGATION_STATUS " + result.Error);
                    throw new InvalidOperationException("Local navigation failed");
                }
                if (selfTest) Console.WriteLine("DESKTOP_STARTUP_NAVIGATION_ID_OK ignored=" + unrelatedCompletions);
            }
            finally
            {
                view.NavigationStarting -= started;
                view.NavigationCompleted -= complete;
            }
            loading.Visible = false;
            tray.Text = "CLI Graph";
            recoveryActions.Visible = false;
            coreStopped = false;
            initializing = false;
            if (selfTest && !restarting) await TestDesktop();
            else if (selfTest && restarting) testRestartFinished = true;
            else ExitCode = 0;
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (closing) return;
            ShowFallback("此电脑缺少 Microsoft Edge WebView2 Runtime。\n\n可以直接打开现有浏览器继续使用（无需安装）。\n如果希望使用独立窗口，请打开 Microsoft 官方说明，选择适合 x64 Windows 的 Evergreen Runtime 联网或离线安装包；完成后退出并重新打开 CLI Graph。\n\n本程序不会自动下载或安装。", true);
            if (testMode == "--self-test-fallback")
            {
                try { await TestMissingRuntime(); }
                catch (Exception ex) { Console.Error.WriteLine("DESKTOP_SELF_TEST_FAILED " + stage + ": " + ex.GetType().Name); Close(); }
            }
            else if (selfTest) { Console.Error.WriteLine("DESKTOP_SELF_TEST_FAILED missing runtime"); Close(); }
        }
        catch (Exception ex)
        {
            if (closing) return;
            if (selfTest) { Console.Error.WriteLine("DESKTOP_SELF_TEST_FAILED " + stage + ": " + ex.GetType().Name); Close(); }
            else if (graph.Exited || address == null) ShowCoreStopped("本地服务未成功启动。请确认完整解压便携包，再点击重新启动。");
            else ShowFallback("无法显示独立工作台。请确认 Microsoft Edge WebView2 Runtime 已正常安装，或直接打开浏览器版。", true);
        }
        finally { initializing = false; }
    }

    private bool AllowsPermission(string uri, CoreWebView2PermissionKind kind, bool fromGesture) =>
        IsLocal(uri) && kind == CoreWebView2PermissionKind.Notifications && fromGesture;

    private void ShowFallback(string message, bool showHelp)
    {
        web.Visible = false;
        loading.Text = message;
        loading.Visible = true;
        loading.BringToFront();
        browserFallback.Visible = address != null && !graph.Exited;
        runtimeHelp.Visible = showHelp;
        restartCore.Visible = true;
        recoveryActions.Visible = true;
        recoveryActions.BringToFront();
    }
    private void ShowCoreStopped(string? text = null)
    {
        coreStopped = true;
        tray.Text = "CLI Graph \u00b7 \u672c\u5730\u670d\u52a1\u5df2\u505c\u6b62";
        address = null;
        ShowFallback(text ?? "本地监控服务已停止。没有自动重新启动。\n\n点击重新启动会启动新的本地会话，并回到欢迎页。选择开始后才重新采集。", false);
    }
    private async Task RestartOwnedCore()
    {
        if (closing || restarting || initializing) return;
        restarting = true;
        restartCore.Enabled = false;
        try
        {
            if (!selfTest && !graph.Exited)
            {
                bool busy = false;
                try { busy = await graph.SetupBusy(); } catch { }
                if (closing) return;
                string message = busy ? "工具安装或版本验证仍在进行。重新启动可能中断它。确定重新启动？" :
                    "此操作只会关闭并重新启动 CLI Graph 的本地监控服务。重新开始前需再次确认。继续？";
                if (MessageBox.Show(this, message, "CLI Graph", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                    return;
            }
            recoveryActions.Visible = false;
            loading.Text = "正在重新启动本地服务…";
            loading.Visible = true;
            loading.BringToFront();
            web.Visible = false;
            await graph.Close();
            if (closing) return;
            graph.Dispose();
            graph = new OwnedGraph(root, selfTest);
            address = null;
            coreStopped = false;
            Controls.Remove(web);
            web.Dispose();
            web = NewWebView();
            Controls.Add(web);
            initialized = false;
            await InitializeDesktop();
        }
        catch
        {
            if (!closing) ShowCoreStopped("本地服务重新启动失败。请确认便携目录完整后重试。");
        }
        finally
        {
            restarting = false;
            if (!closing) restartCore.Enabled = true;
        }
    }
    private static string? CanonicalExportName(string suggested)
    {
        // Chromium may propose "name (1).json" when its default download location already contains that name.
        // Accept only the listed canonical names and their bounded collision suffix; never the suggested path itself.
        foreach (string allowed in ExportNames)
        {
            if (allowed == suggested) return allowed;
            string stem = Path.GetFileNameWithoutExtension(allowed);
            if (Regex.IsMatch(suggested, "^" + Regex.Escape(stem) + @" \([1-9][0-9]{0,3}\)\.json$", RegexOptions.CultureInvariant))
                return allowed;
        }
        return null;
    }
    private void Download(object? sender, CoreWebView2DownloadStartingEventArgs e)
    {
        e.Handled = true;
        string? name = CanonicalExportName(Path.GetFileName(e.ResultFilePath));
        bool safe = address != null && e.DownloadOperation.Uri.StartsWith("blob:" + address.GetLeftPart(UriPartial.Authority) + "/", StringComparison.Ordinal) && name != null;
        if (selfTest) Console.WriteLine("DESKTOP_TEST_DOWNLOAD_EVENT " + (safe ? "allowed" : "blocked") + " " + (name ?? "unrecognized") + " " + (address != null && e.DownloadOperation.Uri.StartsWith("blob:" + address.GetLeftPart(UriPartial.Authority) + "/", StringComparison.Ordinal) ? "local-blob" : "other"));
        if (!safe) { e.Cancel = true; if (selfTest) testBlockedDownloads++; return; }
        var deferral = e.GetDeferral();
        BeginInvoke(new Action(() =>
        {
            try
            {
                if (closing) { e.Cancel = true; return; }
                if (selfTest)
                {
                    // The test selects only a new path inside its own disposable profile and exports synthetic bytes.
                    if (testSavePath == null) { e.Cancel = true; testCanceledDownloads++; return; }
                    e.ResultFilePath = testSavePath;
                    testAcceptedDownloads++;
                    return;
                }
                using var save = new SaveFileDialog { FileName = name!, Filter = "JSON (*.json)|*.json", DefaultExt = "json", AddExtension = true, OverwritePrompt = true };
                if (save.ShowDialog(this) == DialogResult.OK) e.ResultFilePath = save.FileName;
                else e.Cancel = true;
            }
            catch { e.Cancel = true; }
            finally { deferral.Complete(); }
        }));
    }
    private async Task<bool> WaitJs(string condition)
    {
        for (int i = 0; i < 150; i++)
        {
            if (closing) return false;
            if (await web.CoreWebView2.ExecuteScriptAsync(condition) == "true") return true;
            await Task.Delay(100);
        }
        return false;
    }
    private async Task TestDesktop()
    {
        stage = "welcome and rail";
        if (!await WaitJs("!!document.querySelector('.activity-rail') && document.querySelector('#consumerWelcome')?.open === true && document.querySelector('#consumerStart')?.disabled === false"))
            throw new InvalidOperationException();
        if (!await graph.Paused()) throw new InvalidOperationException();
        if (!LocalNavigation(address!.AbsoluteUri) || IsLocal("https://example.invalid/") || IsLocal("http://127.0.0.1:1/")) throw new InvalidOperationException();
        var blocked = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        EventHandler<CoreWebView2NavigationStartingEventArgs> verifyBlock = (_, e) => { if (e.Uri == "https://example.invalid/") blocked.TrySetResult(e.Cancel); };
        web.CoreWebView2.NavigationStarting += verifyBlock;
        web.CoreWebView2.Navigate("https://example.invalid/");
        bool canceled = await blocked.Task.WaitAsync(TimeSpan.FromSeconds(4));
        web.CoreWebView2.NavigationStarting -= verifyBlock;
        if (!canceled || !LocalNavigation(web.CoreWebView2.Source)) throw new InvalidOperationException();
        Console.WriteLine("DESKTOP_WELCOME_AND_LOCAL_GUARD_OK");
        // Chromium intentionally limits successive scripted downloads. Each synthetic block/cancel
        // path therefore gets its own isolated profile and no process observation start.
        if (testMode == "--self-test-export-block" || testMode == "--self-test-export-cancel")
        {
            stage = testMode == "--self-test-export-block" ? "blocked export event" : "canceled export event";
            bool blockedCase = testMode == "--self-test-export-block";
            await TriggerExport(blockedCase ? "desktop-unapproved-fixture.json" : "CLI-Graph-diagnostics.json");
            if (!await WaitUntil(() => blockedCase ? testBlockedDownloads == 1 : testCanceledDownloads == 1) || !await graph.Paused())
                throw new InvalidOperationException();
            Console.WriteLine(blockedCase ? "DESKTOP_EXPORT_BLOCK_OK" : "DESKTOP_EXPORT_CANCEL_OK");
            ExitCode = 0;
            Close();
            return;
        }
        stage = "explicit start in desktop";
        await web.CoreWebView2.ExecuteScriptAsync("document.querySelector('#consumerStart').click()");
        if (!await WaitJs("!document.querySelector('#consumerGuide')?.hidden && !!document.querySelector('#consumerGuideChoices input[value=codex]')"))
            throw new InvalidOperationException();
        await web.CoreWebView2.ExecuteScriptAsync("document.querySelector('#consumerGuideChoices input[value=codex]').click(); document.querySelector('#consumerGuideStart').click()");
        if (!await WaitJs("document.querySelector('#consumerWelcome')?.open === false && !document.querySelector('#page-overview')?.hidden"))
            throw new InvalidOperationException();
        if (await graph.Paused()) throw new InvalidOperationException();
        Console.WriteLine("DESKTOP_EXPLICIT_START_OK");
        stage = "native page navigation";
        await web.CoreWebView2.ExecuteScriptAsync("document.querySelector('[data-page=tasks]').click()");
        if (!await WaitJs("!document.querySelector('#page-tasks')?.hidden && document.querySelector('[data-page=tasks]').getAttribute('aria-current') === 'page'"))
            throw new InvalidOperationException();
        await web.CoreWebView2.ExecuteScriptAsync("document.querySelector('[data-page=overview]').click()");
        if (!await WaitJs("!document.querySelector('#page-overview')?.hidden")) throw new InvalidOperationException();
        Console.WriteLine("DESKTOP_NAVIGATION_OK");
        stage = "tray hide and restore";
        HideToTray();
        if (Visible || graph.Exited || await graph.Paused()) throw new InvalidOperationException();
        RestoreWindow();
        if (!Visible) throw new InvalidOperationException();
        Console.WriteLine("DESKTOP_TRAY_BACKGROUND_OK");
        stage = "notification permission policy";
        if (!AllowsPermission(address!.AbsoluteUri, CoreWebView2PermissionKind.Notifications, true) ||
            AllowsPermission(address.AbsoluteUri, CoreWebView2PermissionKind.Notifications, false) ||
            AllowsPermission("https://example.invalid/", CoreWebView2PermissionKind.Notifications, true) ||
            AllowsPermission(address.AbsoluteUri, CoreWebView2PermissionKind.Geolocation, true)) throw new InvalidOperationException();
        // No toast is raised. A non-gesture JavaScript request must never grant notification permission.
        await web.CoreWebView2.ExecuteScriptAsync("window.__desktopNotificationResult='unsupported';if(window.Notification && Notification.requestPermission){window.__desktopNotificationResult='pending';Notification.requestPermission().then(x=>window.__desktopNotificationResult=x).catch(()=>window.__desktopNotificationResult='error');}");
        if (!await WaitJs("window.__desktopNotificationResult !== 'pending' && window.__desktopNotificationResult !== 'granted'")) throw new InvalidOperationException();
        Console.WriteLine("DESKTOP_NOTIFICATION_GUARD_OK");
        stage = "actual synthetic blob export";
        if (CanonicalExportName("CLI-Graph-diagnostics (2).json") != "CLI-Graph-diagnostics.json" ||
            CanonicalExportName("CLI-Graph-problem-report (2).json") != "CLI-Graph-problem-report.json" ||
            CanonicalExportName("CLI-Graph-anonymous-history.json") != "CLI-Graph-anonymous-history.json" ||
            CanonicalExportName("other.json") != null) throw new InvalidOperationException();
        testSavePath = Path.Combine(testProfile!, "synthetic-export-fixture.json");
        stage = "accepted export event";
        await TriggerExport("CLI-Graph-problem-report.json");
        if (!await WaitUntil(() => testAcceptedDownloads == 1 && File.Exists(testSavePath))) throw new InvalidOperationException();
        stage = "exported synthetic bytes";
        if (!await WaitUntil(() => ReadFixtureMatches(testSavePath))) throw new InvalidOperationException();
        testSavePath = null;
        Console.WriteLine("DESKTOP_SAVE_AS_OK");
        stage = "owned core exit and explicit restart";
        OwnedGraph old = graph;
        Uri oldAddress = address!;
        await old.Close();
        if (!old.CleanExit || !await WaitUntil(() => coreStopped && restartCore.Visible && !browserFallback.Visible)) throw new InvalidOperationException();
        await Task.Delay(900);
        if (!ReferenceEquals(graph, old) || !graph.Exited) throw new InvalidOperationException("Unexpected auto-restart");
        restartCore.PerformClick();
        if (!await WaitUntil(() => testRestartFinished && !restarting && !ReferenceEquals(graph, old))) throw new InvalidOperationException();
        if (!await WaitJs("document.querySelector('#consumerWelcome')?.open === true && document.querySelector('#consumerStart')?.disabled === false")) throw new InvalidOperationException();
        if (!await graph.Paused() || address == null || address.Fragment == oldAddress.Fragment) throw new InvalidOperationException();
        Console.WriteLine("DESKTOP_EXPLICIT_CORE_RESTART_OK");
        ExitCode = 0;
        Close();
    }
    private async Task TriggerExport(string name)
    {
        string script = "(()=>{const a=document.createElement('a');const b=new Blob([" + JsonSerializer.Serialize("{\"desktopTest\":true}") +
            "],{type:'application/json'});const u=URL.createObjectURL(b);a.href=u;a.download=" + JsonSerializer.Serialize(name) +
            ";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);})()";
        // The isolated test uses the browser's own user-gesture simulation for a synthetic local blob only.
        await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Runtime.evaluate", JsonSerializer.Serialize(new { expression = script, userGesture = true }));
    }
    private static bool ReadFixtureMatches(string? path)
    {
        if (path == null) return false;
        try { return File.ReadAllText(path) == "{\"desktopTest\":true}"; } catch { return false; }
    }
    private async Task<bool> WaitUntil(Func<bool> condition)
    {
        for (int i = 0; i < 150; i++)
        {
            if (closing) return false;
            if (condition()) return true;
            await Task.Delay(100);
        }
        return false;
    }
    private async Task TestMissingRuntime()
    {
        stage = "deterministic missing runtime and explicit actions";
        if (testBrowserLaunches.Count != 0 || !browserFallback.Visible || !runtimeHelp.Visible || !loading.Text.Contains("WebView2 Runtime", StringComparison.Ordinal) || !await graph.Paused())
            throw new InvalidOperationException();
        runtimeHelp.PerformClick();
        browserFallback.PerformClick();
        if (testBrowserLaunches.Count != 2 || testBrowserLaunches[0] != RuntimeHelpUri || testBrowserLaunches[1] != address || !await graph.Paused())
            throw new InvalidOperationException();
        Console.WriteLine("DESKTOP_MISSING_RUNTIME_GUIDANCE_AND_WEB_FALLBACK_OK");
        ExitCode = 0;
        Close();
    }
    private async void CloseRequested(object? sender, FormClosingEventArgs e)
    {
        if (finished) return;
        e.Cancel = true;
        if (closing || checkingClose) return;
        if (!selfTest && !graph.Exited && e.CloseReason != CloseReason.WindowsShutDown)
        {
            checkingClose = true;
            bool busy = false;
            try { busy = await graph.SetupBusy(); } catch { }
            finally { checkingClose = false; }
            if (busy && MessageBox.Show(this, "工具安装或版本验证仍在进行。退出可能中断它。是否确认退出？", "CLI Graph", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                return;
        }
        closing = true;
        coreWatch.Stop();
        tray.Visible = false;
        web.Dispose();
        try
        {
            await graph.Close();
            if (selfTest)
            {
                if (!graph.CleanExit) ExitCode = 1;
                else if (ExitCode == 0) Console.WriteLine("DESKTOP_SELF_TEST_OK OWNED_CHILD_EXITED");
            }
        }
        catch { ExitCode = 1; }
        finally { finished = true; Close(); }
    }
    protected override void Dispose(bool disposing)
    {
        if (disposing && !disposed) { disposed = true; coreWatch.Dispose(); tray.Visible = false; tray.Dispose(); menu.Dispose(); graph.Dispose(); }
        base.Dispose(disposing);
    }
}
