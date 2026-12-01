import ExpoModulesCore
import WidgetKit

internal final class NoAppGroupException: Exception, @unchecked Sendable {
  override var code: String { "ERR_NO_APP_GROUP" }
  override var reason: String { "This copy was signed without the shared folder widgets need" }
}

public final class HomeWidgetsModule: Module {
  private static let fileName = "openhoop-widget.json"

  private static var file: URL? { SigningProfile.appGroupContainer?.appendingPathComponent(fileName) }

  public func definition() -> ModuleDefinition {
    Name("OpenHoopWidgets")

    Function("available") { () -> Bool in
      Self.file != nil
    }

    AsyncFunction("placed") { () async -> Int in
      await withCheckedContinuation { continuation in
        WidgetCenter.shared.getCurrentConfigurations { result in
          continuation.resume(returning: (try? result.get().count) ?? 0)
        }
      }
    }

    AsyncFunction("publish") { (json: String) in
      guard var url = Self.file else { throw NoAppGroupException() }
      try Data(json.utf8).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try url.setResourceValues(values)
      WidgetCenter.shared.reloadAllTimelines()
    }

    AsyncFunction("clear") {
      guard let url = Self.file, FileManager.default.fileExists(atPath: url.path) else { return }
      try FileManager.default.removeItem(at: url)
      WidgetCenter.shared.reloadAllTimelines()
    }
  }
}
