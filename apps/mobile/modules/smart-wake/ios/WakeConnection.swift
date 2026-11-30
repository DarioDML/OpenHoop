import CoreBluetooth
import Foundation
import UIKit

/// iOS has no exact alarm for apps. A Bluetooth connection request with a start delay is the closest thing: the
/// system keeps it while the app is suspended and wakes the app when the band answers. A timer covers the case
/// where the app is still running. Everything stays on the main queue.
internal final class WakeConnection: NSObject, CBCentralManagerDelegate {
  static let shared = WakeConnection()

  private static let restoreId = "app.openhoop.mobile.smartwake"
  private static let atKey = "openhoop.smartWake.at"
  private static let bandKey = "openhoop.smartWake.band"
  private static let earlyMarginS: TimeInterval = 30
  private static let maxDelayS: TimeInterval = 7 * 24 * 3600

  var onWake: (() -> Void)? {
    didSet { deliver() }
  }

  private var central: CBCentralManager?
  private var peripheral: CBPeripheral?
  private var timer: DispatchSourceTimer?
  private var background: UIBackgroundTaskIdentifier = .invalid
  private var undelivered = false

  private var at: Date? {
    get { UserDefaults.standard.object(forKey: Self.atKey) as? Date }
    set { UserDefaults.standard.set(newValue, forKey: Self.atKey) }
  }

  private var band: UUID? {
    get { UserDefaults.standard.string(forKey: Self.bandKey).flatMap(UUID.init) }
    set { UserDefaults.standard.set(newValue?.uuidString, forKey: Self.bandKey) }
  }

  static var authorized: Bool { CBCentralManager.authorization == .allowedAlways }

  func resumeAfterLaunch() {
    guard Self.authorized, at != nil else { return }
    _ = startedCentral()
    armTimer()
  }

  func schedule(at date: Date, band: UUID) -> Bool {
    guard Self.authorized else { return false }
    cancelConnection()
    self.at = date
    self.band = band
    armTimer()
    request(startedCentral())
    return true
  }

  func cancel() {
    at = nil
    timer?.cancel()
    timer = nil
    cancelConnection()
  }

  func finish() {
    cancelConnection()
    if let at, at > Date(), let central { request(central) }
    guard background != .invalid else { return }
    UIApplication.shared.endBackgroundTask(background)
    background = .invalid
  }

  private func startedCentral() -> CBCentralManager {
    if let central { return central }
    let created = CBCentralManager(delegate: self, queue: .main, options: [
      CBCentralManagerOptionRestoreIdentifierKey: Self.restoreId,
      CBCentralManagerOptionShowPowerAlertKey: false
    ])
    central = created
    return created
  }

  private func request(_ central: CBCentralManager) {
    guard central.state == .poweredOn, let at, let band else { return }
    guard let target = central.retrievePeripherals(withIdentifiers: [band]).first else { return }
    peripheral = target
    let delay = min(max(at.timeIntervalSinceNow, 0), Self.maxDelayS)
    var options: [String: Any] = [:]
    if delay >= 1 { options[CBConnectPeripheralOptionStartDelayKey] = NSNumber(value: Int(delay.rounded(.up))) }
    central.connect(target, options: options)
  }

  private func cancelConnection() {
    guard let peripheral else { return }
    self.peripheral = nil
    if central?.state == .poweredOn { central?.cancelPeripheralConnection(peripheral) }
  }

  private func armTimer() {
    timer?.cancel()
    guard let at else { return }
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(wallDeadline: .now() + max(at.timeIntervalSinceNow, 0))
    timer.setEventHandler { [weak self] in self?.due() }
    timer.resume()
    self.timer = timer
  }

  private func due() {
    guard let at, at.timeIntervalSinceNow <= Self.earlyMarginS else { return }
    self.at = nil
    timer?.cancel()
    timer = nil
    holdBackground()
    undelivered = true
    deliver()
  }

  private func deliver() {
    guard undelivered, let onWake else { return }
    undelivered = false
    onWake()
  }

  private func holdBackground() {
    guard background == .invalid else { return }
    background = UIApplication.shared.beginBackgroundTask(withName: "OpenHoop smart wake") { [weak self] in
      self?.finish()
    }
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state == .poweredOn { request(central) }
  }

  func centralManager(_ central: CBCentralManager, willRestoreState state: [String: Any]) {
    let restored = state[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral]
    peripheral = restored?.first { $0.identifier == band }
    if peripheral?.state == .connected { due() }
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    due()
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    request(central)
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    guard at != nil else { return }
    request(central)
  }
}
