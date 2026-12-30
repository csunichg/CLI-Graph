import AppKit
import Foundation
import WebKit
import UniformTypeIdentifiers

final class MenuAgent: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var loading: NSWindow?
    private var window: NSWindow?
    private let links: Set<String> = [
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
    private let statusItem = NSMenuItem(title: "正在连接", action: nil, keyEquivalent: "")
    private let resourceItem = NSMenuItem(title: "资源压力", action: #selector(openResources), keyEquivalent: "")
    private let conflictItem = NSMenuItem(title: "开发冲突", action: #selector(openConflicts), keyEquivalent: "")
    private let retryItem = NSMenuItem(title: "效率与重试", action: #selector(openInsights), keyEquivalent: "")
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
        statusItem.isEnabled = false
        menu.addItem(statusItem)
        menu.addItem(openItem)
        retryItem.target = self
        resourceItem.target = self
        menu.addItem(resourceItem)
        conflictItem.target = self
        menu.addItem(conflictItem)
        menu.addItem(retryItem)
        menu.addItem(withTitle: "隐藏窗口", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h").target = NSApp
        menu.addItem(withTitle: "在浏览器打开", action: #selector(openBrowser), keyEquivalent: "b").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出并停止监控", action: #selector(quit), keyEquivalent: "q").target = self
        item.menu = menu

        let root = Bundle.main.bundleURL.deletingLastPathComponent()
        let files = FileManager.default
        guard files.isExecutableFile(atPath: root.appendingPathComponent("build/macos-process-exporter").path),
              files.fileExists(atPath: root.appendingPathComponent("graph/macos-core-server.mjs").path)
        else { fail("请将应用保留在 CLI-Graph 项目文件夹中，并先运行 Build-macOS.command。"); return }
        let env = ProcessInfo.processInfo.environment
        let bins = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
        guard let node = bins.map({ $0 + "/node" }).first(where: { files.isExecutableFile(atPath: $0) })
        else { fail("找不到 Node.js，请先安装 Node.js 22 或更新版本。"); return }
        server.currentDirectoryURL = root
        server.executableURL = URL(fileURLWithPath: node)
        server.arguments = ["graph/macos-core-server.mjs", "--menu-bar"]
        var clean = env.filter { ["HOME","LANG","LC_ALL","TMPDIR","CODEX_HOME","TZ","USER","LOGNAME"].contains($0.key) }
        clean["PATH"] = bins.joined(separator: ":") + ":" + (env["HOME"] ?? "") + "/.local/bin"
        server.environment = clean
        server.standardInput = input
        server.standardOutput = output
        server.standardError = FileHandle.nullDevice
        server.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let agent = self, !agent.stopping else { return }
                agent.fail("本地服务已停止。请检查 Node.js 版本和本机端口权限。")
            }
        }
        // Present a foreground window while macOS initializes the child process.
        let startup = NSWindow(contentRect: NSRect(x:0,y:0,width:360,height:100),
                               styleMask: [.titled], backing:.buffered, defer:false)
        startup.title = "CLI Graph"
        startup.isReleasedWhenClosed = false
        let message = NSTextField(labelWithString:"正在连接本机工作台…")
        message.sizeToFit()
        message.setFrameOrigin(NSPoint(x: (360-message.frame.width)/2, y:42))
        startup.contentView?.addSubview(message)
        startup.center()
        startup.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        loading = startup
        do { try server.run() } catch { fail("无法启动本地服务，请重新构建。"); return }
        // A single reader preserves order when readiness and status arrive together.
        let reader = output.fileHandleForReading
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            while true {
                let data = reader.availableData
                if data.isEmpty { break }
                DispatchQueue.main.async { [weak self] in self?.receive(data) }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now()+15) { [weak self] in
            guard let agent = self, !agent.stopping, agent.page == nil else { return }
            agent.fail("本机服务启动超时。请将解压后的完整文件夹放在个人目录下的 Developer 文件夹中再启动，并检查 Node.js 22+。")
        }
    }
    private func receive(_ data: Data) {
        guard !stopping else { return }
        pending.append(data)
        while let end = pending.firstIndex(of: 10) {
            let line = String(decoding: pending[..<end], as: UTF8.self)
            pending.removeSubrange(...end)
            if page == nil { acceptPage(line) } else { updateStatus(line) }
        }
        if pending.count > 512 { fail("启动响应异常。") }
    }

    private func updateStatus(_ line: String) {
        let fields = line.split(separator: " ")
        if fields.count == 2, fields[0] == "GRAPH_RESOURCE" {
            let levels = ["unknown":"暂无采样", "partial":"部分可见", "normal":"平稳", "high":"偏高", "critical":"严重"]
            if let level = levels[String(fields[1])] { resourceItem.title = "资源压力 · " + level }
            return
        }
        let names = ["basic":"基础监控", "paused":"已暂停", "waiting":"等待采样", "detailed":"详细监控"]
        guard fields.count == 6, fields[0] == "GRAPH_STATUS",
              let kind = fields[1].split(separator: "-").first, let mode = names[String(kind)],
              let count = Int(fields[2]), count >= 0,
              let alerts = Int(fields[3]), (0...24).contains(alerts),
              let writers = Int(fields[4]), (0...24).contains(writers),
              let conflicts = Int(fields[5]), (0...3072).contains(conflicts) else { return }
        let paused = fields[1] == "paused"
        let offline = fields[1].hasSuffix("-offline")
        let detail = fields[1].hasPrefix("detailed")
        let total = alerts + conflicts
        let process = offline ? "等待进程数据" : "\(count) 个进程" + (fields[1].hasSuffix("-partial") ? "（部分可见）" : "")
        statusItem.title = paused ? mode : "\(mode) · \(process)"
        conflictItem.title = detail ? "开发冲突 · \(writers) 个写入会话 · \(conflicts) 个重叠文件" : "开发冲突"
        retryItem.title = detail ? "效率与重试 · \(alerts) 个会话疑似循环" : "效率与重试"
        item.button?.toolTip = [statusItem.title, conflictItem.title, retryItem.title].joined(separator: "\n")
        let suffix = total > 0 ? " ⚠ \(total)" : ""
        item.button?.title = paused ? " Ⅱ" : (offline ? " …" : " \(count)") + suffix
        NSApp.dockTile.badgeLabel = total > 0 ? String(total) : nil
    }

    private func acceptPage(_ line: String) {
        guard line.range(of: #"^GRAPH_READY http://127\.0\.0\.1:[0-9]{1,5}/#[a-f0-9]{64}$"#,
                         options: .regularExpression) != nil,
              let url = URL(string: String(line.dropFirst(12))),
              let port = url.port, (1...65535).contains(port) else { fail("无效的工作台地址。"); return }
        loading?.close()
        loading = nil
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
        let pages = submenu("前往")
        for (i, title) in ["图谱", "任务", "用量", "扩展", "日志"].enumerated() {
            let entry = pages.addItem(withTitle: title, action: #selector(goToPage(_:)), keyEquivalent: String(i+1))
            entry.tag = i
            entry.target = self
        }
        pages.addItem(withTitle: "效率与重试", action: #selector(openInsights), keyEquivalent: "6").target = self
        pages.addItem(withTitle: "开发冲突", action: #selector(openConflicts), keyEquivalent: "7").target = self
        pages.addItem(withTitle: "资源压力", action: #selector(openResources), keyEquivalent: "8").target = self
        NSApp.mainMenu = bar
    }

    @objc func openResources() { navigate(7) }
    @objc func openConflicts() { navigate(6) }
    @objc func openInsights() { navigate(5) }
    @objc func goToPage(_ sender: NSMenuItem) { navigate(sender.tag) }
    private func navigate(_ index: Int) {
        guard (0...7).contains(index) else { return }
        showPage()
        let view = window?.contentView as? WKWebView
        view?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('mac-navigate',{detail:\(index)}))")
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
        } else if action.targetFrame?.isMainFrame == true && (url == page || url.absoluteString == root) {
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
        panel.nameFieldStringValue = suggestedFilename == "CLI-Graph-anonymous-history.json"
            ? suggestedFilename : "CLI-Graph-diagnostics.json"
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
        loading?.close()
        loading = nil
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
