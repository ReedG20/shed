import AppKit
import ScreenCaptureKit

private struct Placement: Decodable {
  var x, y, width, height, radius: CGFloat
  var dark: Bool
}

// Menus are web controls over a native backing.
private final class GlassBacking: NSView {
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
  func close() {
    if Self.current === self { Self.current = nil }
    removeFromSuperview()
  }

  static weak var current: GlassBacking?

  func place(_ placement: Placement, in host: NSView) -> Bool {
    guard #available(macOS 26.0, *),
      let background = host.subviews.first(where: { $0 is NSVisualEffectView })
    else { return false }
    let glass: NSGlassEffectView
    if let view = subviews.first as? NSGlassEffectView {
      glass = view
    } else {
      glass = NSGlassEffectView()
      glass.style = .regular
      glass.contentView = NSView()
      addSubview(glass)
    }
    if superview !== host {
      host.addSubview(self, positioned: .above, relativeTo: background)
      Self.current = self
    }
    appearance = NSAppearance(named: placement.dark ? .darkAqua : .aqua)
    let top = placement.y
    frame = NSRect(
      x: placement.x, y: host.isFlipped ? top : host.bounds.height - top - placement.height,
      width: placement.width, height: placement.height)
    glass.frame = bounds
    glass.cornerRadius = placement.radius
    return true
  }
}

@_cdecl("setGlass")
public func setGlass(_ view: UnsafeRawPointer, _ json: UnsafePointer<CChar>) -> Bool {
  guard Thread.isMainThread else { return false }
  let host = Unmanaged<NSView>.fromOpaque(view).takeUnretainedValue()
  let input = String(cString: json)
  if input == "inspect" {
    guard #available(macOS 26.0, *), let backing = GlassBacking.current,
      let glass = backing.subviews.first as? NSGlassEffectView,
      backing.superview === host, glass.window === host.window, !glass.isHiddenOrHasHiddenAncestor,
      glass.frame == backing.bounds, !glass.bounds.isEmpty
    else { return false }
    return true
  }
  guard let placement = try? JSONDecoder().decode(Placement.self, from: Data(input.utf8))
  else {
    GlassBacking.current?.close()
    return false
  }
  return (GlassBacking.current ?? GlassBacking()).place(placement, in: host)
}

// Offscreen tests need the window server's composite. capturePage() contains
// only Chromium, and caching the AppKit view alone loses the backdrop.
@_cdecl("captureTestWindow")
public func captureTestWindow(
  _ view: UnsafeRawPointer, _ context: UnsafeMutableRawPointer,
  _ callback: @escaping @convention(c) (UnsafeMutableRawPointer, UnsafePointer<CChar>) -> Void
) {
  let host = Unmanaged<NSView>.fromOpaque(view).takeUnretainedValue()
  guard #available(macOS 14.4, *),
    CommandLine.arguments.contains("--shed-test"),
    let window = host.window, !window.isVisible
  else {
    callback(context, "")
    return
  }
  let number = window.windowNumber
  let scale = window.backingScaleFactor
  Task { @MainActor in
    var result = ""
    defer { result.withCString { callback(context, $0) } }
    guard let windows = try? await SCShareableContent.currentProcess.windows,
      let target = windows.first(where: {
        $0.windowID == number && $0.owningApplication?.processID == getpid()
      })
    else { return }
    let config = SCStreamConfiguration()
    config.width = Int(target.frame.width * scale)
    config.height = Int(target.frame.height * scale)
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    let filter = SCContentFilter(desktopIndependentWindow: target)
    guard
      let image = try? await SCScreenshotManager.captureImage(
        contentFilter: filter, configuration: config),
      let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
    else { return }
    result = png.base64EncodedString()
  }
}
