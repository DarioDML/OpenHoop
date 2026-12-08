import ExpoModulesCore
import UIKit

public final class StealthToggleAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    performActionFor shortcutItem: UIApplicationShortcutItem,
    completionHandler: @escaping (Bool) -> Void
  ) {
    guard shortcutItem.type == StealthStore.shortcutType else {
      completionHandler(false)
      return
    }
    StealthStore.toggle()
    completionHandler(true)
  }
}
