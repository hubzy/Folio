import AppKit
import Foundation

let output = CommandLine.arguments.dropFirst().first ?? "folio-icon.png"
let image = NSImage(size: NSSize(width: 1024, height: 1024))
image.lockFocus()
let bounds = NSRect(x: 0, y: 0, width: 1024, height: 1024)
NSColor(calibratedRed: 0.09, green: 0.24, blue: 0.30, alpha: 1).setFill()
NSBezierPath(roundedRect: bounds.insetBy(dx: 20, dy: 20), xRadius: 235, yRadius: 235).fill()

let left = NSBezierPath()
left.move(to: NSPoint(x: 215, y: 680))
left.curve(to: NSPoint(x: 512, y: 610), controlPoint1: NSPoint(x: 340, y: 700), controlPoint2: NSPoint(x: 455, y: 660))
left.line(to: NSPoint(x: 512, y: 260))
left.curve(to: NSPoint(x: 215, y: 335), controlPoint1: NSPoint(x: 430, y: 310), controlPoint2: NSPoint(x: 330, y: 328))
left.close()
NSColor(calibratedRed: 0.90, green: 0.95, blue: 0.87, alpha: 1).setFill()
left.fill()

let right = NSBezierPath()
right.move(to: NSPoint(x: 809, y: 680))
right.curve(to: NSPoint(x: 512, y: 610), controlPoint1: NSPoint(x: 684, y: 700), controlPoint2: NSPoint(x: 569, y: 660))
right.line(to: NSPoint(x: 512, y: 260))
right.curve(to: NSPoint(x: 809, y: 335), controlPoint1: NSPoint(x: 594, y: 310), controlPoint2: NSPoint(x: 694, y: 328))
right.close()
NSColor(calibratedRed: 0.66, green: 0.84, blue: 0.75, alpha: 1).setFill()
right.fill()

let lines = NSBezierPath()
lines.lineWidth = 23
lines.lineCapStyle = .round
for (start, end) in [((300.0, 550.0), (430.0, 550.0)), ((300.0, 485.0), (445.0, 485.0)), ((594.0, 550.0), (724.0, 550.0)), ((579.0, 485.0), (724.0, 485.0))] {
    lines.move(to: NSPoint(x: start.0, y: start.1))
    lines.line(to: NSPoint(x: end.0, y: end.1))
}
NSColor(calibratedRed: 0.33, green: 0.46, blue: 0.42, alpha: 1).setStroke()
lines.stroke()
NSColor(calibratedRed: 0.95, green: 0.74, blue: 0.38, alpha: 1).setFill()
NSBezierPath(ovalIn: NSRect(x: 452, y: 728, width: 120, height: 120)).fill()

image.unlockFocus()
guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
      let png = bitmap.representation(using: .png, properties: [:]) else {
    fputs("Unable to render brand icon\n", stderr)
    exit(1)
}
try png.write(to: URL(fileURLWithPath: output))
