import AppKit
import Foundation
import WebKit
import UniformTypeIdentifiers

final class MenuAgent: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var window: NSWindow?
    private let links: Set<String> = [
        "https://github.com/csunichg/CLI-Graph/releases",
        "https://learn.chatgpt.com/docs/auth",
        "https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/index.md",
        "https://github.com/MiniMax-AI/minimax-code#2-sign-in-or-bring-your-own-api-key",
        "https://github.com/openai/codex#quickstart",
        "https://github.com/openai/codex/releases/latest",
        "https://github.com/deepseek-ai/deepseek-harness",
        "https://www.deepseek.com/en/harness/",
        "https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html",
        "https://github.com/MiniMax-AI/minimax-code/blob/main/docs/installation.md",
        "https://github.com/MiniMax-AI/minimax-code#quick-start"
    ]
    private var item: NSStatusItem!
    private let server = Process()
    private let input = Pipe()
    private let output = Pipe()
    private var page: URL?
    private var pending = Data()
    private var stopping = false
    private let openItem = NSMenuItem(title: "正在启动…", action: #selector(showPage), keyEquivalent: "o")

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let url = Bundle.main.url(forResource: "Status", withExtension: "svg"),
           let mark = NSImage(contentsOf: url) {
            mark.size = NSSize(width: 18, height: 18)
            mark.isTemplate = true
            item.button?.image = mark
        }
        installMenus()
        if item.button?.image == nil { item.button?.title = "CLI Graph" }
        item.button?.toolTip = "CLI Graph"
        let menu = NSMenu()
        menu.autoenablesItems = false
        openItem.target = self
        openItem.isEnabled = false
        menu.addItem(openItem)
        menu.addItem(withTitle: "隐藏窗口", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h").target = NSApp
        menu.addItem(withTitle: "在浏览器打开", action: #selector(openBrowser), keyEquivalent: "b").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出并停止监控", action: #selector(quit), keyEquivalent: "q").target = self
        item.menu = menu

        let root = Bundle.main.bundleURL.deletingLastPathComponent().resolvingSymlinksInPath()
        let files = FileManager.default
        guard files.isExecutableFile(atPath: root.appendingPathComponent("build/macos-process-exporter").path),
              files.fileExists(atPath: root.appendingPathComponent("graph/macos-core-server.mjs").path)
        else { fail("请将应用保留在 CLI-Graph 项目文件夹中，并先运行 Build-macOS.command。"); return }
        let env = ProcessInfo.processInfo.environment
        let bins = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
        guard let node = bins.map({ $0 + "/node" }).first(where: { files.isExecutableFile(atPath: $0) })
        else { fail("找不到 Node.js，请先安装 Node.js 24 或更新版本。"); return }
        server.currentDirectoryURL = root
        server.executableURL = URL(fileURLWithPath: node)
        server.arguments = ["graph/macos-core-server.mjs", "--menu-bar"]
        var clean = env.filter { ["HOME","LANG","LC_ALL","TMPDIR","CODEX_HOME","TZ","USER","LOGNAME"].contains($0.key) }
        clean["PATH"] = bins.joined(separator: ":") + ":" + (env["HOME"] ?? "") + "/.local/bin"
        server.environment = clean
        server.standardInput = input
        server.standardOutput = output
        server.standardError = FileHandle.nullDevice
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            DispatchQueue.main.async { self?.receive(data) }
        }
        server.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let agent = self, !agent.stopping else { return }
                agent.fail("本地服务已停止。请检查 Node.js 版本和本机端口权限。")
            }
        }
        do { try server.run() } catch { fail("无法启动本地服务，请重新构建。"); return }
        DispatchQueue.main.asyncAfter(deadline: .now()+15) { [weak self] in
            guard let agent = self, !agent.stopping, agent.page == nil else { return }
            agent.fail("等待工作台启动超时，请检查项目文件及 Node.js。")
        }
    }
    private func receive(_ data: Data) {
        guard page == nil, !stopping else { return }
        pending.append(data)
        if pending.count > 512 { fail("启动响应异常。"); return }
        guard let end = pending.firstIndex(of: 10) else { return }
        let line = String(decoding: pending[..<end], as: UTF8.self)
        guard line.range(of: #"^GRAPH_READY http://127\.0\.0\.1:[0-9]{1,5}/#[a-f0-9]{64}$"#,
                         options: .regularExpression) != nil,
              let url = URL(string: String(line.dropFirst(12))),
              let port = url.port, (1...65535).contains(port) else { fail("无效的工作台地址。"); return }
        pending.removeAll()
        page = url
        openItem.title = "打开 CLI Graph"
        openItem.isEnabled = true
        showPage()
    }
    private func installMenus() {
        let bar = NSMenu()
        func submenu(_ name: String) -> NSMenu {
            let menu = NSMenu(title: name)
            bar.addItem(withTitle: name, action: nil, keyEquivalent: "").submenu = menu
            return menu
        }
        let main = submenu("CLI Graph")
        main.addItem(withTitle: "隐藏 CLI Graph", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        main.addItem(withTitle: "退出并停止监控", action: #selector(quit), keyEquivalent: "q").target = self
        let edit = submenu("编辑")
        for (title, action, key) in [("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        let windows = submenu("窗口")
        windows.addItem(withTitle: "打开工作台", action: #selector(showPage), keyEquivalent: "o").target = self
        windows.addItem(withTitle: "在浏览器打开", action: #selector(openBrowser), keyEquivalent: "b").target = self
        windows.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.mainMenu = bar
    }

    @objc func showPage() {
        guard let url = page else { return }
        if window == nil {
            let rect = NSRect(x: 0, y: 0, width: 1220, height: 820)
            let shell = NSWindow(contentRect: rect, styleMask: [.titled,.closable,.miniaturizable,.resizable],
                                 backing: .buffered, defer: false)
            shell.title = "CLI Graph"
            shell.minSize = NSSize(width: 760, height: 520)
            shell.isReleasedWhenClosed = false
            if let screen = shell.screen {
                shell.setFrame(shell.frame.intersection(screen.visibleFrame.offsetBy(dx: -screen.visibleFrame.minX, dy: -screen.visibleFrame.minY)), display: false)
            }
            shell.center()
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            let view = WKWebView(frame: .zero, configuration: configuration)
            view.navigationDelegate = self
            view.uiDelegate = self
            shell.contentView = view
            window = shell
            view.load(URLRequest(url: url))
        }
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
    }

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let port = page?.port else { decisionHandler(.cancel); return }
        let root = "http://127.0.0.1:\(port)/"
        if action.shouldPerformDownload && url.absoluteString.hasPrefix("blob:" + root) {
            decisionHandler(.download)
        } else if action.targetFrame?.isMainFrame == true && (url == page || url.absoluteString == root || url.absoluteString == root + "#demo") {
            decisionHandler(.allow)
        } else {
            if action.navigationType == .linkActivated && links.contains(url.absoluteString) {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        }
    }

    func webView(_ view: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        let allowed: Set<String> = ["CLI-Graph-anonymous-history.json", "CLI-Graph-diagnostics.json", "CLI-Graph-problem-report.json"]
        guard allowed.contains(suggestedFilename) else { completionHandler(nil); return }
        panel.nameFieldStringValue = suggestedFilename
        panel.allowedContentTypes = [.json]
        panel.begin { result in completionHandler(result == .OK ? panel.url : nil) }
    }

    func webView(_ view: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let shell = view.window, frame.isMainFrame else { completionHandler(false); return }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "确认")
        alert.beginSheetModal(for: shell) { completionHandler($0 == .alertSecondButtonReturn) }
    }

    func webViewWebContentProcessDidTerminate(_ view: WKWebView) {
        if let url = page { view.load(URLRequest(url: url)) }
    }

    @objc func openBrowser() {
        if let url = page { NSWorkspace.shared.open(url) }
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showPage()
        return true
    }
    private func fail(_ reason: String) {
        if stopping { return }
        stopping = true
        let alert = NSAlert()
        alert.messageText = "CLI Graph"
        alert.informativeText = reason
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
        quit()
    }
    @objc func quit() { stopping = true; NSApp.terminate(nil) }
    func applicationWillTerminate(_ notification: Notification) {
        stopping = true
        input.fileHandleForWriting.closeFile()
        if server.isRunning { server.terminate() }
    }
}

let app = NSApplication.shared
let delegate = MenuAgent()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
