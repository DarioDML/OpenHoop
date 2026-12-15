import ExpoModulesCore
import UIKit

public final class SmartWakeAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    SyncRefresh.shared.register()
    WakeConnection.shared.resumeAfterLaunch()
    return true
  }
}
