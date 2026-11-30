import ExpoModulesCore
import Foundation

internal final class NotAFileException: Exception, @unchecked Sendable {
  override var code: String { "ERR_NOT_A_FILE" }
  override var reason: String { "Only a file on this phone can be kept out of backups" }
}

public final class DeviceSupportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenHoopDevice")

    Function("excludeFromBackup") { (uri: String) in
      guard var url = URL(string: uri), url.isFileURL else { throw NotAFileException() }
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try url.setResourceValues(values)
    }

    Function("isExcludedFromBackup") { (uri: String) -> Bool in
      guard let url = URL(string: uri), url.isFileURL else { throw NotAFileException() }
      return try url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup ?? false
    }
  }
}
