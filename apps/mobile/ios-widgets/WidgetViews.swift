import SwiftUI

enum NumberFont {
  static let name = "BarlowCondensed-Bold"

  static func size(_ size: CGFloat) -> Font { .custom(name, fixedSize: size) }
}

struct MessageView: View {
  let message: WidgetMessage
  let palette: WidgetPalette

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(message.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(palette.color("text")).lineLimit(2)
      Text(message.body).font(.system(size: 12)).foregroundStyle(palette.color("muted")).lineLimit(4)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct AgeView: View {
  let values: WidgetValues
  let palette: WidgetPalette

  var body: some View {
    Text(values.age)
      .font(.system(size: 11))
      .foregroundStyle(palette.color(values.stale ? "warning" : "muted"))
      .lineLimit(1)
      .minimumScaleFactor(0.8)
  }
}

struct ScoreRow: View {
  let line: WidgetLine
  let palette: WidgetPalette

  var body: some View {
    HStack(alignment: .center, spacing: 6) {
      Text(line.label).font(.system(size: 12)).foregroundStyle(palette.color("muted")).lineLimit(1).minimumScaleFactor(0.7)
      Spacer(minLength: 4)
      VStack(alignment: .trailing, spacing: 0) {
        Text(line.value).font(NumberFont.size(20)).foregroundStyle(palette.color(line.tone)).lineLimit(1)
        if let note = line.note {
          Text(note).font(.system(size: 10)).foregroundStyle(palette.color("muted")).lineLimit(1).minimumScaleFactor(0.7)
        }
      }
    }
  }
}

struct ScoresView: View {
  let values: WidgetValues
  let palette: WidgetPalette

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(values.scores, id: \.key) { line in
        ScoreRow(line: line, palette: palette)
        Spacer(minLength: 2)
      }
      AgeView(values: values, palette: palette)
    }
  }
}

struct OverviewView: View {
  let values: WidgetValues
  let palette: WidgetPalette

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .top, spacing: 8) {
        ForEach(values.scores, id: \.key) { line in
          VStack(alignment: .leading, spacing: 2) {
            Text(line.label).font(.system(size: 12)).foregroundStyle(palette.color("muted")).lineLimit(1).minimumScaleFactor(0.7)
            Text(line.value).font(NumberFont.size(30)).foregroundStyle(palette.color(line.tone)).lineLimit(1).minimumScaleFactor(0.6)
            if let note = line.note {
              Text(note).font(.system(size: 10)).foregroundStyle(palette.color("muted")).lineLimit(2)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      }
      Spacer(minLength: 4)
      HStack(spacing: 12) {
        ForEach(values.vitals, id: \.key) { line in
          Text("\(line.label) \(line.note ?? line.value)")
            .font(.system(size: 12))
            .foregroundStyle(palette.color(line.note == nil ? "text" : "muted"))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
        }
      }
      Spacer(minLength: 4)
      AgeView(values: values, palette: palette)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct ReadinessView: View {
  let values: WidgetValues
  let palette: WidgetPalette

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let line = values.score("readiness") {
        Text(line.label.uppercased())
          .font(.system(size: 11, weight: .semibold))
          .kerning(1.2)
          .foregroundStyle(palette.color("muted"))
          .lineLimit(1)
          .minimumScaleFactor(0.7)
        Spacer(minLength: 2)
        Text(line.value).font(NumberFont.size(52)).foregroundStyle(palette.color(line.tone)).lineLimit(1).minimumScaleFactor(0.6)
        if let note = line.note {
          Text(note).font(.system(size: 11)).foregroundStyle(palette.color("muted")).lineLimit(2)
        }
      }
      Spacer(minLength: 2)
      AgeView(values: values, palette: palette)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct SingleView: View {
  let values: WidgetValues
  let key: String
  let palette: WidgetPalette

  private var symbol: String {
    switch key {
    case "battery": return "battery.75"
    case "stress": return "waveform.path.ecg"
    default: return "figure.walk"
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let item = values.single(key) {
        HStack(spacing: 5) {
          Image(systemName: symbol).font(.system(size: 11, weight: .semibold))
          Text(item.label).font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
        }
        .foregroundStyle(palette.color("muted"))
        Spacer(minLength: 2)
        if item.hidden {
          HStack(spacing: 6) {
            Image(systemName: "eye.slash").font(.system(size: 22, weight: .medium))
            Text(item.value).font(.system(size: 17, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
          }
          .foregroundStyle(palette.color("muted"))
        } else {
          HStack(alignment: .firstTextBaseline, spacing: 5) {
            Text(item.value).font(NumberFont.size(key == "steps" ? 34 : 38)).foregroundStyle(palette.color(item.tone)).lineLimit(1).minimumScaleFactor(0.5)
            if item.charging {
              Image(systemName: "bolt.fill").font(.system(size: 15)).foregroundStyle(palette.color(item.tone == "muted" ? "muted" : "positive"))
            }
            if let level = item.level {
              Text(level.text).font(.system(size: 13, weight: .bold)).foregroundStyle(palette.color(level.tone)).lineLimit(1).minimumScaleFactor(0.7)
            }
          }
        }
        Spacer(minLength: 2)
        HStack(spacing: 4) {
          if item.foot.clock {
            Image(systemName: "clock").font(.system(size: 11))
          }
          (Text(item.foot.before.isEmpty ? "" : item.foot.before + (item.foot.strong.isEmpty ? "" : " "))
            + Text(item.foot.strong).fontWeight(.bold).foregroundColor(palette.color("soft"))
            + Text(item.foot.after.isEmpty ? "" : " " + item.foot.after))
            .lineLimit(2)
            .minimumScaleFactor(0.8)
        }
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(palette.color("muted"))
      } else {
        Text(speaksDutch ? "Open OpenHoop om bij te werken" : "Open OpenHoop to update")
          .font(.system(size: 12))
          .foregroundStyle(palette.color("muted"))
          .lineLimit(3)
        Spacer(minLength: 2)
        AgeView(values: values, palette: palette)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(values.single(key)?.a11y ?? "")
  }
}

struct RingView: View {
  let fraction: Double?
  let color: Color
  let track: Color
  var lineWidth: CGFloat = 6

  var body: some View {
    ZStack {
      Circle().stroke(track, lineWidth: lineWidth)
      if let fraction, fraction > 0 {
        Circle()
          .trim(from: 0, to: min(fraction, 1))
          .stroke(color, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
    }
    .padding(lineWidth / 2)
  }
}

struct RingsView: View {
  let values: WidgetValues
  let palette: WidgetPalette

  private var lines: [WidgetLine] { ["sleep", "readiness", "load"].compactMap(values.score) }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 0) {
        ForEach(lines, id: \.key) { line in
          VStack(spacing: 6) {
            ZStack {
              RingView(fraction: line.fraction, color: palette.color(line.tone), track: palette.color("track"))
              Text(line.value)
                .font(NumberFont.size(20))
                .foregroundStyle(palette.color(line.value == "–" ? "muted" : "text"))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.horizontal, 8)
            }
            .frame(width: 64, height: 64)
            Text(line.label.uppercased())
              .font(.system(size: 10, weight: .semibold))
              .kerning(0.8)
              .foregroundStyle(palette.color("muted"))
              .lineLimit(1)
              .minimumScaleFactor(0.6)
          }
          .frame(maxWidth: .infinity)
        }
      }
      Spacer(minLength: 0)
      AgeView(values: values, palette: palette)
    }
  }
}

struct DayView: View {
  let values: WidgetValues
  let palette: WidgetPalette

  var body: some View {
    HStack(spacing: 14) {
      if let line = values.score("readiness") {
        Text(line.value.replacingOccurrences(of: "%", with: ""))
          .font(NumberFont.size(40))
          .foregroundStyle(palette.color(line.tone))
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .frame(width: 84, height: 84)
          .background(RoundedRectangle(cornerRadius: 22).fill(palette.color("tile")))
      }
      VStack(alignment: .leading, spacing: 4) {
        Text(values.headline).font(.system(size: 16, weight: .semibold)).foregroundStyle(palette.color("text")).lineLimit(1).minimumScaleFactor(0.8)
        Text(values.loadLine).font(.system(size: 13)).foregroundStyle(palette.color("muted")).lineLimit(1).minimumScaleFactor(0.8)
        if let hrv = values.vital("hrv") {
          Text("\(hrv.label) \(hrv.note ?? hrv.value)").font(.system(size: 13)).foregroundStyle(palette.color("muted")).lineLimit(1).minimumScaleFactor(0.8)
        }
        AgeView(values: values, palette: palette)
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }
}

struct LockCircularView: View {
  let values: WidgetValues?

  var body: some View {
    let line = values?.score("readiness")
    ZStack {
      RingView(fraction: line?.fraction, color: .primary, track: .primary.opacity(0.25), lineWidth: 5)
      Text(line.map { $0.value.replacingOccurrences(of: "%", with: "") } ?? "–")
        .font(NumberFont.size(18))
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .padding(.horizontal, 8)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(line.map { "\($0.label) \($0.note ?? $0.value)" } ?? "OpenHoop")
  }
}

struct LockRectangularView: View {
  let values: WidgetValues?
  let message: WidgetMessage?

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      if let values, let readiness = values.score("readiness"), let sleep = values.score("sleep"), let load = values.score("load") {
        Text("\(readiness.label) \(readiness.value)").font(.system(size: 14, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
        Text("\(sleep.label) \(sleep.value) · \(load.label) \(load.value)").font(.system(size: 12)).lineLimit(1).minimumScaleFactor(0.7)
        Text(values.age).font(.system(size: 11)).opacity(0.8).lineLimit(1).minimumScaleFactor(0.7)
      } else {
        Text((message ?? .missing).title).font(.system(size: 13)).lineLimit(2)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct LockInlineView: View {
  let values: WidgetValues?

  var body: some View {
    if let line = values?.score("readiness") {
      Text("\(line.label) \(line.value)")
    } else {
      Text("OpenHoop")
    }
  }
}
