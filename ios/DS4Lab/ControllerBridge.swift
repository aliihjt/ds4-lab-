import CoreHaptics
import GameController
import UIKit
import WebKit

/// Reads the DUALSHOCK 4 with Apple's GameController framework and talks to the
/// web page (js/native.js): sends input 60 times a second, receives light/rumble.
final class ControllerBridge: NSObject, WKScriptMessageHandler, WKUIDelegate {
    weak var webView: WKWebView?

    private var controller: GCController?
    private var displayLink: CADisplayLink?
    private let rumble = Rumble()

    // Light bar (0…1) and flashing
    private var color: (r: Float, g: Float, b: Float) = (0.04, 0.52, 1.0)
    private var flashing = false
    private var flashTimer: Timer?
    private var flashLit = true

    private var pageReady = false

    override init() {
        super.init()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(didConnect(_:)), name: .GCControllerDidConnect, object: nil)
        center.addObserver(self, selector: #selector(didDisconnect(_:)), name: .GCControllerDidDisconnect, object: nil)
        if let first = GCController.controllers().first(where: { $0.extendedGamepad != nil }) {
            use(first)
        }
    }

    // MARK: Controller connect / disconnect

    @objc private func didConnect(_ note: Notification) {
        guard let c = note.object as? GCController, c.extendedGamepad != nil else { return }
        if controller == nil { use(c) }
    }

    @objc private func didDisconnect(_ note: Notification) {
        guard let c = note.object as? GCController, c === controller else { return }
        controller = nil
        rumble.detach()
        displayLink?.invalidate()
        displayLink = nil
        if let next = GCController.controllers().first(where: { $0.extendedGamepad != nil && $0 !== c }) {
            use(next)
        } else {
            sendStatus()
        }
    }

    private func use(_ c: GCController) {
        controller = c
        // Let the page use the PS button instead of opening the iPhone's game overlay.
        c.extendedGamepad?.buttonHome?.preferredSystemGestureState = .disabled
        if let motion = c.motion, motion.sensorsRequireManualActivation {
            motion.sensorsActive = true
        }
        rumble.attach(c)
        applyLight()
        if displayLink == nil {
            let link = CADisplayLink(target: self, selector: #selector(tick))
            link.preferredFramesPerSecond = 60
            link.add(to: .main, forMode: .common)
            displayLink = link
        }
        sendStatus()
    }

    private func sendStatus() {
        guard pageReady else { return }
        let status: [String: Any] = [
            "connected": controller != nil,
            "light": controller?.light != nil,
            "haptics": controller?.haptics != nil,
        ]
        callPage("status", status)
    }

    // MARK: Input → page

    @objc private func tick() {
        guard pageReady, let c = controller, let g = c.extendedGamepad else { return }
        callPage("input", Self.state(of: c, gamepad: g))
    }

    private static func state(of c: GCController, gamepad g: GCExtendedGamepad) -> [String: Any] {
        func on(_ b: GCControllerButtonInput?) -> Bool { b?.isPressed ?? false }
        let ds = g as? GCDualShockGamepad
        let pressed: [String: Bool] = [
            "cross": on(g.buttonA), "circle": on(g.buttonB),
            "square": on(g.buttonX), "triangle": on(g.buttonY),
            "l1": on(g.leftShoulder), "r1": on(g.rightShoulder),
            "l2": on(g.leftTrigger), "r2": on(g.rightTrigger),
            "share": on(g.buttonOptions), "options": on(g.buttonMenu),
            "l3": on(g.leftThumbstickButton), "r3": on(g.rightThumbstickButton),
            "up": on(g.dpad.up), "down": on(g.dpad.down),
            "left": on(g.dpad.left), "right": on(g.dpad.right),
            "ps": on(g.buttonHome), "touchpad": on(ds?.touchpadButton),
        ]
        var out: [String: Any] = [
            "full": true,
            "pressed": pressed,
            "triggers": ["l2": g.leftTrigger.value, "r2": g.rightTrigger.value],
            // The page uses "down = positive" like the Gamepad API.
            "sticks": [
                "lx": g.leftThumbstick.xAxis.value, "ly": -g.leftThumbstick.yAxis.value,
                "rx": g.rightThumbstick.xAxis.value, "ry": -g.rightThumbstick.yAxis.value,
            ],
        ]

        var touches: [[String: Any]] = []
        if let ds = ds {
            let pads: [GCControllerDirectionPad?] = [ds.touchpadPrimary, ds.touchpadSecondary]
            for (i, maybePad) in pads.enumerated() {
                guard let pad = maybePad else { continue }
                let x = pad.xAxis.value
                let y = pad.yAxis.value
                if x == 0 && y == 0 { continue } // no finger
                touches.append(["id": i, "x": Double((x + 1) / 2 * 1920), "y": Double((1 - y) / 2 * 942)])
            }
        }
        out["touches"] = touches

        if let m = c.motion {
            // Same units as the controller's raw report: about 16 per °/s and 8192 per g.
            let r = m.rotationRate
            out["gyro"] = ["x": r.x * 57.3 * 16, "y": r.y * 57.3 * 16, "z": r.z * 57.3 * 16]
            let a: GCAcceleration
            if m.hasGravityAndUserAcceleration {
                a = GCAcceleration(x: m.gravity.x + m.userAcceleration.x,
                                   y: m.gravity.y + m.userAcceleration.y,
                                   z: m.gravity.z + m.userAcceleration.z)
            } else {
                a = m.acceleration
            }
            // Apple: z points out of the controller's face. Raw DS4: y does. Swap to raw axes.
            out["accel"] = ["x": a.x * 8192, "y": -a.z * 8192, "z": a.y * 8192]
        }

        if let bat = c.battery {
            let state = bat.batteryState
            out["battery"] = [
                "percent": Int((bat.batteryLevel * 100).rounded()),
                "cable": state == .charging || state == .full,
                "charging": state == .charging,
            ]
        }
        return out
    }

    private func callPage(_ fn: String, _ value: [String: Any]) {
        guard let web = webView,
              let data = try? JSONSerialization.data(withJSONObject: value),
              let json = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.ds4Native && window.ds4Native.\(fn)(\(json))", completionHandler: nil)
    }

    // MARK: Page → controller

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            pageReady = true
            sendStatus()
        case "set":
            guard let s = body["state"] as? [String: Any] else { return }
            func num(_ k: String) -> Float { Float((s[k] as? NSNumber)?.doubleValue ?? 0) / 255 }
            color = (num("r"), num("g"), num("b"))
            setFlashing(num("flashOn") > 0)
            applyLight()
            rumble.set(strong: num("strong"), weak: num("weak"))
        case "share":
            guard let name = body["name"] as? String,
                  let b64 = body["data"] as? String,
                  let data = Data(base64Encoded: b64) else { return }
            let safe = name.replacingOccurrences(of: "/", with: "-")
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(safe.isEmpty ? "file" : safe)
            do {
                try data.write(to: url, options: .atomic)
                present(items: [url])
            } catch {}
        case "shareText":
            if let text = body["text"] as? String {
                if let url = URL(string: text) {
                    present(items: [url])
                } else {
                    present(items: [text])
                }
            }
        default:
            break
        }
    }

    private func applyLight() {
        guard let light = controller?.light else { return }
        let lit = !flashing || flashLit
        light.color = lit ? GCColor(red: color.r, green: color.g, blue: color.b) : GCColor(red: 0, green: 0, blue: 0)
    }

    private func setFlashing(_ on: Bool) {
        guard on != flashing else { return }
        flashing = on
        flashTimer?.invalidate()
        flashTimer = nil
        flashLit = true
        if on {
            flashTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                guard let self = self else { return }
                self.flashLit.toggle()
                self.applyLight()
            }
        }
    }

    private func present(items: [Any]) {
        guard let web = webView, let root = web.window?.rootViewController else { return }
        var top = root
        while let next = top.presentedViewController { top = next }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = web
        sheet.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: web.bounds.maxY - 120, width: 1, height: 1)
        top.present(sheet, animated: true)
    }

    // MARK: alert() and confirm() for the page

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        presentAlert(alert, orElse: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .destructive) { _ in completionHandler(true) })
        presentAlert(alert) { completionHandler(false) }
    }

    private func presentAlert(_ alert: UIAlertController, orElse fallback: () -> Void) {
        guard let root = webView?.window?.rootViewController else { return fallback() }
        var top = root
        while let next = top.presentedViewController { top = next }
        top.present(alert, animated: true)
    }
}

/// Rumble through Core Haptics: strong = left handle, light = right handle.
final class Rumble {
    private var engines: [GCHapticsLocality: CHHapticEngine] = [:]
    private var players: [GCHapticsLocality: CHHapticPatternPlayer] = [:]
    private var levels: [GCHapticsLocality: Float] = [:]

    func attach(_ c: GCController) {
        detach()
        guard let haptics = c.haptics else { return }
        for loc in [GCHapticsLocality.leftHandle, GCHapticsLocality.rightHandle] where haptics.supportedLocalities.contains(loc) {
            if let engine = makeEngine(haptics, loc) { engines[loc] = engine }
        }
        if engines.isEmpty, let engine = makeEngine(haptics, .default) {
            engines[.default] = engine
        }
    }

    func detach() {
        for p in players.values { try? p.stop(atTime: CHHapticTimeImmediate) }
        for e in engines.values { e.stop(completionHandler: nil) }
        players = [:]
        engines = [:]
        levels = [:]
    }

    func set(strong: Float, weak: Float) {
        if engines[.default] != nil {
            level(.default, max(strong, weak))
        } else {
            level(.leftHandle, strong)
            level(.rightHandle, weak)
        }
    }

    private func makeEngine(_ haptics: GCDeviceHaptics, _ loc: GCHapticsLocality) -> CHHapticEngine? {
        guard let engine = haptics.createEngine(withLocality: loc) else { return nil }
        engine.isAutoShutdownEnabled = false
        engine.resetHandler = { [weak engine] in try? engine?.start() }
        do {
            try engine.start()
            return engine
        } catch {
            return nil
        }
    }

    private func level(_ loc: GCHapticsLocality, _ value: Float) {
        guard let engine = engines[loc] else { return }
        let v = min(max(value, 0), 1)
        if let old = levels[loc], abs(old - v) < 0.01 { return }
        levels[loc] = v
        if let p = players[loc] { try? p.stop(atTime: CHHapticTimeImmediate) }
        players[loc] = nil
        guard v > 0.01 else { return }
        let event = CHHapticEvent(
            eventType: .hapticContinuous,
            parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: v),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.5),
            ],
            relativeTime: 0,
            duration: 30
        )
        guard let pattern = try? CHHapticPattern(events: [event], parameters: []),
              let player = try? engine.makePlayer(with: pattern) else { return }
        try? player.start(atTime: CHHapticTimeImmediate)
        players[loc] = player
    }
}
