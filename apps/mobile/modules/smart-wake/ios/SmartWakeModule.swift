import ExpoModulesCore

public final class SmartWakeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SmartWake")

    Events("onWake", "onSyncWake", "onSyncStop")

    Function("canScheduleExact") { () -> Bool in
      WakeConnection.authorized
    }

    Function("schedule") { (atMs: Double, band: String) -> Bool in
      guard let band = UUID(uuidString: band), WakeConnection.authorized else { return false }
      DispatchQueue.main.async {
        WakeConnection.shared.schedule(at: Date(timeIntervalSince1970: atMs / 1000), band: band)
      }
      return true
    }

    Function("rearm") {
      DispatchQueue.main.async { WakeConnection.shared.rearm() }
    }

    Function("cancel") {
      DispatchQueue.main.async { WakeConnection.shared.cancel() }
    }

    Function("finish") {
      DispatchQueue.main.async { WakeConnection.shared.finish() }
    }

    Function("scheduleSync") { (atMs: Double, band: String) -> Bool in
      guard let band = UUID(uuidString: band), WakeConnection.authorized else { return false }
      DispatchQueue.main.async {
        WakeConnection.shared.scheduleSync(at: Date(timeIntervalSince1970: atMs / 1000), band: band)
        SyncRefresh.shared.submit()
      }
      return true
    }

    Function("cancelSync") {
      DispatchQueue.main.async {
        WakeConnection.shared.cancelSync()
        SyncRefresh.shared.cancel()
      }
    }

    Function("finishSync") {
      DispatchQueue.main.async {
        WakeConnection.shared.finishSync()
        SyncRefresh.shared.finished()
      }
    }

    OnStartObserving {
      DispatchQueue.main.async { [weak self] in
        WakeConnection.shared.onWake = { self?.sendEvent("onWake", [:]) }
        WakeConnection.shared.onSyncWake = { reason in self?.sendEvent("onSyncWake", ["reason": reason.rawValue]) }
        WakeConnection.shared.onSyncStop = { self?.sendEvent("onSyncStop", [:]) }
      }
    }

    OnStopObserving {
      DispatchQueue.main.async {
        WakeConnection.shared.onWake = nil
        WakeConnection.shared.onSyncWake = nil
        WakeConnection.shared.onSyncStop = nil
      }
    }
  }
}
