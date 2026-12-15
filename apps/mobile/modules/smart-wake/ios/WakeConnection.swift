import CoreBluetooth
import Foundation
import UIKit

/// iOS has no exact alarm for apps. A Bluetooth connection request with a start delay is the closest thing: the
/// system keeps it while the app is suspended and wakes the app when the band answers. It serves two reasons, the
/// smart wake check and the background sync, with one request at the earliest of their times. A timer covers the case
/// where the app is still running, so the request is only made once the app is in the background and has let go of
/// its own link to the band. Everything stays on the main queue.
internal final class WakeConnection: NSObject, CBCentralManagerDelegate {
  static let shared = WakeConnection()

  enum SyncReason: String {
    case band
    case refresh
  }

  private static let restoreId = "app.openhoop.mobile.smartwake"
  private static let atKey = "openhoop.smartWake.at"
  private static let syncAtKey = "openhoop.sync.at"
  private static let bandKey = "openhoop.smartWake.band"
  private static let earlyMarginS: TimeInterval = 30
  private static let maxDelayS: TimeInterval = 7 * 24 * 3600
  private static let settleS: TimeInterval = 3
  private static let earlyRetryS: TimeInterval = 6
  private static let maxEarlyRetries = 5
  /// Until the app plans the next sync itself, a woken sync keeps a later one in place, so a run that iOS froze
  /// half way never leaves the band without a request.
  private static let provisionalSyncS: TimeInterval = 15 * 60

  var onWake: (() -> Void)? {
    didSet { deliver() }
  }

  var onSyncWake: ((SyncReason) -> Void)? {
    didSet { deliver() }
  }

  var onSyncStop: (() -> Void)?

  private var central: CBCentralManager?
  private var peripheral: CBPeripheral?
  private var timer: DispatchSourceTimer?
  private var background: UIBackgroundTaskIdentifier = .invalid
  private var undelivered = false
  private var undeliveredSync: SyncReason?
  private var running = false
  private var syncRunning = false
  private var earlyRetries = 0
  private var observing = false

  private var at: Date? {
    get { UserDefaults.standard.object(forKey: Self.atKey) as? Date }
    set { UserDefaults.standard.set(newValue, forKey: Self.atKey) }
  }

  private var syncAt: Date? {
    get { UserDefaults.standard.object(forKey: Self.syncAtKey) as? Date }
    set { UserDefaults.standard.set(newValue, forKey: Self.syncAtKey) }
  }

  private var band: UUID? {
    get { UserDefaults.standard.string(forKey: Self.bandKey).flatMap(UUID.init) }
    set { UserDefaults.standard.set(newValue?.uuidString, forKey: Self.bandKey) }
  }

  static var authorized: Bool { CBCentralManager.authorization == .allowedAlways }

  private var inBackground: Bool { UIApplication.shared.applicationState == .background }

  private var busy: Bool { running || syncRunning }

  /// A sync is only due in the background: in the foreground the app syncs by itself when it is opened.
  private var nextAt: Date? {
    [at, inBackground ? syncAt : nil].compactMap { $0 }.min()
  }

  /// The timer only stands in for a smart wake that is not running yet; a sync waits for the band to answer, and a
  /// running reason must never re-arm a timer that has already passed.
  private var timerAt: Date? {
    running ? nil : at
  }

  func resumeAfterLaunch() {
    guard Self.authorized, at != nil || syncAt != nil else { return }
    observeAppState()
    _ = startedCentral()
    armTimer()
  }

  func schedule(at date: Date, band: UUID) {
    guard Self.authorized else { return }
    observeAppState()
    self.at = date
    self.band = band
    restart()
  }

  func scheduleSync(at date: Date, band: UUID) {
    guard Self.authorized else { return }
    observeAppState()
    syncAt = date
    self.band = band
    restart()
  }

  /// Makes the request again once the app's own link to the band is gone.
  func rearm() {
    armTimer()
    guard inBackground, nextAt != nil, !busy else { return }
    earlyRetries = 0
    holdBackground()
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.settleS) { [weak self] in
      self?.request()
      self?.releaseBackgroundIfIdle()
    }
  }

  func cancel() {
    at = nil
    restart()
  }

  func cancelSync() {
    syncAt = nil
    restart()
  }

  func finish() {
    running = false
    settle()
  }

  func finishSync() {
    syncRunning = false
    settle()
  }

  /// The safety net run by iOS now and then: put the request back if it got lost, and sync when it is time.
  func refresh() -> Bool {
    guard Self.authorized else { return false }
    observeAppState()
    _ = startedCentral()
    armTimer()
    if peripheral == nil { request() }
    guard inBackground, !syncRunning, let syncAt, syncAt.timeIntervalSinceNow <= Self.earlyMarginS else { return false }
    startSync(.refresh)
    holdBackground()
    deliver()
    return true
  }

  /// iOS ends the time it gave the app: the sync is told to stop, and the band is asked for again.
  func syncExpired() {
    guard syncRunning else { return }
    onSyncStop?()
    syncRunning = false
    settle()
  }

  /// A smart wake check that iOS froze would otherwise keep every later request, sync included, from being made.
  private func wakeExpired() {
    guard running else { return }
    running = false
    undelivered = false
    settle()
  }

  private func restart() {
    _ = startedCentral()
    armTimer()
    guard !busy else { return }
    cancelConnection()
    rearm()
  }

  private func settle() {
    guard !busy else { return }
    cancelConnection()
    earlyRetries = 0
    armTimer()
    request()
    endBackground()
  }

  private func observeAppState() {
    guard !observing else { return }
    observing = true
    let center = NotificationCenter.default
    center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
      self?.postponeOverdueSync()
      self?.rearm()
    }
    center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
      guard let self, !self.busy else { return }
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
    guard !busy, inBackground, let central, central.state == .poweredOn, let next = nextAt, let band else { return }
    guard let target = central.retrievePeripherals(withIdentifiers: [band]).first else { return }
    peripheral = target
    let delay = min(max(next.timeIntervalSinceNow, 0), Self.maxDelayS)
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
    timer = nil
    guard let next = timerAt else { return }
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(wallDeadline: .now() + max(next.timeIntervalSinceNow, 0))
    timer.setEventHandler { [weak self] in _ = self?.due() }
    timer.resume()
    self.timer = timer
  }

  /// A sync time that passed while the app was open is not a reason to wake it the moment it leaves: the app plans
  /// the next one itself as it goes, and until then the band is asked for no sooner than this.
  private func postponeOverdueSync() {
    guard !syncRunning, let syncAt else { return }
    let earliest = Date(timeIntervalSinceNow: Self.provisionalSyncS)
    if syncAt < earliest { self.syncAt = earliest }
  }

  private func startSync(_ reason: SyncReason) {
    syncAt = Date(timeIntervalSinceNow: Self.provisionalSyncS)
    syncRunning = true
    undeliveredSync = reason
  }

  /// Hands every reason whose time has come to the app; false when none had.
  private func due() -> Bool {
    var woke = false
    if !running, let at, at.timeIntervalSinceNow <= Self.earlyMarginS {
      self.at = nil
      running = true
      undelivered = true
      woke = true
    }
    if inBackground, !syncRunning, let syncAt, syncAt.timeIntervalSinceNow <= Self.earlyMarginS {
      startSync(.band)
      woke = true
    }
    armTimer()
    guard woke else { return false }
    holdBackground()
    deliver()
    return true
  }

  private func deliver() {
    if undelivered, let onWake {
      undelivered = false
      onWake()
    }
    if let reason = undeliveredSync, let onSyncWake {
      undeliveredSync = nil
      onSyncWake(reason)
    }
  }

  private func holdBackground() {
    guard background == .invalid else { return }
    background = UIApplication.shared.beginBackgroundTask(withName: "OpenHoop band wake") { [weak self] in
      self?.wakeExpired()
      self?.syncExpired()
      self?.endBackground()
    }
  }

  private func releaseBackgroundIfIdle() {
    if !busy { endBackground() }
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
    if peripheral?.state == .connected { _ = due() }
  }

  /// Connected before any time has come means the app still holds the band itself; the request is made again a
  /// little later.
  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    if due() || busy { return }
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
    guard error != nil, nextAt != nil, !busy else { return }
    request()
  }
}
