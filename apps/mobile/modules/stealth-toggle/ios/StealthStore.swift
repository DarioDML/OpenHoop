import Foundation
import UIKit

enum StealthStore {
  static let shortcutType = "app.openhoop.stealth.toggle"
  static let changed = Notification.Name("OpenHoopStealthChanged")
  private static let enabledKey = "openhoop.stealth.enabled"
  private static let changedAtKey = "openhoop.stealth.changedAt"
  private static let hiddenKey = "openhoop.stealth.hidden"

  static func read() -> [String: Any]? {
    let defaults = UserDefaults.standard
    guard defaults.object(forKey: changedAtKey) != nil else { return nil }
    return [
      "enabled": defaults.bool(forKey: enabledKey),
      "changedAt": defaults.double(forKey: changedAtKey),
      "hidden": defaults.string(forKey: hiddenKey) ?? "",
    ]
  }

  static func write(enabled: Bool, changedAt: Double, hidden: String) {
    let defaults = UserDefaults.standard
    defaults.set(enabled, forKey: enabledKey)
    defaults.set(changedAt, forKey: changedAtKey)
    defaults.set(String(hidden.prefix(200)), forKey: hiddenKey)
  }

  static func toggle() {
    let defaults = UserDefaults.standard
    let next = !defaults.bool(forKey: enabledKey)
    write(enabled: next, changedAt: Date().timeIntervalSince1970 * 1000, hidden: defaults.string(forKey: hiddenKey) ?? "")
    NotificationCenter.default.post(name: changed, object: nil)
  }

  static func publishShortcut(title: String, subtitle: String) {
    let item = UIApplicationShortcutItem(
      type: shortcutType,
      localizedTitle: String(title.prefix(40)),
      localizedSubtitle: String(subtitle.prefix(60)),
      icon: UIApplicationShortcutIcon(systemImageName: "eye.slash"),
      userInfo: nil
    )
    DispatchQueue.main.async { UIApplication.shared.shortcutItems = [item] }
  }
}
