import XCTest

/// 云端 iPad 模拟器截图（只在 GitHub Actions 里跑）。
/// 用 UI 测试来跑是因为只有它能真的把模拟器转成横屏（XCUIDevice.orientation）；
/// iPadOS 26 的"窗口化 App"模式下 App 自己请求转屏只会把窗口变小。
/// 每张：带启动参数打开 App → 等 App 写出 <名字>.ready（App 能直接写 Mac 上的文件）→ 截全屏 → 写到 Mac 上的 ~/b2shots/。
/// 不碰 App 的界面元素：页面一直在动，UI 测试读元素会一直等它空闲。
/// 假服务（ci/stub_server.py）的 /_offline、/_online 用来模拟"电脑关了 / 又开了"。
final class ShotsUITests: XCTestCase {

    private let server = "http://127.0.0.1:8409/"
    private lazy var outDir: URL = {
        let host = ProcessInfo.processInfo.environment["SIMULATOR_HOST_HOME"] ?? NSTemporaryDirectory()
        let url = URL(fileURLWithPath: host).appendingPathComponent("b2shots", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    override func setUp() {
        continueAfterFailure = true
    }

    private func http(_ path: String) -> String {
        let sem = DispatchSemaphore(value: 0)
        var out = ""
        var r = URLRequest(url: URL(string: server + path)!)
        r.timeoutInterval = 5
        URLSession.shared.dataTask(with: r) { d, _, e in
            out = d.flatMap { String(data: $0, encoding: .utf8) } ?? "ERR \(String(describing: e))"
            sem.signal()
        }.resume()
        _ = sem.wait(timeout: .now() + 8)
        return out
    }

    private func write(_ name: String, _ text: String) {
        try? text.write(to: outDir.appendingPathComponent(name), atomically: true, encoding: .utf8)
    }

    /// 打开 App 摆好一个画面并截图。返回 App 报告的值（自检结果）。
    @discardableResult
    private func shot(_ name: String, scene: String, orient: UIDeviceOrientation, theme: String,
                      extra: [String] = [], screenshot: Bool = true, wait: TimeInterval = 45) -> String {
        XCUIDevice.shared.orientation = orient
        let app = XCUIApplication()
        let readyURL = outDir.appendingPathComponent(name + ".ready")
        let valueURL = outDir.appendingPathComponent(name + ".value.json")
        try? FileManager.default.removeItem(at: readyURL)
        app.launchEnvironment = ["B2_OUT": outDir.path, "B2_NAME": name]
        app.launchArguments = ["-b2shot", scene, "-b2theme", theme, "-b2q", "2009-01", "-b2at", "3"]
            + (extra.contains("-b2server") ? [] : ["-b2server", server]) + extra
        app.launch()
        XCUIDevice.shared.orientation = orient
        var ready = false
        let deadline = Date().addingTimeInterval(wait)
        while Date() < deadline {
            if FileManager.default.fileExists(atPath: readyURL.path) { ready = true; break }
            Thread.sleep(forTimeInterval: 0.3)
        }
        Thread.sleep(forTimeInterval: 0.5)
        if screenshot {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            try? png.write(to: outDir.appendingPathComponent(name + ".png"))
        }
        let value = (try? String(contentsOf: valueURL, encoding: .utf8)) ?? ""
        let log = (try? String(contentsOf: outDir.appendingPathComponent(name + ".log"), encoding: .utf8)) ?? ""
        write(name + ".txt", "ready=\(ready)\nvalue=\(value)\nlog:\n\(log)\n")
        print("SHOT \(name) ready=\(ready) value=\(value)")
        if !log.isEmpty { print("SHOT \(name) log:\n\(log)") }
        app.terminate()
        return value
    }

    private let orients: [(String, UIDeviceOrientation)] = [("landscape", .landscapeLeft), ("portrait", .portrait)]
    private let themes = ["night", "day"]

    /// 动效录像用（CI 在跑这个测试的时候用 simctl 录屏）：启动淡入 + 设置面板开关两次；再断开电脑：离线标记出现、收起、展开、收起。
    func testMotion() {
        _ = http("_online")
        for t in themes {
            shot("motion-settings-\(t)", scene: "motion", orient: .landscapeLeft, theme: t, screenshot: false, wait: 80)   // 模拟器刚开机时第一次启动偶尔很慢
        }
        _ = http("_offline")
        for t in themes {
            shot("motion-offline-\(t)", scene: "motion-offline", orient: .landscapeLeft, theme: t, screenshot: false, wait: 40)
        }
        _ = http("_online")
        XCUIDevice.shared.orientation = .portrait
    }

    // MARK: - 真实触摸测草稿纸（1.8：PencilKit 画布 + 网页工具条）

    /// 全走真实触摸、每个点击只点一次。模拟器造不出 Apple Pencil：要写字时用命令让画布"手指也写"（finger on），
    /// 其余时候手指按真机规则（工具条手指书写关 = 只认笔，手指只挪纸缩放）。横竖屏各从干净状态跑一整套。
    /// 每一步失败都 XCTFail；结果写 inktest.json，ci/check_selftest.py 按步骤名单核对。
    /// 坐标以网页视图为基准按比例换算（XCUITest 报的元素框和 App 自己的坐标差约 1.107 倍，按比例换算就对得上）。
    /// 每个方向：被系统取消的触摸、网页的 pointercancel / touchcancel 各几次、原始记录（写进 inktest.json 的 cancels）
    private var cancelStats: [String: Any] = [:]
    /// 每个方向：App 主线程 ≥250ms 卡顿的次数、最长（毫秒），写进 inktest.json 的 mainThread
    private var mainStats: [String: Any] = [:]
    /// 窗口模式那一遍（CI 把模拟器切回"窗口化 App"后再跑一遍 testInk，环境变量 B2_INK_WINDOWED=1）：
    /// 结果写 inktest-windowed.json，各文件名带 -windowed / inktestw-，"全屏"那一步换成"确实在窗口里"
    private let windowedPass = ProcessInfo.processInfo.environment["B2_INK_WINDOWED"] == "1"
    /// 第一次换橡皮慢的诊断：变体名（App 用 -b2var 读），空 = 不是诊断
    private let diagVar = ProcessInfo.processInfo.environment["B2_DIAG_VAR"] ?? ""

    /// 诊断：只跑到第一次点橡皮（写 5 笔后），量 抬手→画布换上橡皮；结果追加到 eraserdiag.jsonl
    func testEraserDiag() {
        guard !diagVar.isEmpty else { return }
        _ = http("_online")
        _ = inkRun("portrait", .portrait)
    }

    func testInk() {
        _ = http("_online")
        var steps: [[String: Any]] = []
        for (o, ori) in [("portrait", UIDeviceOrientation.portrait), ("landscape", .landscapeLeft)] {
            steps += inkRun(o, ori)
        }
        // "环境限制"的那一步（竖屏全屏在模拟器里造不出来）不计入通过与否，单独留记录
        let pass = !steps.isEmpty && steps.allSatisfy { ($0["ok"] as? Bool) == true || ($0["env"] as? Bool) == true }
        let obj: [String: Any] = ["pass": pass, "steps": steps, "cancels": cancelStats, "mainThread": mainStats]
        if let d = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys]) {
            try? d.write(to: outDir.appendingPathComponent(windowedPass ? "inktest-windowed.json" : "inktest.json"))
        }
        XCUIDevice.shared.orientation = .portrait
    }

    // swiftlint:disable:next function_body_length
    private func inkRun(_ o: String, _ ori: UIDeviceOrientation) -> [[String: Any]] {
        let name = (windowedPass ? "inktestw-" : "inktest-") + o
        let fo = windowedPass ? "\(o)-windowed" : o   // 截图、差异图文件名里用
        let app = XCUIApplication()
        let readyURL = outDir.appendingPathComponent(name + ".ready")
        let stateURL = outDir.appendingPathComponent(name + ".state.json")
        let cmdURL = outDir.appendingPathComponent(name + ".cmd")
        var steps: [[String: Any]] = []
        func step(_ n: String, _ ok: Bool, _ note: String) {
            steps.append(["name": "\(o): \(n)", "ok": ok, "note": note])
            print("INK \(o): \(n) ok=\(ok) \(note)")
            if !ok { XCTFail("\(o): \(n) — \(note)") }
        }
        /// 环境限制：记下来、打印出来，但不让测试失败（只用于"竖屏全屏"这一步，条件见调用处）
        func envStep(_ n: String, _ ok: Bool, _ note: String) {
            steps.append(["name": "\(o): \(n)", "ok": ok, "note": note, "env": true])
            print("INK \(o): \(n) ok=\(ok) (environment limit, not counted) \(note)")
        }
        let cancelURL = outDir.appendingPathComponent(name + ".cancel.log")
        try? FileManager.default.removeItem(at: cancelURL)
        func cancelLines() -> [String] {
            ((try? String(contentsOf: cancelURL, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init).filter { !$0.isEmpty }
        }
        /// 测试自己拖窗口缩放把手时系统收走的那一下触摸（窗口模式那一遍的准备动作）：单独记，不算进"不许有被取消的触摸"
        var setupCancels: [String] = []
        // 不带 -b2at：页面不进"安静模式"，顶上一排按钮（含网页的草稿纸按钮）、题号、选项都和正式页一样
        func launch() {
            XCUIDevice.shared.orientation = ori
            for u in [readyURL, stateURL, cmdURL] { try? FileManager.default.removeItem(at: u) }
            app.launchEnvironment = ["B2_OUT": outDir.path, "B2_NAME": name]
            app.launchArguments = ["-b2shot", "inktest", "-b2theme", "night", "-b2q", "2009-01", "-b2server", server] + (diagVar.isEmpty ? [] : ["-b2var", diagVar])
            app.launch()
            XCUIDevice.shared.orientation = ori
            let deadline = Date().addingTimeInterval(45)
            while Date() < deadline && !FileManager.default.fileExists(atPath: readyURL.path) { Thread.sleep(forTimeInterval: 0.3) }
            Thread.sleep(forTimeInterval: 1.5)
        }
        func state() -> [String: Any] {
            guard let d = try? Data(contentsOf: stateURL), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return [:] }
            return o
        }
        func native() -> [String: Any] { state()["native"] as? [String: Any] ?? [:] }
        /// 状态文件写出到现在过了多久（毫秒）
        func stateAge() -> Int { Int(Date().timeIntervalSince1970 * 1000) - (state()["ts"] as? Int ?? 0) }
        func web() -> [String: Any] { state()["web"] as? [String: Any] ?? [:] }
        func count() -> Int { native()["count"] as? Int ?? -1 }
        func prints() -> [String] { native()["prints"] as? [String] ?? [] }
        func nview() -> [Double] { native()["view"] as? [Double] ?? [] }
        func tool() -> String { native()["tool"] as? String ?? "?" }
        func v2() -> Int { web()["v2"] as? Int ?? -1 }
        func wbtn(_ k: String) -> [Double]? { (web()["btn"] as? [String: Any])?[k] as? [Double] }
        let markURL = outDir.appendingPathComponent(name + ".testmarks.log")
        /// 一个 XCUITest 动作的起止时刻（墙上毫秒）写进 <名字>.testmarks.log
        func mark(_ what: String, _ f: () -> Void) {
            let t0 = Int64(Date().timeIntervalSince1970 * 1000)
            f()
            let line = "\(t0) \(Int64(Date().timeIntervalSince1970 * 1000)) \(what)\n"
            if let h = try? FileHandle(forWritingTo: markURL) { h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.close() }
            else { try? line.write(to: markURL, atomically: true, encoding: .utf8) }
        }
        func isOpen() -> Bool {
            (web()["open"] as? Bool) == true && (native()["open"] as? Bool) == true
        }
        func settle(_ t: TimeInterval = 0.5) { Thread.sleep(forTimeInterval: t) }
        func cmd(_ c: String) { try? c.write(to: cmdURL, atomically: true, encoding: .utf8); Thread.sleep(forTimeInterval: 1.0) }
        func wh() -> (Double, Double) { ((web()["W"] as? Double) ?? 820, (web()["H"] as? Double) ?? 1180) }
        /// 恢复到"草稿纸开着、工具条在右边"：前一步失败了也不连累后面（失败那一步照样记失败）
        func restore() {
            if (web()["side"] as? String) != "r" { cmd("toolright"); settle(1.0) }
            if !isOpen() { cmd("open"); settle(1.5); print("INK \(o): (restored: draft reopened)") }
        }
        let webEl = app.webViews.firstMatch
        // 点的坐标按 App 根元素（窗口）算：网页视图铺满窗口，位置一样；不用网页视图元素，省掉每一下之前查整棵网页无障碍树
        let base: XCUIElement = app.windows.firstMatch
        func at(_ x: Double, _ y: Double) -> XCUICoordinate {
            let (W, H) = wh()
            return base.coordinate(withNormalizedOffset: CGVector(dx: x / W, dy: y / H))
        }
        func drag(_ a: (Double, Double), _ b: (Double, Double), velocity: CGFloat = 250, press: TimeInterval = 0.3, hold: TimeInterval = 0.3) {
            mark("drag") { at(a.0, a.1).press(forDuration: press, thenDragTo: at(b.0, b.1), withVelocity: XCUIGestureVelocity(velocity), thenHoldForDuration: hold) }
        }
        func center(_ r: [Double]?) -> (Double, Double)? { guard let r = r, r.count == 4, r[2] > 0 else { return nil }; return (r[0] + r[2] / 2, r[1] + r[3] / 2) }
        func tapRect(_ r: [Double]?) -> Bool { guard let c = center(r) else { return false }; mark("tap") { at(c.0, c.1).tap() }; return true }
        func lastTap() -> [String: Any] { native()["lastTap"] as? [String: Any] ?? [:] }
        /// 点工具条上一个按钮（只点一次），0.5 秒后看结果；断言这一下 抬手→执行 ≤300 毫秒、纸上没多笔画
        /// applies：这一下要给画布换工具——抬手到画布真的换上（App 自己记的时刻）≤300ms。
        /// rects：这一下会让出区个数变（弹层开合、确认气泡）——抬手到 App 收到新的让出区 ≤300ms。
        /// a：网页报的动作名（色块是 c-颜色），默认就是 k。
        func tool1(_ k: String, _ label: String, keepsCount: Bool = true, applies: Bool = false, rects: Bool = false, a: String? = nil, expect: () -> Bool) {
            let c0 = count(), before = lastTap()["act"] as? Int ?? 0
            let ok = tapRect(wbtn(k))
            settle()
            let t = lastTap(), act = t["act"] as? Int ?? 0, lta = t["liftToAct"] as? Int ?? -1, lift = t["lift"] as? Int ?? 0
            let fresh = act != before && (t["a"] as? String) == (a ?? k)
            var extra = "", good = true
            if applies {
                let ta = native()["toolApply"] as? [String: Any] ?? [:], w = ta["wall"] as? Int ?? 0
                let d = w - lift
                good = good && w >= lift && d <= 300
                extra += " lift→applied=\(d)ms (assign \(ta["assignMs"] ?? "?")ms)"
            }
            if rects {
                let lr = native()["lastRects"] as? [String: Any] ?? [:], rv = lr["recv"] as? Int ?? 0, sn = lr["sent"] as? Int ?? 0
                good = good && rv >= lift && rv - lift <= 300
                extra += " lift→rects at App=\(rv - lift)ms (page sent +\(sn - lift)ms)"
            }
            step(label, ok && fresh && good && lta >= 0 && lta <= 300 && expect() && (!keepsCount || count() == c0),
                 "tapped=\(ok) fresh=\(fresh) lift→act=\(lta)ms" + extra + " count \(c0)->\(count())" + (fresh ? "" : " (state file age \(stateAge())ms, lastTap a=\(t["a"] ?? "nil") act=\(act))"))
        }
        let tgEl = app.buttons.matching(identifier: "b2draftToggle").firstMatch
        func tapToggle() -> Bool {
            var ok = false
            mark("toggle") { if tgEl.waitForExistence(timeout: 3) && tgEl.isHittable { tgEl.tap(); ok = true } }
            if ok { return true }
            return tapRect(native()["toggle"] as? [Double])
        }
        func waitCount(_ want: Int, _ t: TimeInterval = 2) -> Int {
            let end = Date().addingTimeInterval(t); var c = count()
            while Date() < end { c = count(); if c == want { return c }; Thread.sleep(forTimeInterval: 0.1) }
            return c
        }
        /// 清空两下：第一下进确认态（确认气泡 ≤300ms 报到 App），第二下清空。不重试：两下隔超了 4 秒，第二下只会重新进确认态，这一步就红
        func clearTwice(_ l1: String, _ l2: String, expect: () -> Bool) {
            tool1("clear", l1, rects: true) { (web()["clearSure"] as? Bool) == true }
            let a1 = lastTap()["act"] as? Int ?? 0
            tool1("clear", l2, keepsCount: false) {
                let a2 = lastTap()["act"] as? Int ?? 0
                if a2 - a1 >= 4000 { print("INK \(o): \(l2): two clear taps \(a2 - a1)ms apart") }
                return a2 - a1 < 4000 && expect()
            }
        }
        func zone() -> (x0: Double, x1: Double, ys: [Double]) {
            let (W, H) = wh()
            return (W * 0.12, W * 0.48, (0..<5).map { H * 0.25 + Double($0) * H * 0.08 })
        }
        func strokeErr(_ a: (Double, Double), _ b: (Double, Double)) -> (Double, Double) {
            guard let ss = native()["strokes"] as? [[Double]], let s = ss.last, s.count == 4 else { return (9999, 9999) }
            return (hypot(s[0] - a.0, s[1] - a.1), hypot(s[2] - b.0, s[3] - b.1))
        }
        /// 写一笔：笔画起点、终点离要求的拖动起止点都 < 6 点（依据见汇报）
        func write(_ label: String, _ a: (Double, Double), _ b: (Double, Double)) {
            let before = count()
            drag(a, b)
            let after = waitCount(before + 1)
            let (es, ee) = strokeErr(a, b)
            step(label, after == before + 1 && es < 6 && ee < 6, "count \(before)->\(after) start err \(String(format: "%.1f", es)) end err \(String(format: "%.1f", ee))")
        }
        func viewsMatch() -> (Bool, String) {
            let n = nview(), w = web()["V"] as? [Double] ?? []
            guard n.count == 3, w.count == 3 else { return (false, "n=\(n) w=\(w)") }
            let ok = abs(n[0] - w[0]) < 1.5 && abs(n[1] - w[1]) < 1.5 && abs(n[2] - w[2]) < 0.002
            return (ok, "native \(n.map { Int($0 * 100) }) web \(w.map { Int($0 * 100) })")
        }
        /// 换题：收起草稿纸 → 真点题号 → 真点抽屉里的那道题 → 再打开草稿纸
        func switchTo(_ cell: String, _ id: String) -> String {
            var log: [String] = []
            if isOpen() { log.append("close=\(tapToggle())"); settle(1.2) }
            if (web()["drawer"] as? Bool) != true { log.append("tag=\(tapRect(web()["tag"] as? [Double]))"); settle(1.5) } else { log.append("drawer already open") }
            let cr = (web()["cells"] as? [String: Any])?[cell] as? [Double]
            log.append("cell=\(tapRect(cr))"); settle(2.0)
            if (web()["drawer"] as? Bool) == true { log.append("drawer still open cellRect=\(cr ?? []) clicks=\(web()["lastClicks"] ?? "nil")"); cmd("closeall") }
            log.append("open=\(tapToggle())"); settle(1.5)
            log.append("id=\(web()["id"] ?? "nil")")
            return log.joined(separator: " ") + ((web()["id"] as? String) == id ? "" : " WRONG")
        }

        // ---- 从干净状态开始：两道题的新笔迹、旧稿、颜色、工具条位置、取景窗都回默认 ----
        _ = http("_online"); _ = http("_resetdrafts")
        launch()
        cmd("resetall")
        app.terminate()
        launch()
        _ = webEl.waitForExistence(timeout: 10)

        // ---- 全屏、按钮位置 ----
        var (W0, H0) = wh()
        let scr = native()["uiscreen"] as? [Double] ?? []
        let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        func isWindowed() -> (Bool, String) {
            let w = app.windows.firstMatch.frame, s = sb.frame
            let full = abs(max(w.width, w.height) - max(s.width, s.height)) <= 1 && abs(min(w.width, w.height) - min(s.width, s.height)) <= 1 && w.minX <= 1 && w.minY <= 1
            return (!full, "window=\(w) screen=\(s)")
        }
        var (windowed, wnote) = isWindowed()
        var tried: [String] = []
        if windowed && !windowedPass {   // 试一：转一下屏再转回来
            XCUIDevice.shared.orientation = o == "portrait" ? .landscapeLeft : .portrait; Thread.sleep(forTimeInterval: 1.5)
            XCUIDevice.shared.orientation = ori; Thread.sleep(forTimeInterval: 1.5)
            (windowed, wnote) = isWindowed(); tried.append("rotate→\(windowed ? "still windowed" : "full")")
        }
        if windowed && !windowedPass {   // 试二：系统窗口按钮（左上三个点）里的"全屏 / 填满"
            sb.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 91, dy: 75)).tap(); Thread.sleep(forTimeInterval: 1.0)
            let menu = sb.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'full' OR label CONTAINS[c] 'fill' OR label CONTAINS '全屏' OR label CONTAINS '填满'")).firstMatch
            if menu.waitForExistence(timeout: 2) { tried.append("menu '\(menu.label)'"); menu.tap(); Thread.sleep(forTimeInterval: 1.5) } else { tried.append("no full-screen item") }
            (windowed, wnote) = isWindowed(); tried.append(windowed ? "still windowed" : "full")
        }
        let fsNote = wnote + " tried=\(tried) app-reported screen=\(scr) web=\(W0)x\(H0)"
        for _ in 0..<2 where windowedPass && !windowed {
            // 窗口模式那一遍但 App 是全屏：拖窗口右下角的缩放把手往里收，让它变成窗口（窗口化 App 模式下全屏的 App 也画着这个把手）
            let wc = app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 1))
            let before = cancelLines().count
            wc.withOffset(CGVector(dx: -6, dy: -6)).press(forDuration: 0.6, thenDragTo: wc.withOffset(CGVector(dx: -110, dy: -130)))
            Thread.sleep(forTimeInterval: 2.0)
            setupCancels = Array(cancelLines().dropFirst(before))
            (windowed, wnote) = isWindowed(); tried.append("drag resize corner→\(windowed ? "windowed" : "still full")")
            (W0, H0) = wh()   // 窗口变了，网页的宽高跟着变
        }
        if windowedPass {
            let fsNote = wnote + " tried=\(tried) app-reported screen=\(scr) web=\(W0)x\(H0)"
            // 窗口模式那一遍：竖屏必须真的在窗口里（不然这一遍白跑）；横屏系统可能照样给全屏，记下来不算错
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: outDir.appendingPathComponent("window-\(fo).png"))
            if o == "portrait" { step("app runs in a window (windowed pass)", windowed, fsNote + " (screenshot window-\(fo).png)") }
            else { envStep("app runs in a window (windowed pass)", windowed, fsNote + " (screenshot window-\(fo).png)") }
        } else if windowed && o == "portrait" {
            // 竖屏全屏在这台模拟器上造不出来：存一张窗口状态的截图，记成"环境限制"；后面整套触摸测试照样在窗口里跑（坐标按窗口框换算），必须全过
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: outDir.appendingPathComponent("fullscreen-\(o)-windowed.png"))
            envStep("app runs full screen", false, fsNote + " (screenshot fullscreen-\(o)-windowed.png)")
        } else {
            step("app runs full screen", !windowed, fsNote)
        }
        let tg0 = native()["toggle"] as? [Double] ?? [], wb = web()["draftBtn"] as? [Double] ?? []
        var cd = 9999.0
        if let a = center(tg0), let b = center(wb) { cd = hypot(a.0 - b.0, a.1 - b.1) }
        step("closed, native button over web button", (web()["open"] as? Bool) == false && (native()["toggleHidden"] as? Bool) == false && cd < 1.5,
             "toggle=\(tg0) webBtn=\(wb) center diff \(String(format: "%.2f", cd))")
        let inkLogURL = outDir.appendingPathComponent(name + ".ink.log")
        func inkLogLines() -> [String] { ((try? String(contentsOf: inkLogURL, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init) }
        let il0 = inkLogLines().count   // 点开之前日志有几行：之后只看这次点开发出的 GET /draft
        let t1 = tapToggle(); settle(1.2)
        step("open by tapping draft button (one tap)", t1 && isOpen() && (web()["dtoolShown"] as? Bool) == true, "open=\(isOpen())")
        // 读 v2 之前等旧稿回来（上限 10 秒）：同一份状态里网页开着、loading=false（占位稿已换成电脑回的那份，见 draft.js load()）。
        // 等到、等不到都照旧断言；只是等结果出来，不重试任何动作
        let ow0 = Date(), owEnd = ow0.addingTimeInterval(10)
        var oldBack = false
        while true {
            let w = web()
            oldBack = (w["open"] as? Bool) == true && (w["loading"] as? Bool) == false
            if oldBack || Date() >= owEnd { break }
            Thread.sleep(forTimeInterval: 0.2)
        }
        let owMs = Int(Date().timeIntervalSince(ow0) * 1000)
        let fetchLine = inkLogLines().dropFirst(il0).last(where: { $0.contains("fetch GET /draft?id=") && $0.contains(" took ") }) ?? ""
        var tookNote = "no GET /draft reply line in app log"
        if let r = fetchLine.range(of: " took ") {
            tookNote = "request took " + String(fetchLine[r.upperBound...].prefix(while: { $0.isNumber })) + "ms"
        }
        step("v2 old draft present", v2() == 2, "v2=\(v2())" + " (waited \(owMs)ms for old draft, back=\(oldBack); \(tookNote))")

        // ---- 写 5 笔（命令让手指也写） ----
        cmd("finger on")
        var z = zone()
        let ex = min(W0 * 0.3, 250)   // 橡皮竖着擦的位置：在旧稿两条横线（纸面 x 60–300）的范围里
        for i in 0..<5 {
            let x1 = (i == 0 || i == 4) ? ex - 50 : z.x1   // 第 1、5 笔只写到橡皮左边，橡皮碰不到
            write("stroke \(i + 1)", (z.x0, z.ys[i]), (x1, z.ys[i] + 20))
        }

        // ---- 橡皮：竖着擦过第 2、3、4 笔和垫底的两条旧稿；第 1、5 笔逐点不变；竖屏再比画面 ----
        let pre = prints()
        tool1("eraser", "toolbar eraser", applies: true) { tool().hasPrefix("eraser") }
        if !diagVar.isEmpty {
            var rec: [String: Any] = ["variant": diagVar]
            func sample(_ k: String) -> [String: Any] {
                let lt = lastTap(), ta = native()["toolApply"] as? [String: Any] ?? [:]
                let lift = lt["lift"] as? Int ?? 0, wall = ta["wall"] as? Int ?? 0
                return ["tap": k, "liftToApplied": wall - lift, "assignMs": ta["assignMs"] ?? -1, "liftToAct": lt["liftToAct"] ?? -1]
            }
            var ss = [sample("eraser")]
            _ = tapRect(wbtn("pen")); settle(1.0); ss.append(sample("pen"))
            _ = tapRect(wbtn("eraser")); settle(1.0); ss.append(sample("eraser2"))
            rec["samples"] = ss
            rec["warm"] = native()["warm"] ?? [:]
            rec["mainGaps"] = native()["mainGaps"] ?? []
            if let d = try? JSONSerialization.data(withJSONObject: rec), let line = String(data: d, encoding: .utf8) {
                let u = outDir.appendingPathComponent("eraserdiag.jsonl")
                if let h = try? FileHandle(forWritingTo: u) { h.seekToEndOfFile(); h.write(Data((line + "\n").utf8)); try? h.close() }
                else { try? (line + "\n").write(to: u, atomically: true, encoding: .utf8) }
            }
            print("ERASERDIAG \(rec)")
            app.terminate()
            return steps
        }
        let ey0 = z.ys[1] - 30, ey1 = max(z.ys[3] + 30, 600)
        let shot0 = o == "portrait" ? XCUIScreen.main.screenshot().pngRepresentation : Data()
        drag((ex, ey0), (ex, ey1), velocity: 200)
        settle(1.5)
        let post = prints()
        let untouched = pre.count == 5 && post.contains(pre[0]) && post.contains(pre[4])
        let cut = pre.count == 5 && !post.contains(pre[1]) && !post.contains(pre[2]) && !post.contains(pre[3])
        step("eraser cuts strokes 2-4, strokes 1 and 5 unchanged", untouched && cut, "before \(pre.count) after \(post.count) untouched=\(untouched) cut=\(cut)")
        if o == "portrait" {
            let shot1 = XCUIScreen.main.screenshot().pngRepresentation
            try? shot0.write(to: outDir.appendingPathComponent("erase-before-\(fo).png"))
            try? shot1.write(to: outDir.appendingPathComponent("erase-after-\(fo).png"))
            // 不比的区域：橡皮轨迹左右各 30 点、工具条、收起按钮
            var skip: [[Double]] = [[ex - 30, 0, 60, H0]]
            if let r = web()["dtool"] as? [Double] { skip.append(r) }
            if let r = native()["toggle"] as? [Double] { skip.append(r) }
            let winF = app.windows.firstMatch.frame, scrW = Double(sb.frame.width)
            // 窗口模式下系统画在窗口上的：左上的窗口按钮、右下的缩放把手（屏幕坐标）；窗口外面（墙纸、时间）pixelDiff 本来就不比
            let scrSkip: [[Double]] = windowed ? [[Double(winF.minX), Double(winF.minY), 120, 50], [Double(winF.maxX) - 60, Double(winF.maxY) - 60, 60, 60]] : []
            // 被切开的第 2–4 笔：沿原来的笔画外扩 4 点的长条单独比（只允许边缘抗锯齿变化），不算进"别的笔迹"
            let cutBands: [[Double]] = (1...3).map { i in [z.x0 - 4, z.ys[i] - 6, z.x1 - z.x0 + 8, 32] }   // 笔画从 y 斜到 y+20，粗 2.4
            let all = pixelDiff(shot0, shot1, W0, skip, win: winF, scrW: scrW, scrSkip: scrSkip, save: outDir.appendingPathComponent("erase-diff-all-\(fo).png"))
            skip += cutBands
            let r = pixelDiff(shot0, shot1, W0, skip, win: winF, scrW: scrW, scrSkip: scrSkip, save: outDir.appendingPathComponent("erase-diff-\(fo).png"))
            step("eraser: pixels outside 30pt of the eraser path: none differ by more than 8 levels", r.big == 0,
                 ">8 levels: \(r.big) px box(app pt)=\(r.bigBox); 1-8 levels: \(r.small) px max=\(r.smallMax) box(app pt)=\(r.smallBox) (diff image erase-diff-\(fo).png: red >8, orange 1-8); with cut strokes 2-4 bands: >8=\(all.big) 1-8=\(all.small) max=\(all.smallMax); window=\(winF)" + (windowed ? " (outside the window and system window chrome not compared)" : ""))
        }
        tool1("undo", "toolbar undo restores erase", keepsCount: false) { prints() == pre }
        tool1("pen", "toolbar pen", applies: true) { tool().hasPrefix("ink") }
        // 颜色：先换成蓝，再换成红（点颜色后不等，马上点色块）
        for c in ["blue", "red"] {
            tool1("color", "color button opens palette (\(c))", rects: true) { (web()["pal"] as? Bool) == true }
            tool1(c, "color \(c) right after opening palette", applies: true, a: "c-" + c) { (native()["color"] as? String) == c }
        }
        write("red stroke", (z.x0, z.ys[0] + 40), (z.x1, z.ys[0] + 50))
        step("new stroke is red", (native()["lastColor"] as? String) == "red", "lastColor=\(native()["lastColor"] ?? "nil")")
        let c6 = count()
        tool1("undo", "toolbar undo removes last stroke", keepsCount: false) { waitCount(c6 - 1, 1) == c6 - 1 }


        // ---- 只认笔（真机规则）：手指点工具条、点纸、挪纸、缩放 ----
        cmd("finger auto")
        step("pencilOnly by default", (native()["policy"] as? String) == "pencilOnly", "policy=\(native()["policy"] ?? "nil")")
        let kept = count()
        tool1("eraser", "finger tap on toolbar under pencilOnly", applies: true) { tool().hasPrefix("eraser") }
        tool1("pen", "finger tap pen under pencilOnly", applies: true) { tool().hasPrefix("ink") }
        _ = tapRect([z.x0 + 50, z.ys[2] + 30, 20, 20]); settle()
        step("finger tap on paper: canvas never first responder, no system edit menu",
             (native()["canvasFR"] as? Bool) == false && (native()["editMenus"] as? Int) == 0,
             "canvasFR=\(native()["canvasFR"] ?? "nil") editMenus=\(native()["editMenus"] ?? "nil") removed=\(native()["editMenusRemoved"] ?? "nil")")
        step("finger tap on paper: no stroke, toolbar still there", count() == kept && (web()["dtoolShown"] as? Bool) == true, "count \(kept)->\(count())")
        let v0 = nview()
        drag((z.x0 + 40, z.ys[2]), (z.x0 + 140, z.ys[2] + 90), velocity: 200, press: 0.05, hold: 0.8)
        settle(1.0)
        let v1 = nview()
        let moved = v0.count == 3 && v1.count == 3 && v1[0] - v0[0] > 10 && v1[1] - v0[1] > 10
        step("one finger pans paper", moved && count() == kept, "view \(v0.map { Int($0) }) -> \(v1.map { Int($0) }) count=\(count())")
        let zz0 = nview().last ?? 1
        base.pinch(withScale: 0.6, velocity: -1.0)
        settle(1.5)
        let zz1 = nview().last ?? 1
        step("pinch zoom: no stroke", count() == kept && abs(zz1 - zz0) > 0.08, "count \(kept)->\(count()) z \(zz0)->\(zz1)")
        let (vm, vnote) = viewsMatch()
        step("old draft follows canvas after pan and zoom", vm, vnote)
        tool1("zoom", "zoom button back to 100% where the strokes are") {
            let v = nview(), ss = native()["strokes"] as? [[Double]] ?? []
            let (W, H) = wh()
            let seen = ss.contains { $0.count == 4 && max($0[0], $0[2]) > 0 && min($0[0], $0[2]) < W && max($0[1], $0[3]) > 0 && min($0[1], $0[3]) < H }
            return v.count == 3 && abs(v[2] - 1) < 0.001 && seen
        }
        // 手指书写开关
        tool1("more", "more opens", rects: true) { (web()["moreOpen"] as? Bool) == true }
        tool1("finger", "finger switch on -> anyInput") { (native()["policy"] as? String) == "anyInput" }
        tool1("finger", "finger switch off -> pencilOnly") { (native()["policy"] as? String) == "pencilOnly" }
        tool1("more", "more closes") { (web()["moreOpen"] as? Bool) == false }
        // 拖手柄：往下挪 150 点，纸上不多笔画，下面没被点开东西
        if let g = center(wbtn("grip")), let d0 = web()["dtool"] as? [Double] {
            let c = count()
            drag(g, (g.0 - 30, g.1 + 150), velocity: 300, press: 0.2, hold: 0.2)
            settle(1.5)
            let d1 = web()["dtool"] as? [Double] ?? d0, opened = web()["aboveOn"] as? [String] ?? []
            step("drag grip moves toolbar, no stroke, nothing opened below", d1[1] - d0[1] > 60 && count() == c && opened.isEmpty,
                 "toolbar top \(Int(d0[1]))->\(Int(d1[1])) count \(c)->\(count()) opened=\(opened) clicks=\(web()["lastClicks"] ?? "nil") toolClk=\(web()["toolClk"] ?? "nil")")
            if !opened.isEmpty { cmd("closeall") }   // 失败时收掉，不连累后面
            if let g2 = center(wbtn("grip")) { drag(g2, (g2.0, g2.1 - 150), velocity: 300, press: 0.2, hold: 0.2); settle(1.0) }
        } else { step("drag grip moves toolbar, no stroke, nothing opened below", false, "no grip") }

        // ---- 四.1 工具条拖到左边、再开选题抽屉：两块让出区重叠，重叠处在遮罩里是洞（不露笔迹） ----
        do {
            cmd("toolleft"); settle(1.5)
            cmd("drawer"); settle(1.5)
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: outDir.appendingPathComponent("mask-overlap-\(fo).png"))
            let ov = (native()["passOverlap"] as? Bool) == true, okm = (native()["maskOverlapOK"] as? Bool) == true
            step("toolbar left + drawer open: overlap of the two is a hole in the mask", ov && okm,
                 "side=\(web()["side"] ?? "nil") drawer=\(web()["drawer"] ?? "nil") overlap=\(ov) maskOK=\(okm) passRects=\(native()["passRects"] ?? "nil") (screenshot mask-overlap-\(fo).png)")
            cmd("closeall"); settle(1.0)
            cmd("toolright"); settle(1.5)
        }
        restore()

        // ---- 三.4 问答面板放大：放不下工具条就整个收起，不盖面板上的按钮；缩回去工具条再出现 ----
        cmd("askopen"); settle(1.5)
        let fb0 = web()["fb"] as? [String: Any] ?? [:]
        if (fb0["on"] as? Bool) == true, tapRect(fb0["wideBtn"] as? [Double]) {
            settle(1.5)
            let fb1 = web()["fb"] as? [String: Any] ?? [:], pn = fb1["panel"] as? [Double] ?? [], dt = web()["dtool"] as? [Double] ?? []
            let hid = (web()["dhide"] as? Bool) == true
            let inter = pn.count == 4 && dt.count == 4 && CGRect(x: pn[0], y: pn[1], width: pn[2], height: pn[3]).intersects(CGRect(x: dt[0], y: dt[1], width: dt[2], height: dt[3]))
            let pr = native()["passRects"] as? [[Double]] ?? []
            let toolInRects = dt.count == 4 && pr.contains { $0.count == 4 && abs($0[0] - dt[0]) < 2 && abs($0[1] - dt[1]) < 2 && abs($0[2] - dt[2]) < 2 }
            // App 自己的开关按钮也不能盖住面板上的放大按钮（r29 窗口竖屏：盖住了，点"缩回"点到了开关、把草稿纸收了）
            let tgR = native()["toggle"] as? [Double] ?? [], wbR = fb1["wideBtn"] as? [Double] ?? []
            let tgCovers = tgR.count == 4 && wbR.count == 4 && CGRect(x: tgR[0], y: tgR[1], width: tgR[2], height: tgR[3]).intersects(CGRect(x: wbR[0], y: wbR[1], width: wbR[2], height: wbR[3]))
            step("ask panel enlarged: toolbar hidden or clear of the panel", (fb1["wide"] as? Bool) == true && (hid ? !toolInRects : !inter) && !tgCovers,
                 "wide=\(fb1["wide"] ?? "nil") hidden=\(hid) toolbar=\(dt) panel=\(pn) toolbar in pass rects=\(toolInRects) app toggle=\(tgR) enlarge button=\(wbR) covered=\(tgCovers)")
            let fb2w = (web()["fb"] as? [String: Any])?["wideBtn"] as? [Double]
            _ = tapRect(fb2w); settle(1.5)   // 面板上的放大按钮没被工具条盖住：点得到，缩回去
            let fb3 = web()["fb"] as? [String: Any] ?? [:]
            step("ask panel back to normal: toolbar shown again", (fb3["wide"] as? Bool) == false && (web()["dhide"] as? Bool) == false && (web()["dtoolShown"] as? Bool) == true,
                 "wide=\(fb3["wide"] ?? "nil") hidden=\(web()["dhide"] ?? "nil")")
        } else {
            step("ask panel enlarged: toolbar hidden or clear of the panel", false, "panel not open or no enlarge button: \(fb0)")
            step("ask panel back to normal: toolbar shown again", false, "skipped")
        }
        cmd("closeall"); settle(1.0)
        restore()

        // ---- 清空 ----
        let n0 = count(), v2a = v2()
        tool1("clear", "clear first tap: confirm state only") { (web()["clearSure"] as? Bool) == true && (web()["sureShown"] as? Bool) == true && count() == n0 && v2() == v2a }
        let sureShot = XCUIScreen.main.screenshot().pngRepresentation
        try? sureShot.write(to: outDir.appendingPathComponent("clearsure-\(fo)-tapped.png"))
        let k0 = web()["clk"] as? Int ?? -1
        _ = tapRect(wbtn("sure")); settle()
        step("tap on confirm bubble: nothing cleared, page not clicked", count() == n0 && v2() == v2a && (web()["clk"] as? Int ?? -2) == k0, "count=\(count()) v2=\(v2()) page clicks \(k0)->\(web()["clk"] ?? "nil")")
        Thread.sleep(forTimeInterval: 4.5)
        step("clear confirm times out", (web()["clearSure"] as? Bool) == false && count() == n0, "sure=\(web()["clearSure"] ?? "nil") count=\(count())")
        if let c = center(wbtn("clear")) {   // 按住清空，滑出去再松手：不算
            at(c.0, c.1).press(forDuration: 0.3, thenDragTo: at(c.0 - 160, c.1), withVelocity: 300, thenHoldForDuration: 0.1)
            settle()
            step("press clear, slide out, release: nothing happens", (web()["clearSure"] as? Bool) == false && count() == n0,
                 "sure=\(web()["clearSure"] ?? "nil") count=\(count()) toolEvs=\(web()["toolEvs"] ?? "nil") toolClk=\(web()["toolClk"] ?? "nil")")
            if (web()["clearSure"] as? Bool) == true { Thread.sleep(forTimeInterval: 4.5) }   // 失败时让确认态自己过期，不连累后面
        }
        if let c = center(wbtn("clear")) {   // 双击清空：第一下进确认态，紧跟着的第二下（<300 毫秒）不算，不清
            at(c.0, c.1).doubleTap()
            settle()
            step("double tap clear: second tap within 300ms ignored, nothing cleared", (web()["clearSure"] as? Bool) == true && count() == n0 && v2() == v2a,
                 "sure=\(web()["clearSure"] ?? "nil") count=\(count()) v2=\(v2()) toolEvs=\(web()["toolEvs"] ?? "nil")")
            Thread.sleep(forTimeInterval: 4.5)   // 等确认态自己过期
        }
        clearTwice("clear tap 1", "clear tap 2: native and old draft both 0") { waitCount(0, 1) == 0 && v2() == 0 }
        cmd("finger on")
        write("stroke after clear", (z.x0, z.ys[2]), (z.x1, z.ys[2] + 10))
        clearTwice("second clear tap 1", "second clear tap 2") { waitCount(0, 1) == 0 }
        tool1("undo", "undo #1: back to the stroke written after first clear", keepsCount: false) { waitCount(1, 1) == 1 && v2() == 0 }
        tool1("undo", "undo #2: that stroke undone", keepsCount: false) { waitCount(0, 1) == 0 && v2() == 0 }
        tool1("undo", "undo #3: first clear undone, old draft back", keepsCount: false) { waitCount(n0, 1) == n0 && v2() == v2a }
        // 清空后马上杀掉重启
        // 撤销清空后马上杀掉：撤销那一下也马上存了（四.5）
        clearTwice("undo-clear-kill: clear tap 1", "undo-clear-kill: clear tap 2") { waitCount(0, 1) == 0 }
        tool1("undo", "undo-clear-kill: undo the clear", keepsCount: false) { waitCount(n0, 1) == n0 && v2() == v2a }
        app.terminate()
        launch()
        _ = tapToggle(); settle(1.5)
        step("undo clear then kill + relaunch: strokes back", isOpen() && count() == n0 && v2() == v2a, "count=\(count()) (want \(n0)) v2=\(v2()) (want \(v2a))")
        cmd("finger on")
        clearTwice("clear before kill tap 1", "clear before kill tap 2") { waitCount(0, 1) == 0 }
        app.terminate()
        launch()
        _ = tapToggle(); settle(1.5)
        step("clear then kill + relaunch: stays cleared", isOpen() && count() == 0 && v2() == 0, "count=\(count()) v2=\(v2())")
        cmd("finger on")

        // ---- 离线清空旧稿：换题再回来，旧稿不回来；连上后补传 ----
        _ = http("_resetdrafts")
        app.terminate(); launch(); _ = tapToggle(); settle(1.5)
        step("old draft restored on server for offline test", v2() == 2, "v2=\(v2())")
        cmd("finger on")
        _ = switchTo("b", "2009-02"); _ = switchTo("a", "2009-01")   // 先在线打开过 2009-02：离线时只能打开 iPad 上存过的题
        settle(1.0)
        _ = http("_offline")
        clearTwice("offline clear tap 1", "offline clear tap 2") { v2() == 0 }
        let sw1 = switchTo("b", "2009-02"), sw2 = switchTo("a", "2009-01")
        step("offline: switch away and back by real taps, old draft stays cleared", v2() == 0 && !sw1.contains("WRONG") && !sw2.contains("WRONG"), "\(sw1) | \(sw2) v2=\(v2())")
        _ = http("_online")
        _ = switchTo("b", "2009-02"); _ = switchTo("a", "2009-01")
        settle(1.0)
        let srv = http("draft?id=2009-01")
        step("online again: cleared old draft uploaded", v2() == 0 && srv.contains("\"s\": []"), "v2=\(v2()) server=\(srv.prefix(120))")

        // ---- 三.1 旧稿晚到（假服务故意晚 5 秒回）：加载中挪纸，回来后取景窗不跳回；加载中清空，回来的旧稿一起清 ----
        // 假服务故意晚 12 秒回（边回边滴空格，App 的 6 秒请求超时不会触发）：窗口模式下 XCUITest 每点一下要 3 秒多，
        // 要保证挪纸、两下清空都发生在旧稿回来之前（r34 窗口竖屏 5 秒不够；r35 直接晚 10 秒又碰上了 App 的请求超时）
        _ = http("_resetdrafts"); _ = http("_slowdraft?ms=12000")
        app.terminate(); launch()
        _ = tapToggle(); settle(0.3)
        let ld1 = (web()["loading"] as? Bool) == true, nv0 = nview()
        z = zone()
        drag((z.x0 + 40, z.ys[2]), (z.x0 + 140, z.ys[2] + 90), velocity: 300, press: 0.05, hold: 0.3)   // 只认笔：单指挪纸
        let ld2 = (web()["loading"] as? Bool) == true, nv1 = nview()
        Thread.sleep(forTimeInterval: 12.5)
        let nv2 = nview(), wv = web()["V"] as? [Double] ?? []
        let panned = nv0.count == 3 && nv1.count == 3 && (abs(nv1[0] - nv0[0]) > 10 || abs(nv1[1] - nv0[1]) > 10)
        let follows = wv.count == 3 && nv2.count == 3 && abs(wv[0] - nv2[0]) < 1 && abs(wv[1] - nv2[1]) < 1 && abs(wv[2] - nv2[2]) < 0.001
        step("old draft arrives late after a pan: view kept, old draft shown and follows canvas",
             ld1 && ld2 && panned && nv1 == nv2 && follows && v2() == 2,
             "loading at open=\(ld1) after pan=\(ld2) native view \(nv0)->\(nv1)->\(nv2) web V=\(wv) v2=\(v2())")
        app.terminate(); launch()
        _ = tapToggle(); settle(0.3)
        let ld3 = (web()["loading"] as? Bool) == true
        clearTwice("slow old draft: clear tap 1", "slow old draft: clear tap 2") { true }
        let ld4 = (web()["loading"] as? Bool) == true
        Thread.sleep(forTimeInterval: 12.5)
        _ = http("_slowdraft?ms=0")   // 读电脑那份之前恢复正常（测试自己的请求也会被拖 5 秒、超时）
        let srvS = http("draft?id=2009-01")
        step("old draft arrives after a clear: cleared too and written back", ld3 && ld4 && v2() == 0 && srvS.contains("\"s\": []"),
             "loading at open=\(ld3) after clear=\(ld4) v2=\(v2()) server=\(srvS.prefix(120))")
        tool1("undo", "slow old draft: undo the clear brings it back", keepsCount: false) { Thread.sleep(forTimeInterval: 0.5); return v2() == 2 }
        _ = http("_slowdraft?ms=0")

        // ---- 三.2 清空过的旧稿离线时不回来；三.3 离线清空的连上后自动补传 ----
        _ = http("_resetdrafts")
        app.terminate(); launch(); _ = tapToggle(); settle(1.5)
        clearTwice("cache test online: clear tap 1", "cache test online: clear tap 2") { v2() == 0 }
        settle(1.5)   // 写回电脑（这时 App 应把离线缓存里这题的旧稿也换成清空后的）
        app.terminate(); _ = http("_offline"); launch(); _ = tapToggle(); settle(2.0)
        step("cleared online, killed, opened offline: old draft stays cleared", v2() == 0, "v2=\(v2())")
        _ = http("_online"); _ = http("_resetdrafts")
        app.terminate(); launch(); _ = tapToggle(); settle(1.5)   // 在线打开一次：缓存里是 2 条
        step("cache test: old draft back on server and in cache", v2() == 2, "v2=\(v2())")
        _ = http("_offline")
        clearTwice("cache test offline: clear tap 1", "cache test offline: clear tap 2") { v2() == 0 }
        _ = http("_online")
        Thread.sleep(forTimeInterval: 14)   // App 离线时每 8 秒探一次电脑；探到就补发记录、让网页补传旧稿（不重开草稿纸）
        let srvA = http("draft?id=2009-01")
        step("offline clear uploaded automatically when back online (no reopen)", srvA.contains("\"s\": []"), "server=\(srvA.prefix(120))")
        app.terminate(); _ = http("_offline"); launch(); _ = tapToggle(); settle(2.0)
        step("cleared offline, uploaded, opened offline again: stays cleared", v2() == 0, "v2=\(v2())")
        _ = http("_online"); _ = http("_resetdrafts")
        app.terminate(); launch(); _ = tapToggle(); settle(1.5)
        cmd("finger on")

        // ---- 收起后 200 毫秒内点页面选项要生效；写完一笔马上收起再开，那一笔还在 ----
        z = zone()
        write("stroke before quick close", (z.x0, z.ys[1]), (z.x1, z.ys[1] + 10))
        let keepP = prints()
        let k1 = web()["clk"] as? Int ?? -1
        let beatOpen = (native()["beat"] as? Bool) == true
        _ = tapRect(wbtn("close"))
        Thread.sleep(forTimeInterval: 0.15)
        _ = tapRect(web()["opt"] as? [Double])
        settle(1.0)
        step("main-thread heartbeat runs only while the draft is open", beatOpen && (native()["beat"] as? Bool) == false, "open=\(beatOpen) closed=\(native()["beat"] ?? "nil")")
        step("close then tap page option within 200ms: option gets the click", !isOpen() && (web()["clk"] as? Int ?? -1) > k1, "open=\(isOpen()) page clicks \(k1)->\(web()["clk"] ?? "nil")")
        _ = tapToggle(); settle(1.5)
        step("reopen: strokes kept", isOpen() && prints() == keepP, "count=\(count())")
        write("stroke then close immediately", (z.x0, z.ys[3]), (z.x1, z.ys[3] + 10))
        let keepQ = prints()
        _ = tapToggle(); settle(1.0)
        _ = tapToggle(); settle(1.5)
        step("stroke then close immediately: stroke kept after reopen", isOpen() && prints() == keepQ, "count \(keepQ.count)->\(count())")

        // ---- 换题（真点页面上的题号和抽屉里的题）再换回来：逐笔指纹一样 ----
        let pa = prints()
        _ = tapRect(wbtn("clear")); settle(0.3)
        let sureOn = (web()["clearSure"] as? Bool) == true, sureAct = lastTap()["act"] as? Int ?? 0
        let closedForSwitch = tapToggle(); settle(0.5)
        let st8 = state(), w8 = st8["web"] as? [String: Any] ?? [:], ts8 = st8["ts"] as? Int ?? 0
        let sinceConfirm = ts8 - sureAct   // 这份状态写出时，离确认那一下执行过了多久（App 时钟；只记，不判）
        let lc = (w8["toolDown"] as? [String: Any])?["lastClose"] as? [String: Any] ?? [:]
        let closeT = (lc["t"] as? NSNumber)?.int64Value ?? 0, hadSure = (lc["hadSure"] as? Bool) == true
        let closeAfter = closeT > 0 && sureAct > 0 ? Int(closeT - Int64(sureAct)) : -1   // 收起离确认那一下多久（网页时钟）
        step("clear confirm, then close to switch question: confirm dropped at once",
             sureOn && closedForSwitch && sureAct > 0 && hadSure && closeAfter >= 0 && (w8["clearSure"] as? Bool) == false && (w8["sureShown"] as? Bool) == false && (w8["open"] as? Bool) == false,
             "sure before=\(sureOn) at close=\(hadSure) (close ran \(closeAfter)ms after the confirm tap) after=\(w8["clearSure"] ?? "nil") bubble=\(w8["sureShown"] ?? "nil") open=\(w8["open"] ?? "nil"); state written \(sinceConfirm)ms after")
        let s1 = switchTo("b", "2009-02")
        let pb0 = prints()
        z = zone()
        write("stroke on 2009-02", (z.x0, z.ys[1] + 40), (z.x1, z.ys[1] + 60))
        let pb1 = prints()
        let s2 = switchTo("a", "2009-01")
        step("switch back by real taps: same strokes point by point", prints() == pa && !s1.contains("WRONG") && !s2.contains("WRONG"), "\(s1) | \(s2) count \(pa.count)->\(count()) (2009-02 had \(pb0.count))")
        let s3 = switchTo("b", "2009-02")
        step("other question kept its strokes point by point", prints() == pb1 && !s3.contains("WRONG"), s3)
        _ = switchTo("a", "2009-01")

        // ---- 工具条撤销后杀掉重启：和撤销后一样 ----
        z = zone()
        write("stroke before restart", (z.x0, z.ys[4]), (z.x1, z.ys[4] + 10))
        tool1("undo", "undo before restart", keepsCount: false) { waitCount(pa.count, 1) == pa.count }
        let afterUndo = prints(), v2b = v2()
        Thread.sleep(forTimeInterval: 1.5)
        app.terminate()
        launch()
        _ = tapToggle(); settle(1.5)
        step("after undo + kill + relaunch: same strokes", prints() == afterUndo && v2() == v2b, "count \(afterUndo.count)->\(count()) v2 \(v2b)->\(v2())")

        // ---- 开着转屏：笔画数不变，按新坐标写一笔落点对得上，工具条、收起按钮都在屏幕里 ----
        cmd("finger on")
        let nr = count()
        XCUIDevice.shared.orientation = o == "portrait" ? .landscapeLeft : .portrait
        Thread.sleep(forTimeInterval: 2.5)
        let (Wr, Hr) = wh()
        let tg = native()["toggle"] as? [Double] ?? [], dt = web()["dtool"] as? [Double] ?? []
        let inScr: ([Double]) -> Bool = { r in r.count == 4 && r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= Wr + 0.5 && r[1] + r[3] <= Hr + 0.5 }
        step("rotate while open: strokes kept, button and toolbar on screen", count() == nr && inScr(tg) && inScr(dt) && (native()["toggleHidden"] as? Bool) == false,
             "count \(nr)->\(count()) W=\(Wr) H=\(Hr) toggle=\(tg) toolbar=\(dt)")
        z = zone()
        write("stroke after rotate", (z.x0, z.ys[2] + 30), (z.x1, z.ys[2] + 40))
        XCUIDevice.shared.orientation = ori
        Thread.sleep(forTimeInterval: 2.0)

        // ---- Pencil 双击（模拟器造不出：命令直接调处理函数；不等于真机验证） ----
        let tb = web()["tool"] as? String ?? "?"
        cmd("pencil2"); settle()
        let ta = web()["tool"] as? String ?? "?"
        let logged = (native()["pencilLogged"] as? Bool) == true
        step("pencil double tap handler: switches once, toolbar follows, logged", tb != ta && tool().hasPrefix(ta == "eraser" ? "eraser" : "ink") && logged,
             "web tool \(tb)->\(ta) native=\(tool())")
        restore()
        // ---- 主动造取消（放在最后：打开别的 App 会让窗口模式下的窗口挪位置，放前面会连累后面的步骤，r38 窗口竖屏）：按住"笔"不放的时候，宿主机把"设置" App 开到前台（ci/sim_shots.sh 里的 interrupt.req 看门），系统收走这一下；
        //      回来以后：这一下没被算成点击、工具条上没有残留的按下、同一个按钮点一下就生效（1.7"点不动"那一类状态残留）----
        do {
            let before = cancelLines().count, act0 = lastTap()["act"] as? Int ?? 0
            // 上弦：App 在这一下按下的那一刻请宿主机打开设置 App（XCUITest 按下前自己要先等一两秒，所以不能由测试这边掐时间）。
            // 按住多久 = 这一下要撑到系统真的收走它：云端最近 3 次运行共 12 次实测，11 次从请求到系统收走 3.2–9.1 秒；1.10 第 1 轮 ink 竖屏
            // 系统 12.3 秒才收走（宿主机打开设置 App 慢，App 这边 38 毫秒就发了请求），晚于按住 12 秒的抬起，这一下成了普通点击。按住 20 秒；
            // 被收走以后 XCUITest 照样等满，多出来的只是时间，断言一条没动。下面的说明里记"请求→收走"用了多久，余量每轮看得见
            try? "1".write(to: outDir.appendingPathComponent("interrupt.arm"), atomically: true, encoding: .utf8)
            if let c = center(wbtn("pen")) { mark("press-interrupted") { at(c.0, c.1).press(forDuration: 20.0) } }
            try? FileManager.default.removeItem(at: outDir.appendingPathComponent("interrupt.arm"))
            mark("interrupt-return-foreground") { app.activate(); settle(2.5) }   // 被切到后台以后回前台这一段也标上（卡顿归类用）
            let newL = Array(cancelLines().dropFirst(before))
            setupCancels += newL   // 测试自己造的取消：单独记，不算进"不许有被取消的触摸"
            let gotCancel = newL.contains { $0.hasPrefix("native touch cancelled") }
            let noAct = (lastTap()["act"] as? Int ?? 0) == act0
            let td = web()["toolDown"] as? [String: Any] ?? [:]
            let clean = (td["down"] as? Bool) == false && (td["touchPending"] as? Bool) == false
            // 只记不判：App 发请求（按下那一刻）到系统收走这一下，隔了多少毫秒
            var irLat = "?"
            let irLog = (try? String(contentsOf: outDir.appendingPathComponent(name + ".ink.log"), encoding: .utf8)) ?? ""
            if let irReqR = irLog.range(of: "test interrupt requested at touch began t=", options: .backwards),
               let irReqT = Int64(String(irLog[irReqR.upperBound...].prefix { $0.isNumber })),
               let irLine = newL.first(where: { $0.hasPrefix("native touch cancelled") }),
               let irCanR = irLine.range(of: " t="),
               let irCanT = Int64(String(irLine[irCanR.upperBound...].prefix { $0.isNumber })) {
                irLat = "\(irCanT - irReqT)ms"
            }
            step("system takes a held press (another app opened): cancelled, not clicked, no stuck press", gotCancel && noAct && clean && isOpen(),
                 "request->cancel=\(irLat) (hold 20000ms) cancel lines=\(newL.count) \(newL.first.map { String($0.prefix(160)) } ?? "none") clicked=\(!noAct) toolbar state=\(td) open=\(isOpen())")
            tool1("pen", "after a cancelled press: same button works with one tap") { tool().hasPrefix("ink") }
        }

        // 主线程 ≥250ms 卡顿：次数、最长
        let il = ((try? String(contentsOf: outDir.appendingPathComponent(name + ".ink.log"), encoding: .utf8)) ?? "").split(separator: "\n")
        let gaps = il.compactMap { l -> Int? in
            guard let r = l.range(of: "main thread blocked ") else { return nil }
            let t = l[r.upperBound...]; guard let p = t.firstIndex(of: "+") else { return nil }
            return Int(t[t.index(after: p)...].prefix { $0.isNumber })
        }
        mainStats[o] = ["count": gaps.count, "maxMs": gaps.max() ?? 0, "over1s": gaps.filter { $0 >= 1000 }.count]
        // 被取消的触摸：整个方向跑下来（含几次重启）一次都不许有
        let cl = Array(cancelLines().dropFirst(0).filter { !setupCancels.contains($0) })
        let nNative = cl.filter { $0.hasPrefix("native touch cancelled") }.count
        let nPC = cl.filter { $0.hasPrefix("web pointercancel") }.count, nTC = cl.filter { $0.hasPrefix("web touchcancel") }.count
        cancelStats[o] = ["nativeTouchCancelled": nNative, "webPointerCancel": nPC, "webTouchCancel": nTC, "lines": Array(cl.prefix(30)),
                          "setupResizeDrag": setupCancels]   // 测试自己造的取消（拖窗口缩放把手、主动打断）：单独记，不计入
        step("no cancelled touches (native touchesCancelled, web pointercancel/touchcancel)", cl.isEmpty,
             "native=\(nNative) pointercancel=\(nPC) touchcancel=\(nTC) \(cl.prefix(6).joined(separator: " | "))")
        app.terminate()
        return steps
    }

    // MARK: - 带上草稿纸（1.9）：真实触摸写几笔 → 问答面板里点"带上草稿纸" → 缩略图出现、图不是空白、尺寸对得上

    /// 横屏一遍：空草稿纸（没有新笔迹、电脑上也没有旧 v2 笔迹）点一下出提示、不加图；
    /// 电脑上放回 2009-01 那两条旧 v2 横线、重开 App，点一下 → App 回 empty、网页改把旧 v2 笔迹画成图附上（横线是横的：宽 > 高），再点它的 × 去掉；
    /// 草稿纸开着写 3 笔、点一下 → 缩略图传好、图里有字、尺寸和笔迹范围对得上、
    /// 传到电脑的字节数和 App 导出的一样、笔迹和取景窗没被动过；收起草稿纸再点一下（走本机存的那份）→ 第二张，和第一张一样大。
    /// 每个点击只点一次、不重试。结果写 snaptest.json（ci/check_selftest.py 按名单核对），截图 snap-*.png，导出的图 snaptest-landscape.snap-<n>.jpg。
    func testSnap() {
        _ = http("_online"); _ = http("_nodrafts")
        let o = "landscape", ori = UIDeviceOrientation.landscapeLeft, name = "snaptest-" + o
        let app = XCUIApplication()
        let readyURL = outDir.appendingPathComponent(name + ".ready"), stateURL = outDir.appendingPathComponent(name + ".state.json")
        let cmdURL = outDir.appendingPathComponent(name + ".cmd")
        var steps: [[String: Any]] = []
        func step(_ n: String, _ ok: Bool, _ note: String) {
            steps.append(["name": n, "ok": ok, "note": note])
            print("SNAP \(n) ok=\(ok) \(note)")
            if !ok { XCTFail("\(n) — \(note)") }
        }
        func launch() {
            XCUIDevice.shared.orientation = ori
            for u in [readyURL, stateURL, cmdURL] { try? FileManager.default.removeItem(at: u) }
            app.launchEnvironment = ["B2_OUT": outDir.path, "B2_NAME": name]
            // -b2askprobe：只在这个测试里让探针带问答面板那一段（testInk / 窗口模式不带）
            app.launchArguments = ["-b2shot", "inktest", "-b2theme", "night", "-b2q", "2009-01", "-b2server", server, "-b2askprobe", "1"]
            app.launch()
            XCUIDevice.shared.orientation = ori
            let deadline = Date().addingTimeInterval(45)
            while Date() < deadline && !FileManager.default.fileExists(atPath: readyURL.path) { Thread.sleep(forTimeInterval: 0.3) }
            Thread.sleep(forTimeInterval: 1.5)
        }
        func state() -> [String: Any] {
            guard let d = try? Data(contentsOf: stateURL), let x = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return [:] }
            return x
        }
        func native() -> [String: Any] { state()["native"] as? [String: Any] ?? [:] }
        func web() -> [String: Any] { state()["web"] as? [String: Any] ?? [:] }
        func ask() -> [String: Any] { web()["ask"] as? [String: Any] ?? [:] }
        func ims() -> [[String: Any]] { ask()["im"] as? [[String: Any]] ?? [] }
        func count() -> Int { native()["count"] as? Int ?? -1 }
        func lastSnap() -> [String: Any] { native()["snap"] as? [String: Any] ?? [:] }
        func settle(_ t: TimeInterval = 0.5) { Thread.sleep(forTimeInterval: t) }
        func cmd(_ c: String) { try? c.write(to: cmdURL, atomically: true, encoding: .utf8); Thread.sleep(forTimeInterval: 1.0) }
        func wh() -> (Double, Double) { ((web()["W"] as? Double) ?? 1180, (web()["H"] as? Double) ?? 820) }
        let base: XCUIElement = app.windows.firstMatch
        func at(_ x: Double, _ y: Double) -> XCUICoordinate {
            let (W, H) = wh()
            return base.coordinate(withNormalizedOffset: CGVector(dx: x / W, dy: y / H))
        }
        func center(_ r: [Double]?) -> (Double, Double)? { guard let r = r, r.count == 4, r[2] > 0 else { return nil }; return (r[0] + r[2] / 2, r[1] + r[3] / 2) }
        func tapRect(_ r: [Double]?) -> Bool { guard let c = center(r) else { return false }; at(c.0, c.1).tap(); return true }
        /// 最多等 t 秒，直到 cond 成立（只是等结果出来，动作本身只做一次）
        func until(_ t: TimeInterval, _ cond: () -> Bool) -> Bool {
            let end = Date().addingTimeInterval(t)
            while Date() < end { if cond() { return true }; Thread.sleep(forTimeInterval: 0.2) }
            return cond()
        }
        func isOpen() -> Bool { (web()["open"] as? Bool) == true && (native()["open"] as? Bool) == true }
        let tgEl = app.buttons.matching(identifier: "b2draftToggle").firstMatch
        func tapToggle() -> Bool {
            if tgEl.waitForExistence(timeout: 3) && tgEl.isHittable { tgEl.tap(); return true }
            return tapRect(native()["toggle"] as? [Double])
        }
        func shotPNG(_ f: String) { try? XCUIScreen.main.screenshot().pngRepresentation.write(to: outDir.appendingPathComponent(f)) }
        /// 测试自己量一张 JPEG：宽、高、非白像素（R+G+B < 690）占比
        func measure(_ url: URL) -> (Int, Int, Double)? {
            guard let d = try? Data(contentsOf: url), let cg = UIImage(data: d)?.cgImage else { return nil }
            let w = cg.width, h = cg.height
            var px = [UInt8](repeating: 0, count: w * h * 4)
            guard let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
            var n = 0
            for i in stride(from: 0, to: px.count, by: 4) where Int(px[i]) + Int(px[i + 1]) + Int(px[i + 2]) < 690 { n += 1 }
            return (w, h, Double(n) / Double(w * h))
        }
        // 界面上的字从示例页的 kit/ui.json 取（Gemini 写的，测试不写死）
        var emptyText = ""
        if let d = http("kit/ui.json").data(using: .utf8), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
           let a = (j["ui"] as? [String: Any])?["ask"] as? [String: Any] { emptyText = a["snapEmpty"] as? String ?? "" }

        // ---- 干净状态 ----
        launch(); cmd("resetall"); app.terminate(); launch()
        _ = app.webViews.firstMatch.waitForExistence(timeout: 10)
        step("button shown in this App (B2Native.snap)", (ask()["flag"] as? Bool) == true && (ask()["canSnap"] as? Bool) == true && (ask()["snapHidden"] as? Bool) == false,
             "flag=\(ask()["flag"] ?? "nil") canSnap=\(ask()["canSnap"] ?? "nil") hidden=\(ask()["snapHidden"] ?? "nil")")

        // ---- 打开问答面板（点气泡一下） ----
        let tb = tapRect(ask()["bubble"] as? [Double])
        let fbOn = until(3) { ((web()["fb"] as? [String: Any])?["on"] as? Bool) == true }
        settle(0.8)
        step("open ask panel (one tap on bubble)", tb && fbOn, "tapped=\(tb) on=\(fbOn)")

        // ---- 空草稿纸（电脑上也没有旧 v2 笔迹）：点一下 → 提示草稿纸是空的、不加图 ----
        let n0 = lastSnap()["n"] as? Int ?? 0
        let t0 = Int(Date().timeIntervalSince1970 * 1000)
        let te = tapRect(ask()["snap"] as? [Double])
        let gotEmpty = until(8) { (lastSnap()["n"] as? Int ?? 0) > n0 }
        let toastOK = until(3) { ((ask()["toasts"] as? [[String: Any]]) ?? []).contains { ($0["t"] as? String) == emptyText && ($0["at"] as? Int ?? 0) >= t0 - 500 } }
        shotPNG("snap-empty-\(o).png")
        let ls0 = lastSnap()
        step("empty draft: one tap shows the empty hint, no thumbnail",
             te && gotEmpty && (ls0["why"] as? String) == "empty" && toastOK && ims().isEmpty && !emptyText.isEmpty,
             "tapped=\(te) why=\(ls0["why"] ?? "nil") toast='\(emptyText)' seen=\(toastOK) toasts=\(ask()["toasts"] ?? "nil") thumbs=\(ims().count) v2=\(web()["v2"] ?? "nil") (screenshot snap-empty-\(o).png)")

        // ---- 只有旧 v2 笔迹（App 没有新笔迹）：电脑上放回那两条旧横线、重开 App，点一下 → App 回 empty，网页把旧笔迹画成图附上 ----
        _ = http("_resetdrafts")
        app.terminate(); launch()
        let tb2 = tapRect(ask()["bubble"] as? [Double])
        let fbOn2 = until(3) { ((web()["fb"] as? [String: Any])?["on"] as? Bool) == true }
        settle(0.8)
        step("old v2 strokes only: reopen ask panel (one tap on bubble)", tb2 && fbOn2, "tapped=\(tb2) on=\(fbOn2)")
        let nv = lastSnap()["n"] as? Int ?? 0
        let imgsV0 = ((try? JSONSerialization.jsonObject(with: Data(http("_imgs").utf8)) as? [[String: Any]]) ?? []).count
        let tv = tapRect(ask()["snap"] as? [Double])
        let upV = until(15) { let x = ims(); return x.count == 1 && (x[0]["st"] as? String) == "ok" && ((x[0]["probe"] as? [String: Any])?["w"] as? Int ?? 0) > 0 }
        settle(0.5)
        shotPNG("snap-thumb-v2-\(o).png")
        let lsV = lastSnap(), prV = (ims().first ?? [:])["probe"] as? [String: Any] ?? [:]
        let upVn = ((try? JSONSerialization.jsonObject(with: Data(http("_imgs").utf8)) as? [[String: Any]]) ?? []).count - imgsV0
        step("old v2 strokes only: one tap attaches them as an image (App had none)",
             tv && upV && (lsV["n"] as? Int ?? 0) == nv + 1 && (lsV["why"] as? String) == "empty" && upVn == 1,
             "tapped=\(tv) uploaded=\(upV) native snap=\(lsV.filter { $0.key != "rect" }) server got \(upVn) new (screenshot snap-thumb-v2-\(o).png)")
        let wV = prV["w"] as? Int ?? 0, hV = prV["h"] as? Int ?? 0, nwV = prV["nonWhite"] as? Double ?? 0
        step("old v2 image is not blank and sensible", nwV > 0.003 && nwV < 0.5 && max(wV, hV) <= 2000 && min(wV, hV) >= 100 && wV > hV,
             "page measured \(wV)x\(hV) nonWhite=\(String(format: "%.4f", nwV))")
        let tx = tapRect(ask()["thumbX"] as? [Double])
        let gone = until(3) { ims().isEmpty }
        settle(0.5)
        step("remove that thumbnail (one tap on its x)", tx && gone, "tapped=\(tx) thumbs=\(ims().count)")

        // ---- 打开草稿纸（问答面板开着），手指写 3 笔 ----
        let tg = tapToggle()
        let opened = until(3) { isOpen() }
        settle(0.8)
        step("open draft with ask panel open (one tap)", tg && opened, "tapped=\(tg) open=\(isOpen()) panel=\((web()["fb"] as? [String: Any])?["panel"] ?? "nil")")
        cmd("finger on")
        let (W, H) = wh()
        let lines: [((Double, Double), (Double, Double))] = [((W * 0.12, H * 0.30), (W * 0.40, H * 0.33)),
                                                            ((W * 0.18, H * 0.42), (W * 0.34, H * 0.58)),
                                                            ((W * 0.30, H * 0.24), (W * 0.30, H * 0.62))]
        for (i, l) in lines.enumerated() {
            let before = count()
            at(l.0.0, l.0.1).press(forDuration: 0.3, thenDragTo: at(l.1.0, l.1.1), withVelocity: XCUIGestureVelocity(250), thenHoldForDuration: 0.3)
            let ok = until(2) { count() == before + 1 }
            step("write stroke \(i + 1)", ok, "count \(before)->\(count())")
        }
        settle(1.5)
        let prints0 = native()["prints"] as? [String] ?? [], view0 = native()["view"] as? [Double] ?? [], c0 = count()

        // ---- 草稿纸开着：点一下"带上草稿纸" ----
        let n1 = lastSnap()["n"] as? Int ?? 0
        let imgs0 = ((try? JSONSerialization.jsonObject(with: Data(http("_imgs").utf8)) as? [[String: Any]]) ?? []).count
        let t1 = tapRect(ask()["snap"] as? [Double])
        let up1 = until(15) { let x = ims(); return x.count == 1 && (x[0]["st"] as? String) == "ok" && ((x[0]["probe"] as? [String: Any])?["w"] as? Int ?? 0) > 0 }
        settle(0.5)
        shotPNG("snap-thumb-open-\(o).png")
        let ls1 = lastSnap(), im1 = ims().first ?? [:], pr1 = im1["probe"] as? [String: Any] ?? [:]
        step("draft open: one tap adds an uploaded thumbnail", t1 && up1 && (ls1["n"] as? Int ?? 0) == n1 + 1 && (ls1["ok"] as? Bool) == true && (ls1["mode"] as? String) == "open" && ask()["thumb"] is [Double],
             "tapped=\(t1) uploaded=\(up1) snap=\(ls1.filter { $0.key != "rect" }) thumb=\(ask()["thumb"] ?? "nil") (screenshot snap-thumb-open-\(o).png)")
        // 图不是空白、尺寸合理：测试自己量 App 存下的那张，再和页面上缩略图量到的对一遍
        let f1 = (ls1["file"] as? String).map { outDir.appendingPathComponent($0) }
        let m1 = f1.flatMap { measure($0) }
        // 期望的长宽比：三笔在屏幕上的范围（100% 时纸面和屏幕一样大）四周各加 40
        let ss = native()["strokes"] as? [[Double]] ?? []
        var ex = [Double.infinity, Double.infinity, -Double.infinity, -Double.infinity]
        for s in ss where s.count == 4 { ex = [min(ex[0], s[0], s[2]), min(ex[1], s[1], s[3]), max(ex[2], s[0], s[2]), max(ex[3], s[1], s[3])] }
        let expRatio = (ex[2] - ex[0] + 80) / (ex[3] - ex[1] + 80)
        if let m = m1 {
            let ratio = Double(m.0) / Double(m.1)
            step("exported image is not blank", m.2 > 0.003 && m.2 < 0.5, "nonWhite=\(String(format: "%.4f", m.2)) (App measured \(ls1["nonWhite"] ?? "nil"), page thumbnail measured \(pr1["nonWhite"] ?? "nil")) file=\(f1?.lastPathComponent ?? "nil")")
            step("exported image size is sensible", max(m.0, m.1) <= 2000 && min(m.0, m.1) >= 100 && m.0 == (ls1["w"] as? Int ?? -1) && m.1 == (ls1["h"] as? Int ?? -1)
                 && abs(ratio / expRatio - 1) < 0.15 && (pr1["w"] as? Int) == m.0 && (pr1["h"] as? Int) == m.1,
                 "jpeg \(m.0)x\(m.1) ratio \(String(format: "%.3f", ratio)) vs strokes+40 \(String(format: "%.3f", expRatio)) (stroke box \(ex.map { Int($0) })) page thumbnail \(pr1["w"] ?? "nil")x\(pr1["h"] ?? "nil") rect=\(ls1["rect"] ?? "nil") scale=\(ls1["scale"] ?? "nil")")
        } else {
            step("exported image is not blank", false, "no exported file (snap=\(ls1))")
            step("exported image size is sensible", false, "no exported file")
        }
        let imgs = http("_imgs")
        let up = Array(((try? JSONSerialization.jsonObject(with: Data(imgs.utf8)) as? [[String: Any]]) ?? []).dropFirst(imgs0))
        step("uploaded bytes equal exported bytes", up.count == 1 && (up.first?["size"] as? Int) == (ls1["bytes"] as? Int) && (ls1["bytes"] as? Int ?? 0) > 0,
             "server got \(imgs) exported \(ls1["bytes"] ?? "nil") bytes")
        let v1 = native()["view"] as? [Double] ?? []
        step("export leaves strokes and view untouched", count() == c0 && (native()["prints"] as? [String] ?? []) == prints0 && v1 == view0,
             "count \(c0)->\(count()) prints same=\((native()["prints"] as? [String] ?? []) == prints0) view \(view0)->\(v1)")

        // ---- 收起草稿纸，再点一下（这回读本机存的那份） ----
        cmd("finger auto")
        let tc = tapToggle()
        let closed = until(3) { (web()["open"] as? Bool) == false && (native()["open"] as? Bool) == false }
        settle(1.0)
        step("close draft (one tap)", tc && closed, "tapped=\(tc) closed=\(closed)")
        let n2 = lastSnap()["n"] as? Int ?? 0
        let t2 = tapRect(ask()["snap"] as? [Double])
        let up2 = until(15) { let x = ims(); return x.count == 2 && x.allSatisfy { ($0["st"] as? String) == "ok" && (($0["probe"] as? [String: Any])?["w"] as? Int ?? 0) > 0 } }
        settle(0.5)
        shotPNG("snap-thumb-closed-\(o).png")
        let ls2 = lastSnap(), m2 = (ls2["file"] as? String).flatMap { measure(outDir.appendingPathComponent($0)) }
        step("draft closed: one tap adds a second thumbnail from the saved drawing",
             t2 && up2 && (ls2["n"] as? Int ?? 0) == n2 + 1 && (ls2["ok"] as? Bool) == true && (ls2["mode"] as? String) == "local"
                && m2 != nil && m2!.2 > 0.003 && m2!.0 == (m1?.0 ?? -1) && m2!.1 == (m1?.1 ?? -2),
             "tapped=\(t2) uploaded=\(up2) snap=\(ls2.filter { $0.key != "rect" }) measured=\(m2.map { "\($0.0)x\($0.1) nonWhite \(String(format: "%.4f", $0.2))" } ?? "nil") first=\(m1.map { "\($0.0)x\($0.1)" } ?? "nil") (screenshot snap-thumb-closed-\(o).png)")

        app.terminate()
        let pass = !steps.isEmpty && steps.allSatisfy { ($0["ok"] as? Bool) == true }
        if let d = try? JSONSerialization.data(withJSONObject: ["pass": pass, "steps": steps], options: [.prettyPrinted, .sortedKeys]) {
            try? d.write(to: outDir.appendingPathComponent("snaptest.json"))
        }
        XCUIDevice.shared.orientation = .portrait
    }

    // MARK: - 1.10 按纸面范围导出（snap 的 rect / scale）

    /// 横屏一遍，每一步只做一次、不重试。消息走真的消息桥：App 在网页里执行 webkit.messageHandlers.b2ink.postMessage(…)（测试命令 post），
    /// 回复按 req 认：App 记的（状态文件 native.snap，图另存 snaprect-landscape.snap-<n>.jpg）和网页收到的（web.sr）都对。
    /// 写 2 笔（真拖动）→ 按 rect 导：box = rect、大小 = rect × scale、图里的墨正好在那一笔的位置（用笔画首尾点和外框核，两个不同的 rect / scale 量到同一处）；
    /// 不给 scale 按 1.9 的算法；空白处回 empty；不给 rect 和 1.9 一样（全部笔迹 + 40、最长边 2000、最多 3 倍）；坏 rect、没 id 回 error；
    /// 导出不动笔迹和取景窗；挪到 5000 外再写一笔：不给 rect 回 part = true、只取看得见的那块，给 rect 一张图两头都有墨、按 max 缩到 2500；收起后按 rect 导读本机存的那份。
    /// 结果写 snaprecttest.json（ci/check_selftest.py 按名单核对）。
    func testSnapRect() {
        _ = http("_online"); _ = http("_nodrafts")
        let s = InkSession("snaprect-landscape", out: outDir, server: server, ori: .landscapeLeft, tag: "SNAPRECT")
        s.launch(); s.cmd("resetall"); s.app.terminate(); s.launch()
        _ = s.app.webViews.firstMatch.waitForExistence(timeout: 10)
        let fl = s.web()["flags"] as? [String: Any] ?? [:]
        s.step("flags snapRect and ghostFix set by the App", (fl["snapRect"] as? Bool) == true && (fl["ghostFix"] as? Bool) == true, "flags=\(fl)")

        let tg = s.tapToggle()
        let opened = s.until(3) { s.isOpen() }
        s.settle(0.8)
        s.step("open draft (one tap)", tg && opened, "tapped=\(tg) open=\(s.isOpen())")
        s.cmd("finger on")
        let (W, H) = s.wh()
        let qid = s.native()["id"] as? String ?? ""   // 草稿纸的键（网页发 snap 时带的那个 id）
        s.write("write stroke A", (W * 0.15, H * 0.30), (W * 0.30, H * 0.40))
        s.write("write stroke B", (W * 0.55, H * 0.55), (W * 0.72, H * 0.68))
        s.settle(1.5)
        let pb = s.native()["pb"] as? [[Double]] ?? [], all = s.native()["paperBounds"] as? [Double] ?? []
        let ends = s.paperEnds()
        let prints0 = s.native()["prints"] as? [String] ?? [], view0 = s.native()["view"] as? [Double] ?? []
        guard pb.count == 2, pb.allSatisfy({ $0.count == 4 }), all.count == 4, ends.count == 2 else {
            s.step("rect around stroke A, scale 2: ok, box = rect, size = rect x 2, bounds = page, part false", false, "no stroke bounds pb=\(pb) all=\(all)")
            s.finish(outDir.appendingPathComponent("snaprecttest.json")); return
        }
        let A = pb[0], B = pb[1]
        func near(_ a: [Double]?, _ b: [Double], _ eps: Double = 1e-6) -> Bool { guard let a = a, a.count == b.count else { return false }; return zip(a, b).allSatisfy { abs($0 - $1) <= eps } }
        func px(_ len: Double, _ sc: Double) -> Int { Int((len * sc).rounded()) }
        /// 一张图里深色像素的外框换成纸面坐标（按回复的 box 和 w、h）
        func inkPaper(_ snap: [String: Any]) -> [Double]? {
            guard let f = snap["file"] as? String, let m = InkSession.measureInk(outDir.appendingPathComponent(f)), let ib = m.box,
                  let bx = snap["box"] as? [Double], bx.count == 4, m.w > 0, m.h > 0 else { return nil }
            let kx = (bx[2] - bx[0]) / Double(m.w), ky = (bx[3] - bx[1]) / Double(m.h)
            return [bx[0] + Double(ib[0]) * kx, bx[1] + Double(ib[1]) * ky, bx[0] + Double(ib[2] + 1) * kx, bx[1] + Double(ib[3] + 1) * ky]
        }
        func inside(_ p: [Double], _ r: [Double], _ pad: Double) -> Bool { p[0] >= r[0] - pad && p[1] >= r[1] - pad && p[0] <= r[2] + pad && p[1] <= r[3] + pad }
        func boxIn(_ a: [Double], _ r: [Double], _ pad: Double) -> Bool { a[0] >= r[0] - pad && a[1] >= r[1] - pad && a[2] <= r[2] + pad && a[3] <= r[3] + pad }
        func sum(_ x: [String: Any]) -> String { "\(x.filter { !["rect", "at", "file"].contains($0.key) })" }

        // ---- 只框住 A，scale 2 ----
        let rA = [A[0] - 30, A[1] - 30, A[2] + 30, A[3] + 30]
        let r1 = s.snap(9101, ["rect": rA, "scale": 2, "max": 2500])
        let ok1a = (r1["ok"] as? Bool) == true && near(r1["box"] as? [Double], rA) && near(r1["bounds"] as? [Double], all)
        let ok1b = (r1["part"] as? Bool) == false && near([r1["replyScale"] as? Double ?? -1], [2]) && (r1["mode"] as? String) == "open"
        let ok1c = (r1["w"] as? Int) == px(rA[2] - rA[0], 2) && (r1["h"] as? Int) == px(rA[3] - rA[1], 2)
        let ok1 = ok1a && ok1b && ok1c
        s.step("rect around stroke A, scale 2: ok, box = rect, size = rect x 2, bounds = page, part false", ok1,
               "rect=\(rA) want \(px(rA[2] - rA[0], 2))x\(px(rA[3] - rA[1], 2)) all=\(all) got \(sum(r1))")
        let ink1 = inkPaper(r1)
        let m1 = (r1["file"] as? String).flatMap { InkSession.measureInk(outDir.appendingPathComponent($0)) }
        let endsIn = ink1.map { ib in inside(ends[0].a, ib, 3) && inside(ends[0].b, ib, 3) } ?? false
        let inkInA = ink1.map { boxIn($0, A, 2) } ?? false
        var imgOK1 = false
        if let m = m1 { imgOK1 = m.w == (r1["w"] as? Int ?? -1) && m.h == (r1["h"] as? Int ?? -1) }
        s.step("rect A image: ink where stroke A is (endpoints inside the ink box, ink inside its outline)",
               imgOK1 && endsIn && inkInA,
               "jpeg \(m1.map { "\($0.w)x\($0.h) nonWhite \(String(format: "%.4f", $0.nonWhite))" } ?? "nil") ink(paper)=\(ink1.map { $0.map { Int($0.rounded()) } } ?? []) stroke A outline=\(A.map { Int($0.rounded()) }) ends=\(ends[0])")
        // 同一笔，换一个 rect（偏一边、留边不一样）和 scale：量到的墨在纸面上同一处
        let rA2 = [A[0] - 50, A[1] - 80, A[2] + 10, A[3] + 40]
        let r1b = s.snap(9102, ["rect": rA2, "scale": 1.5, "max": 2500])
        let ink1b = inkPaper(r1b)
        var same = false
        if let a = ink1, let b = ink1b { same = zip(a, b).allSatisfy { abs($0 - $1) <= 2 } }
        let ok1d = (r1b["ok"] as? Bool) == true && near(r1b["box"] as? [Double], rA2)
        s.step("same stroke through another rect and scale lands on the same paper spot", ok1d && same,
               "first \(ink1.map { $0.map { String(format: "%.1f", $0) } } ?? []) second \(ink1b.map { $0.map { String(format: "%.1f", $0) } } ?? []) (tolerance 2 paper units: 1 pixel at scale 1.5 and 2 plus antialiasing) got \(sum(r1b))")

        // ---- 只框住 B，不给 scale：按 1.9 的算法 min(max / 最长边, 3)，max 不给 = 2000 ----
        let rB = [B[0] - 25, B[1] - 25, B[2] + 25, B[3] + 25]
        let sideB = max(rB[2] - rB[0], rB[3] - rB[1]), sB = min(2000 / sideB, 3)
        let r2 = s.snap(9103, ["rect": rB])
        let ink2 = inkPaper(r2)
        let ok2a = (r2["ok"] as? Bool) == true && near(r2["box"] as? [Double], rB) && near([r2["replyScale"] as? Double ?? -1], [sB], 1e-9)
        let ok2b = (r2["w"] as? Int) == px(rB[2] - rB[0], sB) && (r2["h"] as? Int) == px(rB[3] - rB[1], sB)
        let ok2c = ink2.map { inside(ends[1].a, $0, 3) && inside(ends[1].b, $0, 3) } ?? false
        s.step("rect around stroke B, no scale: 1.9 scale rule, box = rect", ok2a && ok2b && ok2c,
               "want scale \(sB) \(px(rB[2] - rB[0], sB))x\(px(rB[3] - rB[1], sB)) ink(paper)=\(ink2.map { $0.map { Int($0.rounded()) } } ?? []) ends=\(ends[1]) got \(sum(r2))")

        // ---- 空白处（所有笔迹下面）：empty ----
        let n3 = s.lastSnap()["n"] as? Int ?? 0
        let rE = [all[0], all[3] + 100, all[2], all[3] + 400]
        let r3 = s.snap(9104, ["rect": rE, "scale": 2])
        let ok3a = (r3["ok"] as? Bool) == false && (r3["why"] as? String) == "empty" && r3["box"] is NSNull
        let ok3b = near(r3["bounds"] as? [Double], all) && r3["file"] == nil && (r3["n"] as? Int ?? 0) == n3 + 1
        s.step("rect over blank paper: why empty, box null, bounds = page", ok3a && ok3b,
               "rect=\(rE) got \(sum(r3))")

        // ---- 不给 rect：和 1.9 一样 ----
        let rAll = [all[0] - 40, all[1] - 40, all[2] + 40, all[3] + 40]
        let sideAll = max(rAll[2] - rAll[0], rAll[3] - rAll[1]), sAll = min(2000 / sideAll, 3)
        let r4 = s.snap(9105, [:])
        let w4 = r4["w"] as? Int ?? -9, h4 = r4["h"] as? Int ?? -9
        // 1.9 的取法在画布内容坐标（纸面 + 50000）里算宽高，测试在纸面坐标里算：只差浮点末位，取整后最多差 1 像素
        let ok4a = (r4["ok"] as? Bool) == true && near(r4["box"] as? [Double], rAll, 1e-6) && near(r4["bounds"] as? [Double], all)
        let ok4b = (r4["part"] as? Bool) == false && (r4["mode"] as? String) == "open" && max(w4, h4) <= 2000
        let ok4c = abs(w4 - px(rAll[2] - rAll[0], sAll)) <= 1 && abs(h4 - px(rAll[3] - rAll[1], sAll)) <= 1
        s.step("no rect: same as 1.9 (strokes + 40, max 2000, up to 3x), plus box / bounds / part false", ok4a && ok4b && ok4c,
               "want box \(rAll) scale \(sAll) \(px(rAll[2] - rAll[0], sAll))x\(px(rAll[3] - rAll[1], sAll)) got \(sum(r4))")
        let sr = s.web()["sr"] as? [[String: Any]] ?? []
        func page(_ req: Int) -> [String: Any] { sr.last { ($0["req"] as? Int) == req } ?? [:] }
        let p4 = page(9105), p1 = page(9101), p3 = page(9104)
        let pg4a = (p4["ok"] as? Bool) == true && (p4["id"] as? String) == qid && !qid.isEmpty
        let pg4b = (p4["dataHead"] as? String) == "data:image/jpeg;base64," && (p4["dataLen"] as? Int ?? 0) > 100
        let pg4c = (p4["w"] as? Int) == w4 && (p4["h"] as? Int) == h4
        let pg4d = near(p4["box"] as? [Double], rAll, 1e-6) && near(p4["bounds"] as? [Double], all)
        let pg4e = (p4["part"] as? Bool) == false && p4["scale"] is Double
        let pg1 = near(p1["box"] as? [Double], rA) && (p1["part"] as? Bool) == false
        let pg3a = (p3["ok"] as? Bool) == false && (p3["why"] as? String) == "empty" && p3["box"] is NSNull
        let pg3b = near(p3["bounds"] as? [Double], all) && (p3["dataLen"] as? Int) == -1
        let pageOK = pg4a && pg4b && pg4c && pg4d && pg4e && pg1 && pg3a && pg3b
        s.step("page receives the new fields (box, bounds, part, scale) with the old ones", pageOK, "page got req 9105 \(p4) / 9101 \(p1) / 9104 \(p3)")

        // ---- 坏 rect、没 id：error，不出图 ----
        var bad: [String] = []
        let badRects: [[String: Any]] = [["rect": [10, 10, 5, 20] as [Any]], ["rect": [1, 2, 3] as [Any]], ["rect": ["a", 0, 10, 10] as [Any]], ["rect": [true, 0, 10, 10] as [Any]]]
        for (i, m) in badRects.enumerated() {
            let r = s.snap(9110 + i, m)
            let e1 = (r["ok"] as? Bool) == false && (r["why"] as? String) == "error" && (r["err"] as? String) == "rect"
            let e2 = r["box"] is NSNull && r["bounds"] is NSNull && r["file"] == nil
            if !(e1 && e2) { bad.append("\(m): \(sum(r))") }
        }
        let rN = s.snap(9119, ["rect": rA], noId: true)
        let eN = (rN["ok"] as? Bool) == false && (rN["why"] as? String) == "error" && (rN["err"] as? String) == "id"
        if !(eN && rN["file"] == nil) { bad.append("no id: \(sum(rN))") }
        s.step("bad rects and missing id: why error, err rect / id, no image", bad.isEmpty, bad.isEmpty ? "5 requests all answered error" : bad.joined(separator: " | "))

        let prints1 = s.native()["prints"] as? [String] ?? [], view1 = s.native()["view"] as? [Double] ?? []
        s.step("rect snaps leave strokes and view untouched", prints1 == prints0 && view1 == view0 && s.isOpen(), "count \(prints0.count)->\(prints1.count) view \(view0)->\(view1)")

        // ---- 挪到纸面 5000 外再写一笔：全部笔迹超过 3000 宽 ----
        s.post(["k": "zoomTo", "x": -5000, "y": 0, "z": 1])
        let moved = s.until(3) { abs(((s.native()["view"] as? [Double])?.first ?? 0) + 5000) < 0.5 }
        s.write("write far stroke C (5000 to the right)", (W * 0.30, H * 0.25), (W * 0.48, H * 0.35), extra: "view moved=\(moved) \(s.native()["view"] ?? "nil")")
        s.settle(1.5)
        let pbC = s.native()["pb"] as? [[Double]] ?? [], allC = s.native()["paperBounds"] as? [Double] ?? [], v = s.native()["view"] as? [Double] ?? []
        if pbC.count == 3, allC.count == 4, v.count == 3, moved {
            let C = pbC[2], vis = [-v[0] / v[2], -v[1] / v[2], (W - v[0]) / v[2], (H - v[1]) / v[2]]
            let r5 = s.snap(9120, ["max": 2500])
            let b5 = r5["box"] as? [Double] ?? []
            let ok5a = allC[2] - allC[0] > 3000 && (r5["ok"] as? Bool) == true && (r5["part"] as? Bool) == true
            let ok5b = b5.count == 4 && boxIn(b5, vis, 0.5) && boxIn(C, b5, 0.5)
            let ok5c = near(r5["bounds"] as? [Double], allC)
            s.step("no rect, strokes wider than 3000: part true, box inside the visible window", ok5a && ok5b && ok5c,
                   "all=\(allC.map { Int($0) }) visible=\(vis.map { Int($0) }) C=\(C.map { Int($0) }) got \(sum(r5))")
            let rW = [allC[0] - 20, allC[1] - 20, allC[2] + 20, allC[3] + 20]
            let sideW = max(rW[2] - rW[0], rW[3] - rW[1])
            let r6 = s.snap(9121, ["rect": rW, "scale": 3, "max": 2500])
            let ink6 = inkPaper(r6)
            let ok6a = (r6["ok"] as? Bool) == true && near(r6["box"] as? [Double], rW) && (r6["part"] as? Bool) == false
            let ok6b = max(r6["w"] as? Int ?? 0, r6["h"] as? Int ?? 0) == 2500 && near([r6["replyScale"] as? Double ?? -1], [2500 / sideW], 1e-9)
            let ok6c = ink6.map { $0[0] < A[2] && $0[2] > C[0] } ?? false
            s.step("rect over all strokes, scale 3: capped at max 2500, box = rect, part false, both ends inked", ok6a && ok6b && ok6c,
                   "rect=\(rW.map { Int($0) }) want scale \(2500 / sideW) ink(paper)=\(ink6.map { $0.map { Int($0) } } ?? []) A=\(A.map { Int($0) }) C=\(C.map { Int($0) }) got \(sum(r6))")
        } else {
            s.step("no rect, strokes wider than 3000: part true, box inside the visible window", false, "far stroke not written: pb=\(pbC.count) all=\(allC) view=\(v) moved=\(moved)")
            s.step("rect over all strokes, scale 3: capped at max 2500, box = rect, part false, both ends inked", false, "skipped")
        }

        // ---- 收起后按 rect 导：读本机存的那份 ----
        let tc = s.tapToggle()
        let closed = s.until(3) { (s.web()["open"] as? Bool) == false && (s.native()["open"] as? Bool) == false }
        s.settle(1.0)
        s.step("close draft (one tap)", tc && closed, "tapped=\(tc) closed=\(closed)")
        let r7 = s.snap(9130, ["id": qid, "rect": rA, "scale": 2, "max": 2500])   // 收起后 App 这边题号已置空：id 照网页的做法带上这张纸的键
        let ink7 = inkPaper(r7)
        let ok7a = (r7["ok"] as? Bool) == true && (r7["mode"] as? String) == "local" && near(r7["box"] as? [Double], rA)
        let ok7b = (r7["w"] as? Int) == (r1["w"] as? Int) && (r7["h"] as? Int) == (r1["h"] as? Int)
        var ok7c = false
        if let a = ink7, let b = ink1 { ok7c = zip(a, b).allSatisfy { abs($0 - $1) <= 1 } }
        s.step("closed draft: rect snap reads the saved drawing, same image as when open", ok7a && ok7b && ok7c,
               "open ink \(ink1.map { $0.map { String(format: "%.1f", $0) } } ?? []) closed ink \(ink7.map { $0.map { String(format: "%.1f", $0) } } ?? []) got \(sum(r7))")
        s.finish(outDir.appendingPathComponent("snaprecttest.json"))
    }

    // MARK: - 1.10 换纸残影（ghostFix）

    /// 横屏一遍（电脑上一份旧 v2 草稿都没有，纸上只有 App 的新笔迹；网页 v22 那套"放大 5% 再推回"关掉，只看 App 换画布）。
    /// 换题全走真点（收起按钮、题号、抽屉里的题、打开按钮），每个动作只做一次。
    /// 什么时候换画布（按 InkLayer 的规则推）：打开那一拍（收着时网页把 id 和 open 放在同一条 state 里发来），load() 同步把画布设成空（藏着时换过笔迹），
    /// 读盘是异步的、露出以后才读进来；这时"这块画布有过笔迹"才换。所以：
    ///   两道题的白纸来回开：画布从没有过笔迹，不换（第 1 块）；
    ///   2009-01 写 4 笔 → 换到 2009-02：换（第 2 块），2009-02 那块屏幕和它自己的白纸逐像素一样；
    ///   换回 2009-01：第 2 块只显示过空纸，不换，4 笔是露出以后读进来的（逐笔一样）；在这块换出来的画布上写字、点橡皮 / 笔、撤销照常；
    ///   收起再开同一页：收起时题号置空，再开时这块显示过 4 笔：换（第 3 块），笔迹不丢。
    /// 整段日志里正好换了 2 次、没有一行 ghost suspect；换过画布以后没有系统编辑菜单的交互。
    /// 模拟器里不一定复现得出 1.9 的残影，这一段至少保证：该换的时候换了、不该换的不换、换画布不丢笔迹、不坏手势和撤销、换完纸上确实是空的。结果写 ghosttest.json。
    func testGhost() {
        _ = http("_online"); _ = http("_nodrafts")
        let s = InkSession("ghosttest-landscape", out: outDir, server: server, ori: .landscapeLeft, tag: "GHOST")
        s.launch(); s.cmd("resetall"); s.app.terminate(); s.launch()
        _ = s.app.webViews.firstMatch.waitForExistence(timeout: 10)
        s.cmd("nudgeoff")   // localStorage b2inkNudge = '0'：网页不推缩放
        let (W, H) = s.wh()
        let zone = [W * 0.10, H * 0.22, W * 0.50, H * 0.60]   // 写字、比像素的那块 [x0, y0, x1, y1]（屏幕左中，避开右边的工具条、右上的开关、底下的提示条）
        // pixelDiff 的 skip 是 [x, y, 宽, 高]：zone 外面四条全跳过，只比 zone 里面
        let skip: [[Double]] = [[-1, -1, W + 2, zone[1] + 1], [-1, zone[3], W + 2, H + 2], [-1, -1, zone[0] + 1, H + 2], [zone[2], -1, W + 2, H + 2]]
        let winF = s.app.windows.firstMatch.frame, scrW = Double(XCUIApplication(bundleIdentifier: "com.apple.springboard").frame.width)
        /// 纸上面的弹层、提示条都收了（toast 收起有淡出：再等 0.6 秒）
        func quiet() -> Bool { let q = s.until(5) { (s.web()["aboveOn"] as? [String] ?? ["?"]).isEmpty }; s.settle(0.6); return q }
        func renewLines() -> Int { s.logLines().filter { $0.contains("ghost guard: canvas renewed") }.count }
        func ghost() -> [String: Any] { s.native()["ghost"] as? [String: Any] ?? [:] }
        func serial() -> Int { s.native()["canvasN"] as? Int ?? -1 }
        func prints() -> [String] { s.native()["prints"] as? [String] ?? [] }
        func v2() -> Int { s.web()["v2"] as? Int ?? -1 }
        func onId(_ id: String) -> Bool { s.isOpen() && (s.native()["id"] as? String) == id }
        func noMenus() -> Bool { (s.native()["editMenus"] as? Int) == 0 && (s.native()["canvasInHost"] as? Bool) == true }
        func notRenewed(_ g: [String: Any], _ id: String) -> Bool {
            let r = (g["renewed"] as? Bool) == false, nd = (g["need"] as? Bool) == false
            return r && nd && (g["id"] as? String) == id
        }
        func renewed(_ g: [String: Any], _ id: String) -> Bool {
            let r = (g["renewed"] as? Bool) == true, nd = (g["need"] as? Bool) == true
            return r && nd && (g["id"] as? String) == id
        }

        // ---- 两道题的白纸各一张（画布从没有过笔迹：不换） ----
        let n0 = serial()
        let tg = s.tapToggle()
        let opened = s.until(3) { onId("2009-01") }
        s.settle(1.0)
        let q0 = quiet()
        let blank1 = s.shot()
        try? blank1.write(to: outDir.appendingPathComponent("ghost-blank-2009-01.png"))
        let ok1a = tg && opened && q0 && s.count() == 0 && v2() == 0
        let ok1b = notRenewed(ghost(), "2009-01") && serial() == n0 && n0 >= 1
        s.step("open 2009-01 (one tap): blank paper, canvas not renewed", ok1a && ok1b,
               "tapped=\(tg) open=\(opened) quiet=\(q0) count=\(s.count()) v2=\(v2()) ghost=\(ghost()) canvas #\(n0)->#\(serial())")
        let sw0 = s.switchTo("b", "2009-02")
        let on0 = s.until(3) { onId("2009-02") }
        s.settle(1.0)
        let qb = quiet()
        let blank2 = s.shot()
        try? blank2.write(to: outDir.appendingPathComponent("ghost-blank-2009-02.png"))
        let ok2a = on0 && qb && !sw0.contains("WRONG") && s.count() == 0 && v2() == 0
        let ok2b = notRenewed(ghost(), "2009-02") && serial() == n0
        s.step("switch to 2009-02 by real taps: blank paper, canvas not renewed (it never showed ink)", ok2a && ok2b,
               "\(sw0) quiet=\(qb) count=\(s.count()) ghost=\(ghost()) canvas #\(serial())")
        let sw1 = s.switchTo("a", "2009-01")
        let on1 = s.until(3) { onId("2009-01") }
        s.settle(1.0)
        let ok3a = on1 && !sw1.contains("WRONG") && s.count() == 0
        let ok3b = notRenewed(ghost(), "2009-01") && serial() == n0
        s.step("switch back to blank 2009-01: canvas not renewed", ok3a && ok3b, "\(sw1) count=\(s.count()) ghost=\(ghost()) canvas #\(serial())")

        // ---- 2009-01 写 4 笔 ----
        s.cmd("finger on")
        let x0 = W * 0.13, x1 = W * 0.47
        let lines: [((Double, Double), (Double, Double))] = [((x0, H * 0.28), (x1, H * 0.30)), ((x0, H * 0.38), (x1, H * 0.40)),
                                                            ((x0, H * 0.48), (x1, H * 0.50)), ((x0, H * 0.25), (W * 0.45, H * 0.57))]
        var wrote = 0
        for (a, b) in lines {
            let c = s.count(); s.drag(a, b); if s.until(2, { s.count() == c + 1 }) { wrote += 1 }
        }
        s.settle(1.5)
        let printsA = prints()
        s.step("write 4 strokes on 2009-01", wrote == 4 && s.count() == 4 && printsA.count == 4, "wrote \(wrote) count=\(s.count())")
        let shot1 = s.shot()
        try? shot1.write(to: outDir.appendingPathComponent("ghost-ink-2009-01.png"))
        let seen = pixelDiff(blank1, shot1, W, skip, win: winF, scrW: scrW, save: outDir.appendingPathComponent("ghost-ink-diff.png"))
        s.step("pixel check sees the strokes (zone differs from blank 2009-01)", seen.big > 500, ">8 levels: \(seen.big) px box(app pt)=\(seen.bigBox) in zone \(zone.map { Int($0) })")

        // ---- 收起 → 换到 2009-02 → 打开：这块画布显示过 4 笔，换新画布，纸上是空的 ----
        let rl0 = renewLines()
        let sw = s.switchTo("b", "2009-02")
        let onB = s.until(3) { onId("2009-02") }
        s.settle(1.0)
        let q2 = quiet()
        s.step("close, switch to 2009-02 by real taps, open: id 2009-02, 0 strokes", onB && !sw.contains("WRONG") && s.count() == 0 && v2() == 0,
               "\(sw) count=\(s.count()) v2=\(v2())")
        let g1 = ghost(), n1 = serial()
        let ok7a = renewed(g1, "2009-02") && n1 == n0 + 1 && renewLines() == rl0 + 1
        let ok7b = noMenus()
        s.step("canvas renewed before it was shown (ghost guard logged), no edit menu on it", ok7a && ok7b,
               "ghost=\(g1) canvas #\(n0)->#\(n1) inHost=\(s.native()["canvasInHost"] ?? "nil") editMenus=\(s.native()["editMenus"] ?? "nil") renew lines \(rl0)->\(renewLines())")
        let shot2 = s.shot()
        try? shot2.write(to: outDir.appendingPathComponent("ghost-after-switch.png"))
        let g = pixelDiff(blank2, shot2, W, skip, win: winF, scrW: scrW, save: outDir.appendingPathComponent("ghost-diff.png"))
        s.step("no ghost: zone where 2009-01's strokes were matches blank 2009-02", q2 && g.big == 0,
               "quiet=\(q2) >8 levels: \(g.big) px box(app pt)=\(g.bigBox); 1-8 levels: \(g.small) px max=\(g.smallMax) (diff image ghost-diff.png; screenshots ghost-blank-2009-02.png / ghost-after-switch.png)")

        // ---- 换回 2009-01：新画布只显示过空纸，不换；4 笔露出以后读进来，逐笔一样、取景窗对得上 ----
        let sw2 = s.switchTo("a", "2009-01")
        let onA = s.until(3) { onId("2009-01") && s.count() == 4 }
        s.settle(1.0)
        let g2 = ghost(), n2 = serial()
        let nv = s.native()["view"] as? [Double] ?? [], wv = s.web()["V"] as? [Double] ?? []
        var follows = nv.count == 3 && wv.count == 3
        if follows { follows = abs(nv[0] - wv[0]) < 1.5 && abs(nv[1] - wv[1]) < 1.5 && abs(nv[2] - wv[2]) < 0.002 }
        let ok9a = onA && !sw2.contains("WRONG") && prints() == printsA
        let ok9b = notRenewed(g2, "2009-01") && n2 == n1 && follows
        s.step("switch back to 2009-01: not renewed (new canvas only showed blank paper), same strokes point by point, view follows canvas", ok9a && ok9b,
               "\(sw2) count=\(s.count()) ghost=\(g2) canvas #\(n1)->#\(n2) native view \(nv) web V \(wv)")

        // ---- 换出来的那块画布上写字、换工具、撤销 ----
        s.write("renewed canvas: write a stroke", (W * 0.15, H * 0.70), (W * 0.40, H * 0.72))
        func wbtn(_ k: String) -> [Double]? { (s.web()["btn"] as? [String: Any])?[k] as? [Double] }
        func tool() -> String { s.native()["tool"] as? String ?? "?" }
        let te = s.tapRect(wbtn("eraser")), toE = s.until(2) { tool().hasPrefix("eraser") }
        let tp = s.tapRect(wbtn("pen")), toP = s.until(2) { tool().hasPrefix("ink") }
        s.step("renewed canvas: toolbar eraser then pen", te && toE && tp && toP && s.count() == 5,
               "eraser tapped=\(te) applied=\(toE) pen tapped=\(tp) applied=\(toP) tool=\(tool()) count=\(s.count())")
        let tu = s.tapRect(wbtn("undo")), undone = s.until(2) { s.count() == 4 }
        s.settle(1.0)
        s.step("renewed canvas: toolbar undo removes that stroke", tu && undone && prints() == printsA, "tapped=\(tu) count=\(s.count())")

        // ---- 收起再开同一页：收起时题号置空、画布清空；这块显示过 4 笔，再开时换（第 3 块）；笔迹不丢 ----
        let c1 = s.tapToggle(); let cl = s.until(3) { (s.web()["open"] as? Bool) == false && (s.native()["open"] as? Bool) == false }
        s.settle(1.0)
        let c2 = s.tapToggle(); let op2 = s.until(3) { s.isOpen() && s.count() == 4 }
        s.settle(1.0)
        let g3 = ghost(), n3 = serial()
        let ok13a = c1 && cl && c2 && op2 && prints() == printsA
        let ok13b = renewed(g3, "2009-01") && n3 == n2 + 1 && noMenus()
        s.step("close and reopen same paper: renewed, strokes kept, no edit menu", ok13a && ok13b,
               "close=\(c1)/\(cl) open=\(c2)/\(op2) ghost=\(g3) canvas #\(n2)->#\(n3) editMenus=\(s.native()["editMenus"] ?? "nil") count=\(s.count())")
        let sus = s.logLines().filter { $0.contains("ghost suspect") }
        s.step("ink log: renewed exactly 2 times, no 'ghost suspect' line", sus.isEmpty && renewLines() == 2,
               "suspect lines=\(sus.prefix(3)) renewed lines=\(renewLines())")
        s.finish(outDir.appendingPathComponent("ghosttest.json"))
    }

    // MARK: - 1.11 防手掌（① 被取消的手指带走的纸放回、② 关惯性、③ 落笔首点跳变）

    /// 横屏一遍（main 那台，只跑这一遍），每个动作只做一次、不重试。示例页的 draft.js 不带 palm 字段：App 按"没有这个字段 = 全开"；开关用测试命令 palm 切。
    /// ② A/B：先关掉 ② 快甩一下，证明模拟器真的会滑（≥ 30 点，不成立这一步就红，后面那步才有意义）；再开着反方向甩一下，纸停在抬手处（±2 点）。
    /// ①：和 testInk 最后一步同一套主动造取消（按下那一刻请宿主机把"设置" App 开到前台）：手指拖纸 150 点后按住，系统收走这一下 →
    ///    纸回到拖之前（±1 点、缩放 ±0.001），网页旧稿跟着。宿主机开设置要 3–12 秒（testInk 那一步的实测），真机的取消在 7–390 毫秒，
    ///    所以这一步之前用测试命令把 ① 的时限从 0.25 秒临时放到 30 秒（改的是造场景的条件，断言一条没放松），做完改回。
    /// ③：测试命令 jump 造一笔首点跳变的笔画，直接给画布换上，再显式走一次和系统交笔同一个入口（系统自己回调了没有只记不判）：
    ///    每次造跳变笔之前先用手指书写真写一笔、确认撤销是亮的（不然"修完撤销栈清空"怎么都成立）；
    ///    修头 / 整笔删、撤销栈清空；之后正常写一笔、点撤销照常；关掉 ③ 再造同样一笔不修。整段日志里 jump trim / jump drop 正好 2 行。
    /// 结果写 palmtest.json（ci/check_selftest.py 按名单核对）。
    func testPalm() {
        _ = http("_online"); _ = http("_nodrafts")
        let s = InkSession("palmtest-landscape", out: outDir, server: server, ori: .landscapeLeft, tag: "PALM")
        s.launch(); s.cmd("resetall"); s.app.terminate(); s.launch()
        _ = s.app.webViews.firstMatch.waitForExistence(timeout: 10)
        s.cmd("nudgeoff")   // 和 testGhost 一样：网页不推缩放（这里要比取景窗，不能有网页自己挪的）
        func nv() -> [Double] { s.native()["view"] as? [Double] ?? [] }
        func cfg() -> [String: Any] { s.native()["palm"] as? [String: Any] ?? [:] }
        func fling() -> [String: Any] { s.native()["lastFling"] as? [String: Any] ?? [:] }
        func jl() -> Int { s.native()["jumpLines"] as? Int ?? -1 }
        func jt() -> [String: Any] { s.native()["jumpTest"] as? [String: Any] ?? [:] }
        func canUndo() -> Bool { (s.native()["canUndo"] as? Bool) == true }
        func lastStroke() -> [Double] { (s.native()["strokes"] as? [[Double]])?.last ?? [] }
        func wbtn(_ k: String) -> [Double]? { (s.web()["btn"] as? [String: Any])?[k] as? [Double] }
        func dist(_ a: [Double], _ b: [Double]) -> Double {
            guard a.count >= 2, b.count >= 2 else { return 9999 }
            return hypot(a[0] - b[0], a[1] - b[1])
        }
        func jumpLog() -> [String] { s.logLines().filter { $0.contains("jump trim:") || $0.contains("jump drop:") } }

        let tg = s.tapToggle()
        let opened = s.until(3) { s.isOpen() }
        s.settle(0.8)
        let c0 = cfg()
        // 示例页的 draft.js 现在不带 palm 字段（src=default）；以后同步了网页、带上全开的字段（src=web）也算对：两种都要全开
        let src0 = c0["src"] as? String ?? "?"
        let onB = (c0["back"] as? Bool) == true, onF = (c0["fling"] as? Bool) == true, onT = (c0["trim"] as? Bool) == true
        let srcOK = src0 == "default" || src0 == "web"
        let age0 = c0["age"] as? Double ?? -1
        let ageOK = src0 == "web" || abs(age0 - 0.25) < 1e-9   // 没有 palm 字段：① 的时限默认 0.25 秒
        let allOn = onB && onF && onT && srcOK && ageOK
        let cfgLogged = s.logLines().contains { $0.contains("palm cfg back=1 fling=1 trim=1 src=\(src0)") }
        let pencilOnly = (s.native()["policy"] as? String) == "pencilOnly"
        s.step("open draft (one tap): back, fling, trim all on (page palm field absent or all on), logged", tg && opened && allOn && cfgLogged && pencilOnly,
               "tapped=\(tg) open=\(opened) palm=\(c0) logged=\(cfgLogged) policy=\(s.native()["policy"] ?? "nil")")

        // ---- ② 关惯性：先关掉甩一下（证明会滑），再开着反方向甩一下（停在抬手处） ----
        let (W, H) = s.wh()
        func flick(_ a: (Double, Double), _ b: (Double, Double)) {
            s.at(a.0, a.1).press(forDuration: 0.05, thenDragTo: s.at(b.0, b.1), withVelocity: XCUIGestureVelocity(3000), thenHoldForDuration: 0)
        }
        s.cmd("palm fling off")
        let w1 = fling()["wall"] as? Int ?? 0
        flick((W * 0.45, H * 0.55), (W * 0.15, H * 0.55))
        s.settle(3.0)
        let f1 = fling(), lift1 = f1["viewAtLift"] as? [Double] ?? [], end1 = nv()
        let coast1 = f1["coast"] as? Double ?? 0, slid1 = dist(end1, lift1)
        let fresh1 = (f1["wall"] as? Int ?? 0) > w1
        let shapes1 = lift1.count == 3 && end1.count == 3
        s.step("fling off: a fast flick coasts on (simulator makes inertia)", shapes1 && fresh1 && (f1["stopped"] as? Bool) == false && coast1 >= 30 && slid1 >= 30,
               "fresh=\(fresh1) stopped=\(f1["stopped"] ?? "nil") coast=\(Int(coast1)) slid after lift=\(Int(slid1)) lift=\(lift1.map { Int($0) }) end=\(end1.map { Int($0) })")
        s.cmd("palm fling on")
        let w2 = fling()["wall"] as? Int ?? 0
        flick((W * 0.15, H * 0.55), (W * 0.45, H * 0.55))
        s.settle(3.0)
        let f2 = fling(), lift2 = f2["viewAtLift"] as? [Double] ?? [], end2 = nv()
        let coast2 = f2["coast"] as? Double ?? 0, slid2 = dist(end2, lift2)
        let fresh2 = (f2["wall"] as? Int ?? 0) > w2
        let flingLine = s.logLines().contains { $0.contains("fling v=") && $0.contains("stopped=1") }
        let shapes2 = lift2.count == 3 && end2.count == 3
        let wouldCoast2 = coast2 >= 30   // 对照成立：这一甩系统原本也要滑 ≥ 30 点（和上一步同一个标准）
        s.step("fling on: a flick that would coast 30pt+ stops where the finger lifts", shapes2 && fresh2 && wouldCoast2 && (f2["stopped"] as? Bool) == true && slid2 <= 2 && flingLine,
               "fresh=\(fresh2) stopped=\(f2["stopped"] ?? "nil") would coast=\(Int(coast2)) moved after lift=\(String(format: "%.2f", slid2)) logged=\(flingLine) lift=\(lift2.map { Int($0) }) end=\(end2.map { Int($0) })")

        // ---- ① 被系统取消的手指拖过的纸放回原处（主动造取消；① 的时限临时放到 30 秒，做完改回） ----
        s.cmd("palm age 30")
        let v0 = nv(), n0 = s.count()
        let cancelURL = outDir.appendingPathComponent(s.name + ".cancel.log")
        func cancelLines() -> [String] {
            ((try? String(contentsOf: cancelURL, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init).filter { !$0.isEmpty }
        }
        let cl0 = cancelLines().count
        let backs0 = s.logLines().filter { $0.contains("palm back:") }.count
        let arm = outDir.appendingPathComponent("interrupt.arm")
        try? "1".write(to: arm, atomically: true, encoding: .utf8)
        s.at(W * 0.40, H * 0.45).press(forDuration: 0.05, thenDragTo: s.at(W * 0.40 + 120, H * 0.45 + 90), withVelocity: XCUIGestureVelocity(300), thenHoldForDuration: 20.0)
        try? FileManager.default.removeItem(at: arm)
        s.app.activate(); s.settle(2.5)
        let newCancels = Array(cancelLines().dropFirst(cl0))
        let gotCancel = newCancels.contains { $0.hasPrefix("native touch cancelled") }
        let backLines = s.logLines().filter { $0.contains("palm back:") }
        let lpb = s.native()["lastPalmBack"] as? [String: Any] ?? [:]
        let from = lpb["from"] as? [Double] ?? []
        let v1 = nv(), wv = s.web()["V"] as? [Double] ?? []
        var back = v0.count == 3 && v1.count == 3
        if back { back = abs(v1[0] - v0[0]) <= 1 && abs(v1[1] - v0[1]) <= 1 && abs(v1[2] - v0[2]) <= 0.001 }
        var follows = wv.count == 3 && v1.count == 3
        if follows { follows = abs(wv[0] - v1[0]) < 1.5 && abs(wv[1] - v1[1]) < 1.5 && abs(wv[2] - v1[2]) < 0.002 }
        let draggedFirst = from.count == 3 && dist(from, v0) >= 50   // 放回之前纸确实被拖走了（不是没拖动就"回到原处"）
        let oneBack = backLines.count == backs0 + 1
        let sameCount = s.count() == n0
        let okBack = gotCancel && oneBack && draggedFirst && back && follows && sameCount && s.isOpen()
        s.step("system takes a finger that dragged the paper (another app opened): paper back where it was, old draft follows", okBack,
               "cancel=\(gotCancel) \(newCancels.first.map { String($0.prefix(140)) } ?? "none") palm back lines \(backs0)->\(backLines.count) \(backLines.last.map { String($0.suffix(160)) } ?? "") view before \(v0) at cancel \(from.map { Int($0) }) after \(v1) web V \(wv) count \(n0)->\(s.count()) open=\(s.isOpen())")
        s.cmd("palm age auto")

        // ---- ③ 造跳变笔：修头、整笔删、撤销栈清空（每次造之前先真写一笔、确认撤销是亮的）；之后正常写一笔再撤销 ----
        s.cmd("finger on")
        s.write("before jump trim: write a normal stroke", (W * 0.15, H * 0.23), (W * 0.30, H * 0.26))
        let undo0 = canUndo()
        let k0 = s.count(), j0 = jl()
        s.cmd("jump trim")
        let trimmed = s.until(3) { jl() == j0 + 1 }
        s.settle(0.6)
        let t1 = jt(), at1 = t1["at"] as? [Double] ?? []
        let errTrim = at1.count == 2 ? dist(lastStroke(), at1) : 9999
        let trimLine = s.logLines().contains { $0.contains("jump trim: n=21 drop=1") }
        let okTrim = trimmed && s.count() == k0 + 1 && errTrim <= 2 && trimLine
        s.step("jump trim (right after an undoable real stroke): first point 200pt off is removed, stroke kept, undo stack cleared", undo0 && okTrim && !canUndo(),
               "undo before=\(undo0) fixed=\(trimmed) count \(k0)->\(s.count()) first point err \(String(format: "%.2f", errTrim)) (stroke \(lastStroke().map { Int($0) }) want \(at1)) logged=\(trimLine) canUndo=\(canUndo()) system callback sync=\(t1["systemCallbackSync"] ?? "nil") within 500ms=\(t1["systemCallbackBy500ms"] ?? "nil")")
        s.write("before jump drop: write a normal stroke", (W * 0.12, H * 0.42), (W * 0.25, H * 0.45))
        let undo1 = canUndo()
        let k1 = s.count(), j1 = jl()
        s.cmd("jump drop")
        let dropped = s.until(3) { jl() == j1 + 1 }
        s.settle(0.6)
        let t2 = jt()
        let dropLine = s.logLines().contains { $0.contains("jump drop: n=2") }
        s.step("jump drop (right after an undoable real stroke): 2-point stroke that only jumps is deleted, undo stack cleared", undo1 && dropped && s.count() == k1 && dropLine && !canUndo(),
               "undo before=\(undo1) fixed=\(dropped) count \(k1)->\(s.count()) logged=\(dropLine) canUndo=\(canUndo()) system callback sync=\(t2["systemCallbackSync"] ?? "nil") within 500ms=\(t2["systemCallbackBy500ms"] ?? "nil")")
        let k2 = s.count()
        s.write("after a fix: write a normal stroke", (W * 0.15, H * 0.28), (W * 0.35, H * 0.36))
        let tu = s.tapRect(wbtn("undo"))
        let undone = s.until(2) { s.count() == k2 }
        s.settle(0.5)
        s.step("after a fix: toolbar undo removes that normal stroke", tu && undone, "tapped=\(tu) count \(k2 + 1)->\(s.count())")

        // ---- ③ 关掉：同样一笔不修 ----
        s.cmd("palm trim off")
        let k3 = s.count(), j3 = jl()
        s.cmd("jump trim")
        s.settle(1.0)
        let at3 = jt()["at"] as? [Double] ?? []
        let errOff = at3.count == 2 ? dist(lastStroke(), [at3[0] + 200, at3[1]]) : 9999
        let offLine = s.logLines().contains { $0.contains("jump skip: why=off kind=trim") }
        s.step("trim off: the same synthetic stroke is left as it is", s.count() == k3 + 1 && jl() == j3 && errOff <= 2 && offLine,
               "count \(k3)->\(s.count()) jumpLines \(j3)->\(jl()) first point err from the jump spot \(String(format: "%.2f", errOff)) logged=\(offLine)")
        s.cmd("palm auto")

        let jumps = jumpLog()
        s.step("ink log: exactly 2 jump trim / jump drop lines (the two synthetic strokes)", jumps.count == 2, "lines=\(jumps.count) \(jumps.prefix(4))")

        // ---- 只记不判：真拖动写一笔快的（3000 点 / 秒，比真机最快的落笔第一段还快），看 ③ 动没动它 ----
        let k4 = s.count(), j4 = jl()
        s.at(W * 0.15, H * 0.70).press(forDuration: 0.05, thenDragTo: s.at(W * 0.40, H * 0.74), withVelocity: XCUIGestureVelocity(3000), thenHoldForDuration: 0.2)
        _ = s.until(2) { s.count() != k4 }
        s.settle(0.8)
        s.step("record only: a fast real stroke (3000 pt/s)", true, "count \(k4)->\(s.count()) jumpLines \(j4)->\(jl()) \(jumpLog().suffix(1))")
        s.finish(outDir.appendingPathComponent("palmtest.json"))
    }

    /// 两张截图（PNG）逐像素比，跳过 skip 里的矩形（屏幕点坐标），返回不同的像素个数
    /// 逐像素比两张整屏截图。skip 是 App 里的坐标（点）；win 是 App 窗口在屏幕上的框、scrW 是屏幕宽（点），W 是 App 自己的宽（点）。
    /// 窗口外面（窗口模式下系统画的墙纸、时间）不比；scrSkip 是屏幕坐标里不比的框（系统的窗口按钮、缩放把手）。
    /// 返回：差 > 8 级（任一通道）的像素个数和框；差 1–8 级的像素个数、最大差、框。框都是 App 坐标 [x0, y0, x1, y1]。
    /// 差异图：> 8 级画红，1–8 级画橙。
    private func pixelDiff(_ a: Data, _ b: Data, _ W: Double, _ skip: [[Double]], win: CGRect, scrW: Double, scrSkip: [[Double]] = [], save: URL)
        -> (big: Int, bigBox: [Int], small: Int, smallMax: Int, smallBox: [Int]) {
        guard let ia = UIImage(data: a)?.cgImage, let ib = UIImage(data: b)?.cgImage, ia.width == ib.width, ia.height == ib.height else { return (-1, [], -1, -1, []) }
        func rgba(_ i: CGImage) -> [UInt8] {
            var px = [UInt8](repeating: 0, count: i.width * i.height * 4)
            let ctx = CGContext(data: &px, width: i.width, height: i.height, bitsPerComponent: 8, bytesPerRow: i.width * 4,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            ctx?.draw(i, in: CGRect(x: 0, y: 0, width: i.width, height: i.height))
            return px
        }
        let pa = rgba(ia), pb = rgba(ib), s = Double(ia.width) / scrW, k = W / Double(win.width)   // s：截图像素 / 屏幕点；k：App 点 / 屏幕点
        var n = 0, bx0 = Int.max, by0 = Int.max, bx1 = -1, by1 = -1
        var sn = 0, smax = 0, sx0 = Int.max, sy0 = Int.max, sx1 = -1, sy1 = -1
        var mark = [UInt8](repeating: 0, count: ia.width * ia.height * 4)
        for y in 0..<ia.height {
            for x in 0..<ia.width {
                let sx = Double(x) / s, sy = Double(y) / s   // 屏幕上的点
                if sx < Double(win.minX) || sx >= Double(win.maxX) || sy < Double(win.minY) || sy >= Double(win.maxY) { continue }
                if scrSkip.contains(where: { sx >= $0[0] && sx <= $0[0] + $0[2] && sy >= $0[1] && sy <= $0[1] + $0[3] }) { continue }
                let px = (sx - Double(win.minX)) * k, py = (sy - Double(win.minY)) * k   // App 里的点
                if skip.contains(where: { px >= $0[0] && px <= $0[0] + $0[2] && py >= $0[1] && py <= $0[1] + $0[3] }) { continue }
                let i = (y * ia.width + x) * 4
                let dd = max(abs(Int(pa[i]) - Int(pb[i])), abs(Int(pa[i + 1]) - Int(pb[i + 1])), abs(Int(pa[i + 2]) - Int(pb[i + 2])))
                if dd > 8 {
                    n += 1; bx0 = min(bx0, x); by0 = min(by0, y); bx1 = max(bx1, x); by1 = max(by1, y)
                    mark[i] = 255; mark[i + 3] = 255
                } else if dd > 0 {
                    sn += 1; smax = max(smax, dd); sx0 = min(sx0, x); sy0 = min(sy0, y); sx1 = max(sx1, x); sy1 = max(sy1, y)
                    mark[i] = 255; mark[i + 1] = 150; mark[i + 3] = 255
                }
            }
        }
        // 不同的像素画成红点存一张图，方便看是哪里变了
        if n + sn > 0, let ctx = CGContext(data: &mark, width: ia.width, height: ia.height, bitsPerComponent: 8, bytesPerRow: ia.width * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
           let img = ctx.makeImage() { try? UIImage(cgImage: img).pngData()?.write(to: save) }
        let toApp: (Int, Int) -> [Int] = { x, y in [Int((Double(x) / s - Double(win.minX)) * k), Int((Double(y) / s - Double(win.minY)) * k)] }
        return (n, n > 0 ? toApp(bx0, by0) + toApp(bx1, by1) : [], sn, smax, sn > 0 ? toApp(sx0, sy0) + toApp(sx1, sy1) : [])
    }

    func testShots() {
        _ = http("_online")
        write("selftest-first.json", shot("selftest-first", scene: "selftest", orient: .landscapeLeft, theme: "night"))

        for theme in themes {
            for (o, ori) in orients {
                shot("launch-\(o)-\(theme)", scene: "launch", orient: ori, theme: theme)
                shot("main-\(o)-\(theme)", scene: "main", orient: ori, theme: theme)
                shot("settings-off-\(o)-\(theme)", scene: "settings", orient: ori, theme: theme)
                shot("settings-on-\(o)-\(theme)", scene: "settings", orient: ori, theme: theme, extra: ["-reminderEnabled", "YES"])
                shot("drawer-\(o)-\(theme)", scene: "drawer", orient: ori, theme: theme)
                shot("settings-time-\(o)-\(theme)", scene: "settings", orient: ori, theme: theme, extra: ["-reminderEnabled", "YES", "-b2wheel", "YES"])
                shot("settings-clear-\(o)-\(theme)", scene: "settings", orient: ori, theme: theme, extra: ["-b2clear", "YES"])
                shot("draft-100-\(o)-\(theme)", scene: "draft", orient: ori, theme: theme)
                shot("draft-50-\(o)-\(theme)", scene: "draft", orient: ori, theme: theme, extra: ["-b2alpha", "0.5"])
            }
        }
        write("selftest-online.json", shot("selftest-online", scene: "selftest", orient: .landscapeLeft, theme: "night"))
        write("stub-posts.json", http("_posts"))

        // 电脑"关了"：从 iPad 上存的内容打开；离线标记收起（等它自己收）/ 展开各一张
        _ = http("_offline")
        for theme in themes {
            for (o, ori) in orients {
                shot("offline-mark-\(o)-\(theme)", scene: "offline", orient: ori, theme: theme)
                shot("offline-open-\(o)-\(theme)", scene: "offline", orient: ori, theme: theme, extra: ["-b2mark", "expanded"])
            }
        }
        write("selftest-offline.json", shot("selftest-offline", scene: "selftest", orient: .landscapeLeft, theme: "night"))

        // 连不上、iPad 上也没存：连不上页，详细信息收起 / 展开各一张
        for theme in themes {
            for (o, ori) in orients {
                shot("noconn-\(o)-\(theme)", scene: "main", orient: ori, theme: theme,
                     extra: ["-b2nocache", "YES", "-b2server", "http://127.0.0.1:9/"])
                shot("noconn-details-\(o)-\(theme)", scene: "main", orient: ori, theme: theme,
                     extra: ["-b2nocache", "YES", "-b2server", "http://127.0.0.1:9/", "-b2details", "YES"])
            }
        }

        // 电脑"又开了"：排队的记录有没有补发过去
        _ = http("_online")
        shot("replay", scene: "main", orient: .landscapeLeft, theme: "night")
        Thread.sleep(forTimeInterval: 3)
        write("stub-posts-after-replay.json", http("_posts"))
        XCUIDevice.shared.orientation = .portrait
    }
}

/// 1.10 两段测试（testSnapRect、testGhost）共用的一套：启动 inktest 场景、读状态文件、写命令、真点真拖、记步骤。
/// 和 testInk / testSnap 里的局部函数一个做法（坐标按网页宽高换算到窗口、每个动作只做一次、until 只是等结果出来）。
final class InkSession {
    let app = XCUIApplication()
    let name: String
    private let out: URL, server: String, ori: UIDeviceOrientation, tag: String
    private let readyURL: URL, stateURL: URL, cmdURL: URL, logURL: URL
    private(set) var steps: [[String: Any]] = []

    init(_ name: String, out: URL, server: String, ori: UIDeviceOrientation, tag: String) {
        self.name = name; self.out = out; self.server = server; self.ori = ori; self.tag = tag
        readyURL = out.appendingPathComponent(name + ".ready")
        stateURL = out.appendingPathComponent(name + ".state.json")
        cmdURL = out.appendingPathComponent(name + ".cmd")
        logURL = out.appendingPathComponent(name + ".ink.log")
        try? FileManager.default.removeItem(at: logURL)   // 这一段自己的日志从空开始（App 往里追加）
    }

    func step(_ n: String, _ ok: Bool, _ note: String) {
        steps.append(["name": n, "ok": ok, "note": note])
        print("\(tag) \(n) ok=\(ok) \(note)")
        if !ok { XCTFail("\(n) — \(note)") }
    }

    /// 结果写成 {pass, steps}（ci/check_selftest.py 按名单核对），关掉 App、转回竖屏
    func finish(_ url: URL) {
        app.terminate()
        let pass = !steps.isEmpty && steps.allSatisfy { ($0["ok"] as? Bool) == true }
        if let d = try? JSONSerialization.data(withJSONObject: ["pass": pass, "steps": steps], options: [.prettyPrinted, .sortedKeys]) { try? d.write(to: url) }
        XCUIDevice.shared.orientation = .portrait
    }

    func launch() {
        XCUIDevice.shared.orientation = ori
        for u in [readyURL, stateURL, cmdURL] { try? FileManager.default.removeItem(at: u) }
        app.launchEnvironment = ["B2_OUT": out.path, "B2_NAME": name]
        app.launchArguments = ["-b2shot", "inktest", "-b2theme", "night", "-b2q", "2009-01", "-b2server", server]
        app.launch()
        XCUIDevice.shared.orientation = ori
        let deadline = Date().addingTimeInterval(45)
        while Date() < deadline && !FileManager.default.fileExists(atPath: readyURL.path) { Thread.sleep(forTimeInterval: 0.3) }
        Thread.sleep(forTimeInterval: 1.5)
    }

    func state() -> [String: Any] {
        guard let d = try? Data(contentsOf: stateURL), let x = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return [:] }
        return x
    }
    func native() -> [String: Any] { state()["native"] as? [String: Any] ?? [:] }
    func web() -> [String: Any] { state()["web"] as? [String: Any] ?? [:] }
    func count() -> Int { native()["count"] as? Int ?? -1 }
    func lastSnap() -> [String: Any] { native()["snap"] as? [String: Any] ?? [:] }
    func isOpen() -> Bool { (web()["open"] as? Bool) == true && (native()["open"] as? Bool) == true }
    func settle(_ t: TimeInterval = 0.5) { Thread.sleep(forTimeInterval: t) }
    func cmd(_ c: String) { try? c.write(to: cmdURL, atomically: true, encoding: .utf8); Thread.sleep(forTimeInterval: 1.0) }
    func wh() -> (Double, Double) { ((web()["W"] as? Double) ?? 1180, (web()["H"] as? Double) ?? 820) }
    func shot() -> Data { XCUIScreen.main.screenshot().pngRepresentation }
    func logLines() -> [String] {
        ((try? String(contentsOf: logURL, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
    }

    /// 最多等 t 秒，直到 cond 成立（只是等结果出来，动作本身只做一次）
    func until(_ t: TimeInterval, _ cond: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(t)
        while Date() < end { if cond() { return true }; Thread.sleep(forTimeInterval: 0.2) }
        return cond()
    }

    func at(_ x: Double, _ y: Double) -> XCUICoordinate {
        let (W, H) = wh()
        return app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: x / W, dy: y / H))
    }
    func drag(_ a: (Double, Double), _ b: (Double, Double)) {
        at(a.0, a.1).press(forDuration: 0.3, thenDragTo: at(b.0, b.1), withVelocity: XCUIGestureVelocity(250), thenHoldForDuration: 0.3)
    }
    func tapRect(_ r: [Double]?) -> Bool {
        guard let r = r, r.count == 4, r[2] > 0 else { return false }
        at(r[0] + r[2] / 2, r[1] + r[3] / 2).tap()
        return true
    }
    func tapToggle() -> Bool {
        let el = app.buttons.matching(identifier: "b2draftToggle").firstMatch
        if el.waitForExistence(timeout: 3) && el.isHittable { el.tap(); return true }
        return tapRect(native()["toggle"] as? [Double])
    }

    /// 写一笔（真拖动）：笔画数 +1、笔画首尾点离拖动起止点都 < 6 点（和 testInk 一样）
    func write(_ label: String, _ a: (Double, Double), _ b: (Double, Double), extra: String = "") {
        let before = count()
        drag(a, b)
        let ok = until(2) { count() == before + 1 }
        var es = 9999.0, ee = 9999.0
        if let s = (native()["strokes"] as? [[Double]])?.last, s.count == 4 { es = hypot(s[0] - a.0, s[1] - a.1); ee = hypot(s[2] - b.0, s[3] - b.1) }
        step(label, ok && es < 6 && ee < 6, "count \(before)->\(count()) start err \(String(format: "%.1f", es)) end err \(String(format: "%.1f", ee))" + (extra.isEmpty ? "" : " " + extra))
    }

    /// 每一笔第一个点、最后一个点的纸面坐标（状态文件给的是屏幕坐标：纸面 = (屏幕 - 取景窗偏移) / 缩放）
    func paperEnds() -> [(a: [Double], b: [Double])] {
        let v = native()["view"] as? [Double] ?? []
        guard v.count == 3, v[2] > 0 else { return [] }
        return (native()["strokes"] as? [[Double]] ?? []).compactMap { s -> (a: [Double], b: [Double])? in
            guard s.count == 4 else { return nil }
            return ([(s[0] - v[0]) / v[2], (s[1] - v[1]) / v[2]], [(s[2] - v[0]) / v[2], (s[3] - v[1]) / v[2]])
        }
    }

    /// 换题：收起草稿纸 → 真点题号 → 真点抽屉里的那道题 → 再打开草稿纸（和 testInk 的 switchTo 一样）
    func switchTo(_ cell: String, _ id: String) -> String {
        var log: [String] = []
        if isOpen() { log.append("close=\(tapToggle())"); settle(1.2) }
        if (web()["drawer"] as? Bool) != true { log.append("tag=\(tapRect(web()["tag"] as? [Double]))"); settle(1.5) } else { log.append("drawer already open") }
        let cr = (web()["cells"] as? [String: Any])?[cell] as? [Double]
        log.append("cell=\(tapRect(cr))"); settle(2.0)
        if (web()["drawer"] as? Bool) == true { log.append("drawer still open cellRect=\(cr ?? []) clicks=\(web()["lastClicks"] ?? "nil")"); cmd("closeall") }
        log.append("open=\(tapToggle())"); settle(1.5)
        log.append("id=\(web()["id"] ?? "nil")")
        return log.joined(separator: " ") + ((web()["id"] as? String) == id ? "" : " WRONG")
    }

    /// 从网页里原样发一条 b2ink 消息（测试命令 post：走真的消息桥）
    func post(_ m: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: m), let s = String(data: d, encoding: .utf8) else { XCTFail("post: cannot encode \(m)"); return }
        cmd("post " + s)
    }

    /// 发一次 snap（k、req 由这里填；id 没给就用 App 现在这张纸的键，noId 不带 id），等 App 记下这个 req 的回复（最多 10 秒），返回 App 记的那份（状态文件 native.snap）
    func snap(_ req: Int, _ extra: [String: Any], noId: Bool = false) -> [String: Any] {
        var m = extra
        m["k"] = "snap"; m["req"] = req
        if !noId && m["id"] == nil { m["id"] = native()["id"] as? String ?? "" }
        post(m)
        let got = until(10) { (lastSnap()["req"] as? Int) == req }
        let r = lastSnap()
        return got ? r : ["timeout": true, "req": req, "last": r.filter { $0.key != "rect" }]
    }

    /// 测试自己量一张 JPEG：宽、高、非白像素（R+G+B < 690）占比、非白像素的外框 [x0, y0, x1, y1]（像素，含两端；没有非白像素为 nil）
    static func measureInk(_ url: URL) -> (w: Int, h: Int, nonWhite: Double, box: [Int]?)? {
        guard let d = try? Data(contentsOf: url), let cg = UIImage(data: d)?.cgImage else { return nil }
        let w = cg.width, h = cg.height
        var px = [UInt8](repeating: 0, count: w * h * 4)
        guard let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        var n = 0, x0 = Int.max, y0 = Int.max, x1 = -1, y1 = -1
        for y in 0..<h {
            for x in 0..<w {
                let i = (y * w + x) * 4
                if Int(px[i]) + Int(px[i + 1]) + Int(px[i + 2]) < 690 { n += 1; x0 = min(x0, x); y0 = min(y0, y); x1 = max(x1, x); y1 = max(y1, y) }
            }
        }
        return (w, h, Double(n) / Double(max(1, w * h)), n > 0 ? [x0, y0, x1, y1] : nil)
    }
}
