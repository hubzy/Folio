import AppKit
import WebKit
import Darwin

/**
 * Folio 桌面启动器：
 * - 内嵌 Node 运行时拉起本地服务（127.0.0.1 随机端口）
 * - 服务就绪后在本 App 的 WebView 窗口里直接打开工作台，不跳转外部浏览器
 * - 服务随 App 退出而停止；日志在 ~/Library/Logs/Folio/server.log
 */
final class FolioLauncher: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var server: Process?
    private var port: Int32 = 0
    private var window: NSWindow?
    private var webView: WKWebView?
    private var statusLabel: NSTextField?
    private var loadingView: NSView?
    private var homeURL: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        buildMenu()
        buildWindow()
        startServer()
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let server, server.isRunning { server.terminate() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    /** 重新打开窗口时若窗口已关，重建窗口（服务仍在跑则直接加载） */
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { buildWindow() }
        return true
    }

    @objc private func openHome() {
        guard let url = homeURL else { return }
        load(url)
    }

    private func buildMenu() {
        let mainMenu = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(NSMenuItem(title: "重新加载", action: #selector(openHome), keyEquivalent: "r"))
        appMenu.addItem(NSMenuItem(title: "在浏览器中打开", action: #selector(openInBrowser), keyEquivalent: ""))
        appMenu.addItem(.separator())
        appMenu.addItem(NSMenuItem(title: "退出Folio", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)
        NSApp.mainMenu = mainMenu
    }

    @objc private func openInBrowser() {
        guard let url = homeURL else { return }
        NSWorkspace.shared.open(url)
    }

    private func buildWindow() {
        if let window {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 840),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Folio"
        window.minSize = NSSize(width: 720, height: 480)
        window.center()
        window.setFrameAutosaveName("FolioMainWindow")

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.autoresizingMask = [.width, .height]

        // 加载中的占位界面：品牌色 + 状态文字，服务就绪后整个替换成 WebView
        let loading = NSView(frame: window.contentView?.bounds ?? .zero)
        loading.autoresizingMask = [.width, .height]
        let title = NSTextField(labelWithString: "Folio")
        title.font = .systemFont(ofSize: 25, weight: .semibold)
        title.textColor = NSColor(calibratedRed: 0.09, green: 0.24, blue: 0.30, alpha: 1)
        let status = NSTextField(labelWithString: "正在启动本地服务…")
        status.font = .systemFont(ofSize: 12)
        status.textColor = .secondaryLabelColor
        statusLabel = status
        let spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.startAnimation(nil)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        title.translatesAutoresizingMaskIntoConstraints = false
        status.translatesAutoresizingMaskIntoConstraints = false
        loading.addSubview(title)
        loading.addSubview(spinner)
        loading.addSubview(status)
        NSLayoutConstraint.activate([
            title.centerXAnchor.constraint(equalTo: loading.centerXAnchor),
            title.centerYAnchor.constraint(equalTo: loading.centerYAnchor, constant: -28),
            spinner.centerXAnchor.constraint(equalTo: loading.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: loading.centerYAnchor, constant: 14),
            status.centerXAnchor.constraint(equalTo: loading.centerXAnchor),
            status.topAnchor.constraint(equalTo: spinner.bottomAnchor, constant: 14)
        ])

        window.contentView = loading
        loadingView = loading
        self.webView = webView
        self.window = window
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        // 服务已就绪才重新打开窗口的情况：直接加载
        if let url = homeURL { load(url) }
    }

    private func startServer() {
        guard let resources = Bundle.main.resourceURL else {
            setStatus("启动失败：找不到应用资源目录")
            return
        }
        let appDir = resources.appendingPathComponent("app", isDirectory: true)
        let node = resources.appendingPathComponent("node")
        guard FileManager.default.fileExists(atPath: node.path),
              FileManager.default.fileExists(atPath: appDir.appendingPathComponent("server.mjs").path) else {
            setStatus("启动失败：应用包缺少 Node 运行时或服务文件")
            return
        }
        port = availablePort()
        guard port > 0 else {
            setStatus("启动失败：无法分配本地端口")
            return
        }

        let logDir = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Logs/Folio", isDirectory: true)
        try? FileManager.default.createDirectory(at: logDir, withIntermediateDirectories: true)
        let logURL = logDir.appendingPathComponent("server.log")
        if !FileManager.default.fileExists(atPath: logURL.path) {
            FileManager.default.createFile(atPath: logURL.path, contents: nil, attributes: [.posixPermissions: 0o600])
        }
        let log = try? FileHandle(forWritingTo: logURL)
        _ = try? log?.seekToEnd()

        let process = Process()
        process.executableURL = node
        process.arguments = ["server.mjs", "--port", String(port), "--host", "127.0.0.1"]
        process.currentDirectoryURL = appDir
        process.environment = ProcessInfo.processInfo.environment.merging(["HOME": NSHomeDirectory()]) { _, new in new }
        process.standardOutput = log
        process.standardError = log
        process.terminationHandler = { [weak self] child in
            DispatchQueue.main.async {
                if child.terminationStatus != 0 { self?.setStatus("本地服务已停止，日志：~/Library/Logs/Folio/server.log") }
            }
        }
        do {
            try process.run()
            server = process
            DispatchQueue.global(qos: .utility).async { [weak self] in self?.waitForServer() }
        } catch {
            setStatus("启动失败：\(error.localizedDescription)")
        }
    }

    private func waitForServer() {
        let url = URL(string: "http://127.0.0.1:\(port)/api/health")!
        for _ in 0..<60 {
            var body = Data()
            let semaphore = DispatchSemaphore(value: 0)
            let task = URLSession.shared.dataTask(with: url) { data, _, _ in
                body = data ?? Data()
                semaphore.signal()
            }
            task.resume()
            _ = semaphore.wait(timeout: .now() + 1.2)
            if String(data: body, encoding: .utf8)?.contains("folio-workbench") == true {
                DispatchQueue.main.async {
                    self.homeURL = URL(string: "http://127.0.0.1:\(self.port)/")!
                    self.load(self.homeURL!)
                }
                return
            }
            Thread.sleep(forTimeInterval: 0.25)
        }
        DispatchQueue.main.async { self.setStatus("服务未能启动，请查看 ~/Library/Logs/Folio/server.log") }
    }

    /** 把占位界面换成 WebView 并加载首页 */
    private func load(_ url: URL) {
        guard let window else { return }
        if webView?.superview == nil {
            window.contentView = webView
            loadingView?.removeFromSuperview()
            loadingView = nil
        }
        window.title = "Folio"
        webView?.load(URLRequest(url: url))
    }

    private func setStatus(_ value: String) {
        statusLabel?.stringValue = value
    }

    // MARK: WKUIDelegate — window.open 仍在应用内处理（预览等场景尽量不开新窗口）
    func webView(_ webView: WKWebView,
                 createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        // 目标页在当前 WebView 内打开，保持单窗口体验
        if let url = navigationAction.request.url {
            webView.load(URLRequest(url: url))
        }
        return nil
    }

    private func availablePort() -> Int32 {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return 0 }
        defer { close(fd) }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = 0
        address.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
        let bound = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bound == 0 else { return 0 }
        var actual = sockaddr_in()
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let read = withUnsafeMutablePointer(to: &actual) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(fd, $0, &length)
            }
        }
        guard read == 0 else { return 0 }
        return Int32(UInt16(bigEndian: actual.sin_port))
    }
}

let application = NSApplication.shared
let delegate = FolioLauncher()
application.delegate = delegate
application.run()