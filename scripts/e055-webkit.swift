// E055: memory of the demo in WebKit (macOS's WKWebView, the engine Safari uses; not Safari itself, and not iOS's tab limit).
// Opens a window with the page, runs one function of scripts/e055-reload.js, and twice a second reads the physical footprint of the
// page's WebContent process and of WebKit's GPU process (which holds WebGL's buffers). The process ids come from private WKWebView
// keys, good enough for a measurement script. The web data store is not persistent: every run starts with an empty cache.
//
//   swift scripts/e055-webkit.swift <page url> <function> '<options json>' <out.json>
//
// The window must stay on screen: a covered or hidden window slows its animation frames down.
import AppKit
import WebKit

let args = CommandLine.arguments
guard args.count == 5 else { print("usage: swift e055-webkit.swift <url> <function> '<options json>' <out.json>"); exit(1) }
let (pageURL, function, options, outPath) = (args[1], args[2], args[3], args[4])

func footprintMB(_ pid: pid_t) -> Double {
  var info = rusage_info_v4()
  let ok = withUnsafeMutablePointer(to: &info) { p in
    p.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) }
  }
  return ok == 0 ? (Double(info.ri_phys_footprint) / 1e6 * 10).rounded() / 10 : -1
}

final class Run: NSObject, NSApplicationDelegate {
  var window: NSWindow!
  var view: WKWebView!
  var samples: [[String: Double]] = []
  let start = Date()
  var started = false

  func applicationDidFinishLaunching(_ n: Notification) {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1024, height: 768), configuration: config)
    window = NSWindow(contentRect: view.frame, styleMask: [.titled, .closable], backing: .buffered, defer: false)
    window.title = "E055 memory measurement"
    window.contentView = view
    window.level = .floating
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    view.load(URLRequest(url: URL(string: pageURL)!))
    Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in self.sample() }
    Timer.scheduledTimer(withTimeInterval: 600, repeats: false) { _ in self.finish(["error": "10 minutes passed"]) }
  }

  func pid(_ key: String) -> pid_t {
    guard view.responds(to: NSSelectorFromString(key)), let n = view.value(forKey: key) as? NSNumber else { return 0 }
    return n.int32Value
  }

  func sample() {
    let web = pid("_webProcessIdentifier"), gpu = pid("_gpuProcessIdentifier")
    var s: [String: Double] = ["t": (Date().timeIntervalSince(start) * 10).rounded() / 10]
    if web > 0 { s["webMB"] = footprintMB(web) }
    if gpu > 0 { s["gpuMB"] = footprintMB(gpu) }
    samples.append(s)
    if started { return }
    view.evaluateJavaScript("!!window.dorayaki && window.dorayaki.deliveries.length > 0") { ready, _ in
      guard (ready as? Bool) == true, !self.started else { return }
      self.started = true
      let js = "const e = await import('/scripts/e055-reload.js'); const r = await e[name](name, JSON.parse(options)); return JSON.stringify({ ...r, gpu: window.dorayaki.layer.gpu });"
      self.view.callAsyncJavaScript(js, arguments: ["name": function, "options": options], in: nil, in: .page) { result in
        switch result {
        case .success(let value): self.finish((try? JSONSerialization.jsonObject(with: Data((value as? String ?? "{}").utf8))) ?? [:])
        case .failure(let error): self.finish(["error": "\(error)"])
        }
      }
    }
  }

  func finish(_ result: Any) {
    let web = samples.compactMap { $0["webMB"] }, gpu = samples.compactMap { $0["gpuMB"] }
    let total = samples.compactMap { s -> Double? in s["webMB"].map { $0 + (s["gpuMB"] ?? 0) } }
    let summary: [String: Any] = ["webPeakMB": web.max() ?? -1, "webLastMB": web.last ?? -1, "gpuPeakMB": gpu.max() ?? -1, "gpuLastMB": gpu.last ?? -1, "totalPeakMB": total.max() ?? -1]
    let out: [String: Any] = ["url": pageURL, "function": function, "memory": summary, "result": result, "samples": samples]
    try! JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: outPath))
    print(String(data: try! JSONSerialization.data(withJSONObject: summary, options: [.sortedKeys]), encoding: .utf8)!)
    exit(0)
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let run = Run()
app.delegate = run
app.run()
