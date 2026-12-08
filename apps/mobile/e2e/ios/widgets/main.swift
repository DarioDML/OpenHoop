// Draws the real widget views from a payload the app made, so the pictures can be looked at without an iPhone.
import AppKit
import CoreText
import SwiftUI

struct Size {
  let name: String
  let small: CGSize
  let medium: CGSize
}

let sizes = [
  Size(name: "small-iphone", small: CGSize(width: 148, height: 148), medium: CGSize(width: 321, height: 148)),
  Size(name: "large-iphone", small: CGSize(width: 170, height: 170), medium: CGSize(width: 364, height: 170))
]

@MainActor
func draw(_ view: some View, _ size: CGSize, background: Color, dark: Bool, to url: URL) throws {
  let framed = view
    .padding(16)
    .frame(width: size.width, height: size.height)
    .background(background)
    .environment(\.colorScheme, dark ? .dark : .light)
  let renderer = ImageRenderer(content: framed)
  renderer.scale = 3
  guard let image = renderer.cgImage,
    let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
  else { throw CocoaError(.fileWriteUnknown) }
  try png.write(to: url)
}

@MainActor
func run() throws {
  let arguments = CommandLine.arguments
  guard arguments.count == 4 else { fatalError("usage: render <payload.json> <font.ttf> <out>") }
  guard CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: arguments[2]) as CFURL, .process, nil) else { fatalError("the widget font does not load") }
  guard NSFont(name: NumberFont.name, size: 12) != nil else { fatalError("no font is called \(NumberFont.name)") }
  let out = URL(fileURLWithPath: arguments[3])
  try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
  guard let payload = WidgetPayload.decode(try Data(contentsOf: URL(fileURLWithPath: arguments[1]))) else { fatalError("the widget cannot read what the app wrote") }
  guard let values = payload.entries.first?.values, let stale = payload.entries.last?.values else { fatalError("the payload has no values") }

  for dark in [false, true] {
    let palette = dark ? payload.dark : payload.light
    let background = palette.color("background")
    let mode = dark ? "dark" : "light"
    for size in sizes {
      func url(_ name: String) -> URL { out.appendingPathComponent("\(size.name)-\(mode)-\(name).png") }
      try draw(ReadinessView(values: values, palette: palette), size.small, background: background, dark: dark, to: url("readiness"))
      try draw(ScoresView(values: values, palette: palette), size.small, background: background, dark: dark, to: url("scores"))
      try draw(RingsView(values: values, palette: palette), size.medium, background: background, dark: dark, to: url("rings"))
      try draw(DayView(values: values, palette: palette), size.medium, background: background, dark: dark, to: url("day"))
      try draw(OverviewView(values: values, palette: palette), size.medium, background: background, dark: dark, to: url("overview"))
      for key in ["battery", "stress", "steps"] {
        try draw(SingleView(values: values, key: key, palette: palette), size.small, background: background, dark: dark, to: url(key))
      }
      try draw(RingsView(values: stale, palette: palette), size.medium, background: background, dark: dark, to: url("rings-stale"))
      try draw(MessageView(message: .missing, palette: palette), size.small, background: background, dark: dark, to: url("missing"))
    }
  }
  let lock = Color(white: 0.75)
  try draw(LockCircularView(values: values), CGSize(width: 108, height: 108), background: lock, dark: false, to: out.appendingPathComponent("lock-circular.png"))
  try draw(LockRectangularView(values: values, message: nil), CGSize(width: 204, height: 108), background: lock, dark: false, to: out.appendingPathComponent("lock-rectangular.png"))
  print("drew \(try FileManager.default.contentsOfDirectory(atPath: out.path).count) pictures from \(payload.entries.count) moments")
}

try MainActor.assumeIsolated { try run() }
