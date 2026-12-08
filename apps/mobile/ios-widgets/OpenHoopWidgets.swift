import SwiftUI
import WidgetKit

struct ScoreEntry: TimelineEntry {
  let date: Date
  let moment: WidgetMoment?
  let light: WidgetPalette
  let dark: WidgetPalette

  static func missing(_ date: Date = Date()) -> ScoreEntry {
    ScoreEntry(date: date, moment: nil, light: .systemLight, dark: .systemDark)
  }

  var values: WidgetValues? { moment?.values }
  var message: WidgetMessage { moment?.message ?? .missing }
}

struct ScoreProvider: TimelineProvider {
  private static let fileName = "openhoop-widget.json"

  func placeholder(in context: Context) -> ScoreEntry { .missing() }

  func getSnapshot(in context: Context, completion: @escaping (ScoreEntry) -> Void) {
    completion(entries().first ?? .missing())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<ScoreEntry>) -> Void) {
    let entries = entries()
    completion(Timeline(entries: entries.isEmpty ? [.missing()] : entries, policy: .never))
  }

  private func entries() -> [ScoreEntry] {
    guard let url = AppGroup.container?.appendingPathComponent(Self.fileName),
      let data = try? Data(contentsOf: url),
      let payload = WidgetPayload.decode(data)
    else { return [] }
    let now = Date()
    let all = payload.entries.map {
      ScoreEntry(date: Date(timeIntervalSince1970: $0.at), moment: $0, light: payload.light, dark: payload.dark)
    }
    guard let current = all.lastIndex(where: { $0.date <= now }) else { return all }
    let first = ScoreEntry(date: now, moment: all[current].moment, light: payload.light, dark: payload.dark)
    return [first] + all[(current + 1)...]
  }
}

/// Sideloading tools rename the app group, so the name comes from the profile this extension was signed with.
enum AppGroup {
  private static let defaultName = "group.app.openhoop.mobile"

  static let container: URL? = {
    for name in signedGroups() + [defaultName] {
      if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: name) { return url }
    }
    return nil
  }()

  private static func signedGroups() -> [String] {
    var groups = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
    if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
      let data = try? Data(contentsOf: url),
      let start = data.range(of: Data("<?xml".utf8)),
      let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
      let plist = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil),
      let profile = plist as? [String: Any],
      let entitlements = profile["Entitlements"] as? [String: Any] {
      groups = (entitlements["com.apple.security.application-groups"] as? [String] ?? []) + groups
    }
    return groups.filter { $0.hasPrefix(defaultName) }
  }
}

struct HomeWidgetView<Content: View>: View {
  let entry: ScoreEntry
  @ViewBuilder let content: (WidgetValues, WidgetPalette) -> Content
  @Environment(\.colorScheme) private var scheme

  private var palette: WidgetPalette { scheme == .dark ? entry.dark : entry.light }

  var body: some View {
    Group {
      if let values = entry.values {
        content(values, palette)
      } else {
        MessageView(message: entry.message, palette: palette)
      }
    }
    .widgetBackground(palette.color("background"))
  }
}

extension View {
  @ViewBuilder
  func widgetBackground(_ color: Color) -> some View {
    if #available(iOS 17.0, *) {
      containerBackground(color, for: .widget)
    } else {
      padding(16).frame(maxWidth: .infinity, maxHeight: .infinity).background(color)
    }
  }

  @ViewBuilder
  func accessoryBackground() -> some View {
    if #available(iOS 17.0, *) {
      containerBackground(.clear, for: .widget)
    } else {
      self
    }
  }
}

struct LockView: View {
  let entry: ScoreEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    Group {
      switch family {
      case .accessoryCircular: LockCircularView(values: entry.values)
      case .accessoryInline: LockInlineView(values: entry.values)
      default: LockRectangularView(values: entry.values, message: entry.moment?.message)
      }
    }
    .accessoryBackground()
  }
}

struct ReadinessWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopReadiness", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { ReadinessView(values: $0, palette: $1) }
    }
    .configurationDisplayName(speaksDutch ? "Paraatheid" : "Readiness")
    .description(speaksDutch ? "De Paraatheid van vandaag in het groot" : "Today's Readiness in large type")
    .supportedFamilies([.systemSmall])
  }
}

struct RingsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopRings", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { RingsView(values: $0, palette: $1) }
    }
    .configurationDisplayName(speaksDutch ? "Ringen" : "Rings")
    .description(speaksDutch ? "Slaapscore, Paraatheid en Belasting als ringen" : "Sleep score, Readiness and Load as rings")
    .supportedFamilies([.systemMedium])
  }
}

struct DayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopDay", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { DayView(values: $0, palette: $1) }
    }
    .configurationDisplayName(speaksDutch ? "Dag" : "Day")
    .description(speaksDutch ? "Paraatheid met het Belastingsdoel van vandaag en HRV" : "Readiness with today's Load target and HRV")
    .supportedFamilies([.systemMedium])
  }
}

struct ScoresWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopScores", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { ScoresView(values: $0, palette: $1) }
    }
    .configurationDisplayName(speaksDutch ? "Scores" : "Scores")
    .description(speaksDutch ? "Paraatheid, Slaapscore en Belasting" : "Readiness, Sleep score and Load")
    .supportedFamilies([.systemSmall])
  }
}

struct OverviewWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopOverview", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { OverviewView(values: $0, palette: $1) }
    }
    .configurationDisplayName(speaksDutch ? "Overzicht" : "Overview")
    .description(speaksDutch ? "Scores met rusthartslag en HRV" : "Scores with resting heart rate and HRV")
    .supportedFamilies([.systemMedium])
  }
}

struct BatteryWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopBattery", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { SingleView(values: $0, key: "battery", palette: $1) }
    }
    .configurationDisplayName(speaksDutch ? "Batterij" : "Battery")
    .description(speaksDutch ? "Batterij van de band, opladen en batterijpack" : "Band battery with charging and battery pack")
    .supportedFamilies([.systemSmall])
  }
}

struct StressWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopStress", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { SingleView(values: $0, key: "stress", palette: $1) }
    }
    .configurationDisplayName("Stress")
    .description(speaksDutch ? "Je laatste Stress met het niveau" : "Latest Stress with its level")
    .supportedFamilies([.systemSmall])
  }
}

struct StepsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopSteps", provider: ScoreProvider()) { entry in
      HomeWidgetView(entry: entry) { SingleView(values: $0, key: "steps", palette: $1) }
    }
    .configurationDisplayName(speaksDutch ? "Stappen" : "Steps")
    .description(speaksDutch ? "De stappen en stevige minuten van vandaag" : "Today's steps and brisk minutes")
    .supportedFamilies([.systemSmall])
  }
}

struct LockWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "OpenHoopLock", provider: ScoreProvider()) { entry in
      LockView(entry: entry)
    }
    .configurationDisplayName(speaksDutch ? "Toegangsscherm" : "Lock screen")
    .description(speaksDutch ? "Je scores op het toegangsscherm" : "Your scores on the lock screen")
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

@main
struct OpenHoopWidgetBundle: WidgetBundle {
  var body: some Widget {
    ReadinessWidget()
    RingsWidget()
    DayWidget()
    ScoresWidget()
    OverviewWidget()
    BatteryWidget()
    StressWidget()
    StepsWidget()
    LockWidget()
  }
}
