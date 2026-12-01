import CoreBluetooth
import Foundation
import UIKit

/// iOS has no exact alarm for apps. A Bluetooth connection request with a start delay is the closest thing: the
/// system keeps it while the app is suspended and wakes the app when the band answers. A timer covers the case
/// where the app is still running, so the request is only made once the app is in the background and has let go of
/// its own link to the band. Everything stays on the main queue.
internal final class WakeConnection: NSObject, CBCentralManagerDelegate {
  static let shared = WakeConnection()

  private static let restoreId = "app.openhoop.mobile.smartwake"
  private static let atKey = "openhoop.smartWake.at"
  private static let bandKey = "openhoop.smartWake.band"
  private static let earlyMarginS: TimeInterval = 30
  private static let maxDelayS: TimeInterval = 7 * 24 * 3600
  private static let settleS: TimeInterval = 3
  private static let earlyRetryS: TimeInterval = 6
  private static let maxEarlyRetries = 5

  var onWake: (() -> Void)? {
    didSet { deliver() }
  }

  private var central: CBCentralManager?
  private var peripheral: CBPeripheral?
  private var timer: DispatchSourceTimer?
  private var background: UIBackgroundTaskIdentifier = .invalid
  private var undelivered = false
  private var running = false
  private var earlyRetries = 0
  private var observing = false

  private var at: Date? {
    get { UserDefaults.standard.object(forKey: Self.atKey) as? Date }
    set { UserDefaults.standard.set(newValue, forKey: Self.atKey) }
  }

  private var band: UUID? {
    get { UserDefaults.standard.string(forKey: Self.bandKey).flatMap(UUID.init) }
    set { UserDefaults.standard.set(newValue?.uuidString, forKey: Self.bandKey) }
  }

  static var authorized: Bool { CBCentralManager.authorization == .allowedAlways }

  private var inBackground: Bool { UIApplication.shared.applicationState == .background }

  func resumeAfterLaunch() {
    guard Self.authorized, at != nil else { return }
    observeAppState()
    _ = startedCentral()
    armTimer()
  }

  func schedule(at date: Date, band: UUID) {
    guard Self.authorized else { return }
    observeAppState()
    cancelConnection()
    self.at = date
    self.band = band
    earlyRetries = 0
    armTimer()
    _ = startedCentral()
    rearm()
  }

  /// Makes the request again once the app's own link to the band is gone.
  func rearm() {
    guard inBackground, at != nil, !running else { return }
    earlyRetries = 0
    holdBackground()
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.settleS) { [weak self] in
      self?.request()
      self?.releaseBackgroundIfIdle()
    }
  }

  func cancel() {
    at = nil
    timer?.cancel()
    timer = nil
    cancelConnection()
  }

  func finish() {
    cancelConnection()
    running = false
    earlyRetries = 0
    request()
    endBackground()
  }

  private func observeAppState() {
    guard !observing else { return }
    observing = true
    let center = NotificationCenter.default
    center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
      self?.rearm()
    }
    center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
      guard let self, !self.running else { return }
      self.cancelConnection()
      self.armTimer()
    }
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

  private func request() {
    guard !running, inBackground, let central, central.state == .poweredOn, let at, let band else { return }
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
    running = true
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
      self?.endBackground()
    }
  }

  private func releaseBackgroundIfIdle() {
    if !running { endBackground() }
  }

  private func endBackground() {
    guard background != .invalid else { return }
    UIApplication.shared.endBackgroundTask(background)
    background = .invalid
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state == .poweredOn { request() }
  }

  func centralManager(_ central: CBCentralManager, willRestoreState state: [String: Any]) {
    let restored = state[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral]
    peripheral = restored?.first { $0.identifier == band }
    if peripheral?.state == .connected { due() }
  }

  /// Connected before its time means the app still holds the band itself; the request is made again a little later.
  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    guard let at, at.timeIntervalSinceNow > Self.earlyMarginS else {
      due()
      return
    }
    cancelConnection()
    guard earlyRetries < Self.maxEarlyRetries else { return }
    earlyRetries += 1
    holdBackground()
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.earlyRetryS) { [weak self] in
      self?.request()
      self?.releaseBackgroundIfIdle()
    }
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    request()
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    guard error != nil, at != nil, !running else { return }
    request()
  }
}
