import Foundation

/// The entitlements this copy was signed with. Sideloading tools re-sign the app with the user's own Apple ID,
/// rename the app group and drop what a free account may not use, so nothing can be assumed at build time.
/// An App Store copy and the simulator carry no profile.
internal enum SigningProfile {
  static let healthKit = "com.apple.developer.healthkit"
  private static let appGroupsKey = "com.apple.security.application-groups"
  private static let defaultAppGroup = "group.app.openhoop.mobile"

  static let entitlements: [String: Any]? = {
    guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
      let data = try? Data(contentsOf: url)
    else { return nil }
    return parse(data)
  }()

  static func parse(_ data: Data) -> [String: Any]? {
    guard let start = data.range(of: Data("<?xml".utf8)),
      let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
      let plist = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil),
      let profile = plist as? [String: Any]
    else { return nil }
    return profile["Entitlements"] as? [String: Any]
  }

  static func allows(_ entitlement: String) -> Bool {
    guard let entitlements else { return true }
    return entitlements[entitlement] as? Bool ?? false
  }

  static let appGroupContainer: URL? = {
    let renamed = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
    let signed = entitlements?[appGroupsKey] as? [String] ?? []
    let ours = (signed + renamed).filter { $0.hasPrefix(defaultAppGroup) }
    for group in ours + [defaultAppGroup] {
      if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) { return url }
    }
    return nil
  }()
}
