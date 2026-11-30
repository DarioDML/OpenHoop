import ExpoModulesCore

public final class SmartWakeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SmartWake")

    Events("onWake")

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

    OnStartObserving {
      DispatchQueue.main.async { [weak self] in
        WakeConnection.shared.onWake = { self?.sendEvent("onWake", [:]) }
      }
    }

    OnStopObserving {
      DispatchQueue.main.async { WakeConnection.shared.onWake = nil }
    }
  }
}
