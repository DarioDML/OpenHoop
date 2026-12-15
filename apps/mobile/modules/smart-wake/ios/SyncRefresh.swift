import BackgroundTasks
import Foundation

/// The safety net next to the band connection: iOS runs the app now and then on its own schedule. Each run puts the
/// connection request back if it got lost (after a restart, or Bluetooth switched off and on) and starts a sync when
/// one is due. Everything stays on the main queue.
internal final class SyncRefresh {
  static let shared = SyncRefresh()
  static let identifier = "app.openhoop.mobile.sync-refresh"

  private static let intervalS: TimeInterval = 2 * 3600
  private static let limitS: TimeInterval = 25

  private var registered = false
  private var task: BGTask?

  /// Must run before the app has finished launching.
  func register() {
    guard !registered else { return }
    registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.identifier, using: DispatchQueue.main) { [weak self] task in
      self?.run(task)
    }
  }

  func submit() {
    guard registered else { return }
    let request = BGAppRefreshTaskRequest(identifier: Self.identifier)
    request.earliestBeginDate = Date(timeIntervalSinceNow: Self.intervalS)
    try? BGTaskScheduler.shared.submit(request)
  }

  func cancel() {
    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.identifier)
  }

  /// The app is done with the sync this run started.
  func finished() {
    complete(success: true)
  }

  private func run(_ next: BGTask) {
    complete(success: true)
    task = next
    submit()
    next.expirationHandler = { [weak self] in
      DispatchQueue.main.async {
        WakeConnection.shared.syncExpired()
        self?.complete(success: false)
      }
    }
    guard WakeConnection.shared.refresh() else {
      complete(success: true)
      return
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.limitS) { [weak self] in
      guard let self, self.task === next else { return }
      self.complete(success: true)
    }
  }

  private func complete(success: Bool) {
    guard let task else { return }
    self.task = nil
    task.setTaskCompleted(success: success)
  }
}
