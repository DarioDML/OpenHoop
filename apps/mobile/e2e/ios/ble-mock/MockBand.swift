// Check builds only. Replaces CoreBluetooth under react-native-ble-manager with Nordic's CoreBluetoothMock and
// hands every request to the simulated band that serve-band.mts runs on the same machine.
import CoreBluetoothMock
import Darwin
import Foundation

public typealias CBCentralManager = CBMCentralManager
public typealias CBCentralManagerDelegate = CBMCentralManagerDelegate
public typealias CBPeripheral = CBMPeripheral
public typealias CBPeripheralDelegate = CBMPeripheralDelegate
public typealias CBAttribute = CBMAttribute
public typealias CBService = CBMService
public typealias CBCharacteristic = CBMCharacteristic
public typealias CBDescriptor = CBMDescriptor
public typealias CBManagerState = CBMManagerState
public typealias CBCharacteristicProperties = CBMCharacteristicProperties
public typealias CBUUID = CBMUUID

let CBCentralManagerOptionShowPowerAlertKey = CBMCentralManagerOptionShowPowerAlertKey
let CBCentralManagerOptionRestoreIdentifierKey = CBMCentralManagerOptionRestoreIdentifierKey
let CBCentralManagerRestoredStatePeripheralsKey = CBMCentralManagerRestoredStatePeripheralsKey
let CBCentralManagerScanOptionAllowDuplicatesKey = CBMCentralManagerScanOptionAllowDuplicatesKey
let CBAdvertisementDataLocalNameKey = CBMAdvertisementDataLocalNameKey
let CBAdvertisementDataManufacturerDataKey = CBMAdvertisementDataManufacturerDataKey
let CBAdvertisementDataServiceDataKey = CBMAdvertisementDataServiceDataKey
let CBAdvertisementDataServiceUUIDsKey = CBMAdvertisementDataServiceUUIDsKey
let CBAdvertisementDataOverflowServiceUUIDsKey = CBMAdvertisementDataOverflowServiceUUIDsKey
let CBAdvertisementDataTxPowerLevelKey = CBMAdvertisementDataTxPowerLevelKey
let CBAdvertisementDataIsConnectable = CBMAdvertisementDataIsConnectable
let CBAdvertisementDataSolicitedServiceUUIDsKey = CBMAdvertisementDataSolicitedServiceUUIDsKey

enum MockBand {
  private static let delegate = BandDelegate()
  private static var started = false

  static func central(delegate target: CBMCentralManagerDelegate?, queue: DispatchQueue?, options: [String: Any]?) -> CBMCentralManager {
    if !started {
      started = true
      delegate.start()
    }
    return CBMCentralManagerFactory.instance(delegate: target, queue: queue, options: options, forceMock: true)
  }
}

private struct GattCharacteristic: Decodable {
  let uuid: String
  let properties: [String]
  let value: String?
}

private struct GattService: Decodable {
  let uuid: String
  let characteristics: [GattCharacteristic]
}

private struct BandHello: Decodable {
  let name: String
  let advertised: String
  let services: [GattService]
}

private struct BandNotification: Decodable {
  let uuid: String
  let hex: String
}

private final class BandDelegate: NSObject, CBMPeripheralSpecDelegate {
  private static let port = 5099
  private static let mtu = 185
  private static let identifier = UUID(uuidString: "0A9E5C1B-7D34-4C55-9C1B-5A1D00000001") ?? UUID()
  private static let refusals = 2

  private var connection: Int32 = -1
  private var incoming: DispatchSourceRead?
  private var buffer = Data()
  private var characteristics: [String: CBMCharacteristicMock] = [:]
  private var values: [String: Data] = [:]
  private var band: CBMPeripheralSpec?
  private var refusedSubscriptions = 0
  private let writing = DispatchQueue(label: "openhoop.mock-band")

  func start() {
    connection = open()
    guard connection >= 0, let line = blockingLine(), let hello = try? JSONDecoder().decode(BandHello.self, from: line) else {
      NSLog("MockBand: no simulated band on port \(Self.port), errno \(errno)")
      CBMCentralManagerMock.simulateInitialState(.poweredOn)
      return
    }
    NSLog("MockBand: \(hello.name) with \(hello.services.count) services")
    simulate(hello)
    let source = DispatchSource.makeReadSource(fileDescriptor: connection, queue: .main)
    source.setEventHandler { [weak self] in self?.drain() }
    source.resume()
    incoming = source
  }

  private func open() -> Int32 {
    let descriptor = Darwin.socket(AF_INET, SOCK_STREAM, 0)
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = in_port_t(Self.port).bigEndian
    address.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
    let result = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(descriptor, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    return result == 0 ? descriptor : -1
  }

  private func simulate(_ hello: BandHello) {
    let services = hello.services.map { service in
      CBMServiceMock(
        type: CBMUUID(string: service.uuid),
        primary: true,
        characteristics: service.characteristics.map(characteristic)
      )
    }
    let spec = CBMPeripheralSpec
      .simulatePeripheral(identifier: Self.identifier, proximity: .near)
      .advertising(
        advertisementData: [
          CBMAdvertisementDataLocalNameKey: hello.name,
          CBMAdvertisementDataServiceUUIDsKey: [CBMUUID(string: hello.advertised)],
          CBMAdvertisementDataIsConnectable: true as NSNumber
        ],
        withInterval: 0.2
      )
      .connectable(name: hello.name, services: services, delegate: self, connectionInterval: 0.015, mtu: Self.mtu)
      .build()
    band = spec
    CBMCentralManagerMock.simulateInitialState(.poweredOn)
    CBMCentralManagerMock.simulatePeripherals([spec])
  }

  private func characteristic(_ gatt: GattCharacteristic) -> CBMCharacteristicMock {
    var properties: CBMCharacteristicProperties = []
    if gatt.properties.contains("read") { properties.insert(.read) }
    if gatt.properties.contains("write") { properties.insert(.write) }
    if gatt.properties.contains("write-without-response") { properties.insert(.writeWithoutResponse) }
    if gatt.properties.contains("notify") { properties.insert(.notify) }
    let mock = properties.contains(.notify)
      ? CBMCharacteristicMock(type: CBMUUID(string: gatt.uuid), properties: properties, descriptors: CBMClientCharacteristicConfigurationDescriptorMock())
      : CBMCharacteristicMock(type: CBMUUID(string: gatt.uuid), properties: properties)
    let key = gatt.uuid.lowercased()
    characteristics[key] = mock
    if let hex = gatt.value { values[key] = Data(hex: hex) }
    return mock
  }

  private func key(of characteristic: CBMCharacteristicMock) -> String? {
    characteristics.first { $0.value.uuid == characteristic.uuid }?.key
  }

  private func drain() {
    var chunk = [UInt8](repeating: 0, count: 65_536)
    while true {
      let count = Darwin.recv(connection, &chunk, chunk.count, MSG_DONTWAIT)
      if count == 0 {
        NSLog("MockBand: the simulated band went away")
        incoming?.cancel()
        break
      }
      if count < 0 { break }
      buffer.append(contentsOf: chunk[0..<count])
    }
    while let line = nextLine() {
      guard let notification = try? JSONDecoder().decode(BandNotification.self, from: line),
        let target = characteristics[notification.uuid.lowercased()]
      else { continue }
      let data = Data(hex: notification.hex)
      var offset = 0
      while offset < data.count {
        let end = min(offset + Self.mtu - 3, data.count)
        band?.simulateValueUpdate(data.subdata(in: offset..<end), for: target)
        offset = end
      }
    }
  }

  private func nextLine() -> Data? {
    guard let newline = buffer.firstIndex(of: 0x0a) else { return nil }
    let line = buffer.subdata(in: buffer.startIndex..<newline)
    buffer.removeSubrange(buffer.startIndex...newline)
    return line
  }

  private func blockingLine() -> Data? {
    var chunk = [UInt8](repeating: 0, count: 4_096)
    while true {
      if let line = nextLine() { return line }
      let count = Darwin.recv(connection, &chunk, chunk.count, 0)
      guard count > 0 else { return nil }
      buffer.append(contentsOf: chunk[0..<count])
    }
  }

  private func send(_ message: [String: String]) {
    guard let json = try? JSONSerialization.data(withJSONObject: message) else { return }
    let descriptor = connection
    writing.async {
      let bytes = [UInt8](json) + [0x0a]
      var sent = 0
      while sent < bytes.count {
        let count = bytes[sent...].withUnsafeBytes { Darwin.send(descriptor, $0.baseAddress, $0.count, 0) }
        if count <= 0 { return }
        sent += count
      }
    }
  }

  func reset() {
    send(["op": "reset"])
  }

  func peripheral(_ peripheral: CBMPeripheralSpec, didDisconnect error: Error?) {
    send(["op": "disconnect"])
  }

  func peripheral(_ peripheral: CBMPeripheralSpec, didReceiveReadRequestFor characteristic: CBMCharacteristicMock) -> Result<Data, Error> {
    guard let key = key(of: characteristic), let value = values[key] else { return .failure(CBMATTError(.readNotPermitted)) }
    return .success(value)
  }

  func peripheral(_ peripheral: CBMPeripheralSpec, didReceiveWriteRequestFor characteristic: CBMCharacteristicMock, data: Data) -> Result<Void, Error> {
    guard let key = key(of: characteristic) else { return .failure(CBMATTError(.invalidHandle)) }
    send(["op": "write", "uuid": key, "hex": data.hex])
    return .success(())
  }

  func peripheral(_ peripheral: CBMPeripheralSpec, didReceiveWriteCommandFor characteristic: CBMCharacteristicMock, data: Data) {
    guard let key = key(of: characteristic) else { return }
    send(["op": "write", "uuid": key, "hex": data.hex])
  }

  /// The first subscriptions fail the way they do on an iPhone until the user has accepted the pairing dialog.
  func peripheral(_ peripheral: CBMPeripheralSpec, didReceiveSetNotifyRequest enabled: Bool, for characteristic: CBMCharacteristicMock) -> Result<Void, Error> {
    guard let key = key(of: characteristic) else { return .failure(CBMATTError(.invalidHandle)) }
    if enabled, refusedSubscriptions < Self.refusals {
      refusedSubscriptions += 1
      return .failure(CBMATTError(.insufficientAuthentication))
    }
    send(["op": enabled ? "subscribe" : "unsubscribe", "uuid": key])
    return .success(())
  }
}

private extension Data {
  init(hex: String) {
    self.init()
    var index = hex.startIndex
    while index < hex.endIndex, let next = hex.index(index, offsetBy: 2, limitedBy: hex.endIndex) {
      if let byte = UInt8(hex[index..<next], radix: 16) { append(byte) }
      index = next
    }
  }

  var hex: String { map { String(format: "%02x", $0) }.joined() }
}
