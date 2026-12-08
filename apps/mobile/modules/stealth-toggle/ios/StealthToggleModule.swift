import ExpoModulesCore

public final class StealthToggleModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("StealthToggle")

    Events("onChange")

    Function("state") { () -> [String: Any]? in
      StealthStore.read()
    }

    Function("set") { (enabled: Bool, changedAt: Double, hidden: String) in
      StealthStore.write(enabled: enabled, changedAt: changedAt, hidden: hidden)
    }

    Function("setLabels") { (labels: [String: String]) in
      StealthStore.publishShortcut(title: labels["shortcut"] ?? "Stealth mode", subtitle: labels["shortcutLong"] ?? "")
    }

    Function("canAddTile") { () -> Bool in
      false
    }

    AsyncFunction("addTile") { () -> String in
      "unsupported"
    }

    OnStartObserving {
      self.observer = NotificationCenter.default.addObserver(forName: StealthStore.changed, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onChange", [:])
      }
    }

    OnStopObserving {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }
  }
}
