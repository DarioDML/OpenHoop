import Foundation
import SwiftUI

struct WidgetLine: Decodable {
  let key: String
  let label: String
  let value: String
  let note: String?
  let tone: String
  let fraction: Double?
}

struct WidgetValues: Decodable {
  let scores: [WidgetLine]
  let vitals: [WidgetLine]
  let battery: WidgetLine?
  let stress: WidgetLine?
  let steps: WidgetLine?
  let age: String
  let stale: Bool
  let headline: String
  let loadLine: String

  func score(_ key: String) -> WidgetLine? { scores.first { $0.key == key } }
  func vital(_ key: String) -> WidgetLine? { vitals.first { $0.key == key } }

  func single(_ key: String) -> WidgetLine? {
    switch key {
    case "battery": return battery
    case "stress": return stress
    case "steps": return steps
    default: return nil
    }
  }
}

struct WidgetMessage: Decodable {
  let title: String
  let body: String

  static var missing: WidgetMessage {
    speaksDutch
      ? WidgetMessage(title: "Nog geen scores hier", body: "Tik om OpenHoop te openen en de scores van vandaag te laden.")
      : WidgetMessage(title: "No scores here yet", body: "Tap to open OpenHoop and load today's scores.")
  }
}

struct WidgetMoment: Decodable {
  let at: Double
  let message: WidgetMessage?
  let values: WidgetValues?
}

struct WidgetPalette: Decodable {
  private let colors: [String: String]

  init(from decoder: Decoder) throws {
    colors = try decoder.singleValueContainer().decode([String: String].self)
  }

  init(_ colors: [String: String]) {
    self.colors = colors
  }

  func color(_ name: String) -> Color {
    guard let hex = colors[name], hex.hasPrefix("#"), hex.count == 7, let rgb = UInt32(hex.dropFirst(), radix: 16) else { return .primary }
    return Color(
      .sRGB,
      red: Double((rgb >> 16) & 0xff) / 255,
      green: Double((rgb >> 8) & 0xff) / 255,
      blue: Double(rgb & 0xff) / 255
    )
  }

  static let systemLight = WidgetPalette(["background": "#FFFFFF", "text": "#0D1114", "muted": "#525D66"])
  static let systemDark = WidgetPalette(["background": "#1E2428", "text": "#FFFFFF", "muted": "#A9B3BA"])
}

struct WidgetPayload: Decodable {
  let v: Int
  let light: WidgetPalette
  let dark: WidgetPalette
  let entries: [WidgetMoment]

  static let supportedVersion = 1

  static func decode(_ data: Data) -> WidgetPayload? {
    guard let payload = try? JSONDecoder().decode(WidgetPayload.self, from: data),
      payload.v == supportedVersion, !payload.entries.isEmpty
    else { return nil }
    return payload
  }
}

var speaksDutch: Bool {
  Locale.preferredLanguages.first?.hasPrefix("nl") ?? false
}
