import ExpoModulesCore
import UIKit

public final class SmartWakeAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    WakeConnection.shared.resumeAfterLaunch()
    return true
  }
}
