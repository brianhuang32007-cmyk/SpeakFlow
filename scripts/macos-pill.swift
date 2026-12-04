// SpeakFlow floating button for macOS.
//
// A tiny native helper that draws the floating "Speak" pill. It exists because
// a click on any window owned by the Electron app makes that app active and
// pulls it in front of what you are doing. This helper is a separate process
// with a non-activating panel that can never take keyboard focus, so clicking
// it leaves the app you are typing in exactly as it was.
//
// SpeakFlow starts it and talks to it over stdin / stdout, one JSON object
// per line.
//   in:  {"cmd":"state","mode":"idle|recording|busy|error","text":"..."}
//        {"cmd":"level","value":0.0-1.0}      microphone level while recording
//        {"cmd":"move","x":N,"y":N}           top-left corner, screen points
//        {"cmd":"show"} {"cmd":"hide"} {"cmd":"quit"}
//        {"cmd":"snapshot","path":"/x.png"}   save a picture of the pill
//   out: {"event":"ready"} {"event":"click"} {"event":"moved","x":N,"y":N}
// It exits when stdin closes, so it never outlives SpeakFlow.
//
// Build: npm run build:pill   (writes assets/bin/macos-pill)
import AppKit

let pillSize = NSSize(width: 158, height: 44)

func emit(_ object: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: object),
       let line = String(data: data, encoding: .utf8) {
        print(line)
        fflush(stdout)
    }
}

// Screen positions are exchanged with the top-left origin Electron uses.
func primaryHeight() -> CGFloat { NSScreen.screens.first?.frame.height ?? 0 }

final class PillPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class PillView: NSView {
    var mode = "idle" { didSet { modeChanged() } }
    var text = "Speak" { didSet { needsDisplay = true } }
    private var levels = [CGFloat](repeating: 0, count: 7)
    private let shape: [CGFloat] = [0.45, 0.7, 0.9, 1, 0.9, 0.7, 0.45]
    private var spin: CGFloat = 0
    private var timer: Timer?

    private var pressedAt: NSPoint?
    private var windowStart = NSPoint.zero
    private var dragging = false

    // The first click must count even though this app is never the active one.
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    func setLevel(_ value: CGFloat) {
        levels.removeFirst()
        levels.append(max(0, min(1, value)))
        needsDisplay = true
    }

    private func modeChanged() {
        timer?.invalidate()
        timer = nil
        if mode == "busy" {
            timer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in
                guard let self = self else { return }
                self.spin -= 0.3
                self.needsDisplay = true
            }
        }
        if mode != "recording" { levels = [CGFloat](repeating: 0, count: 7) }
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        let pill = bounds.insetBy(dx: 4, dy: 5)
        let outline = NSBezierPath(roundedRect: pill, xRadius: pill.height / 2, yRadius: pill.height / 2)
        NSColor(srgbRed: 18 / 255, green: 18 / 255, blue: 20 / 255, alpha: 0.92).setFill()
        outline.fill()
        (mode == "error"
            ? NSColor(srgbRed: 1, green: 0.43, blue: 0.39, alpha: 0.6)
            : NSColor(white: 1, alpha: 0.14)).setStroke()
        outline.lineWidth = 1
        outline.stroke()

        let label = mode == "idle" ? "Speak" : text
        let attributes: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 12.5, weight: .medium),
            .foregroundColor: NSColor(srgbRed: 242 / 255, green: 242 / 255, blue: 243 / 255, alpha: 1),
            .kern: 0.12,
        ]
        var textSize = (label as NSString).size(withAttributes: attributes)
        let glyphWidth: CGFloat = mode == "recording" ? 39 : (mode == "idle" || mode == "busy") ? 15 : 0
        let gap: CGFloat = glyphWidth > 0 && !label.isEmpty ? 9 : 0
        let room = pill.width - 24 - glyphWidth - gap
        textSize.width = min(textSize.width, room)
        var x = pill.midX - (glyphWidth + gap + textSize.width) / 2
        let midY = pill.midY

        if mode == "recording" {
            NSColor(srgbRed: 1, green: 0.353, blue: 0.31, alpha: 1).setFill()
            for i in 0..<7 {
                let height = 4 + (max(levels[i], (levels.last ?? 0) * shape[i]) * shape[i] * 16).rounded()
                let bar = NSRect(x: x + CGFloat(i) * 6, y: midY - height / 2, width: 3, height: height)
                NSBezierPath(roundedRect: bar, xRadius: 1.5, yRadius: 1.5).fill()
            }
        } else if mode == "busy" {
            let center = NSPoint(x: x + 7.5, y: midY)
            let ring = NSBezierPath()
            ring.appendArc(withCenter: center, radius: 5.5, startAngle: 0, endAngle: 360)
            NSColor(white: 1, alpha: 0.22).setStroke()
            ring.lineWidth = 2
            ring.stroke()
            let arc = NSBezierPath()
            let start = spin * 180 / .pi
            arc.appendArc(withCenter: center, radius: 5.5, startAngle: start, endAngle: start + 90)
            NSColor.white.setStroke()
            arc.lineWidth = 2
            arc.lineCapStyle = .round
            arc.stroke()
        } else if mode == "idle" {
            drawMicrophone(at: NSPoint(x: x, y: midY - 7.5), size: 15)
        }
        x += glyphWidth + gap
        let textRect = NSRect(x: x, y: midY - textSize.height / 2, width: textSize.width, height: textSize.height)
        (label as NSString).draw(with: textRect, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: attributes)
    }

    // The same microphone outline as the icon in the app, on a 24-unit grid.
    private func drawMicrophone(at origin: NSPoint, size: CGFloat) {
        let unit = size / 24
        func point(_ px: CGFloat, _ py: CGFloat) -> NSPoint {
            NSPoint(x: origin.x + px * unit, y: origin.y + (24 - py) * unit)
        }
        NSColor(srgbRed: 242 / 255, green: 242 / 255, blue: 243 / 255, alpha: 1).setStroke()
        let body = NSBezierPath(roundedRect: NSRect(x: origin.x + 9 * unit, y: origin.y + (24 - 14.5) * unit,
                                                    width: 6 * unit, height: 11 * unit),
                                xRadius: 3 * unit, yRadius: 3 * unit)
        body.lineWidth = 1.3
        body.stroke()
        let holder = NSBezierPath()
        holder.appendArc(withCenter: point(12, 11.5), radius: 6.5 * unit, startAngle: 180, endAngle: 360)
        holder.move(to: point(12, 18))
        holder.line(to: point(12, 20.5))
        holder.lineWidth = 1.3
        holder.lineCapStyle = .round
        holder.stroke()
    }

    // A short press is a click. Moving more than a few points drags the pill.
    override func mouseDown(with event: NSEvent) {
        pressedAt = NSEvent.mouseLocation
        windowStart = window?.frame.origin ?? .zero
        dragging = false
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start = pressedAt, let window = window else { return }
        let now = NSEvent.mouseLocation
        let dx = now.x - start.x, dy = now.y - start.y
        if !dragging && hypot(dx, dy) > 4 { dragging = true }
        if dragging { window.setFrameOrigin(NSPoint(x: windowStart.x + dx, y: windowStart.y + dy)) }
    }

    override func mouseUp(with event: NSEvent) {
        guard pressedAt != nil else { return }
        pressedAt = nil
        if dragging, let frame = window?.frame {
            emit(["event": "moved", "x": Int(frame.origin.x.rounded()),
                  "y": Int((primaryHeight() - frame.origin.y - frame.height).rounded())])
        } else {
            emit(["event": "click"])
        }
        dragging = false
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory) // no Dock icon, never the frontmost app

let panel = PillPanel(contentRect: NSRect(origin: .zero, size: pillSize),
                      styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
panel.isOpaque = false
panel.backgroundColor = .clear
panel.hasShadow = false
panel.isFloatingPanel = true
panel.becomesKeyOnlyIfNeeded = true
panel.hidesOnDeactivate = false
panel.isReleasedWhenClosed = false
panel.level = .screenSaver // above other apps, including full-screen ones
panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
let view = PillView(frame: NSRect(origin: .zero, size: pillSize))
panel.contentView = view

func handle(_ message: [String: Any]) {
    switch message["cmd"] as? String {
    case "state":
        if let text = message["text"] as? String { view.text = text }
        view.mode = (message["mode"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "idle"
    case "level":
        if let value = message["value"] as? Double { view.setLevel(CGFloat(value)) }
    case "move":
        if let x = message["x"] as? Double, let y = message["y"] as? Double {
            panel.setFrameOrigin(NSPoint(x: x, y: primaryHeight() - y - pillSize.height))
        }
    case "show":
        panel.orderFrontRegardless()
    case "hide":
        panel.orderOut(nil)
    case "snapshot":
        if let path = message["path"] as? String,
           let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
            view.cacheDisplay(in: view.bounds, to: rep)
            try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
            emit(["event": "snapshot"])
        }
    case "quit":
        exit(0)
    default:
        break
    }
}

DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
        guard let data = line.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
        DispatchQueue.main.async { handle(object) }
    }
    exit(0) // SpeakFlow went away
}

emit(["event": "ready"])
app.run()
