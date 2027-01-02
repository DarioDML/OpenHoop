import ExpoModulesCore
import HealthKit

internal final class HealthUnavailableException: Exception, @unchecked Sendable {
  override var code: String { "ERR_HEALTH_UNAVAILABLE" }
  override var reason: String { "Apple Health is not available to this copy of the app" }
}

internal final class HealthTypeException: Exception, @unchecked Sendable {
  override var code: String { "ERR_HEALTH_TYPE" }
  override var reason: String { "Apple Health does not offer this data type to the app" }
}

internal struct HealthSampleRecord: Record {
  @Field var type: String = ""
  @Field var start: Double = 0
  @Field var end: Double = 0
  @Field var value: Double = 0
  @Field var id: String = ""
  @Field var version: Double = 0
  @Field var manual: Bool = false
  @Field var activity: String = "other"
  @Field var stage: String = ""
  @Field var nightEnd: Double = 0
}

private struct Quantity {
  let identifier: HKQuantityTypeIdentifier
  let unit: HKUnit

  var type: HKQuantityType { HKQuantityType(identifier) }
}

private let perMinute = HKUnit.count().unitDivided(by: .minute())

private let written: [String: Quantity] = [
  "HeartRate": Quantity(identifier: .heartRate, unit: perMinute),
  "RestingHeartRate": Quantity(identifier: .restingHeartRate, unit: perMinute),
  "OxygenSaturation": Quantity(identifier: .oxygenSaturation, unit: .percent()),
  "RespiratoryRate": Quantity(identifier: .respiratoryRate, unit: perMinute),
  "ActiveCaloriesBurned": Quantity(identifier: .activeEnergyBurned, unit: .kilocalorie()),
  "Steps": Quantity(identifier: .stepCount, unit: .count())
]

private let read: [String: Quantity] = [
  "Weight": Quantity(identifier: .bodyMass, unit: .gramUnit(with: .kilo)),
  "BodyFat": Quantity(identifier: .bodyFatPercentage, unit: .percent()),
  "Steps": Quantity(identifier: .stepCount, unit: .count())
]

private let activities: [String: HKWorkoutActivityType] = [
  "running": .running,
  "walking": .walking,
  "cycling": .cycling,
  "strength": .traditionalStrengthTraining,
  "yoga": .yoga,
  "hiit": .highIntensityIntervalTraining,
  "football": .soccer,
  "pilates": .pilates,
  "hiking": .hiking,
  "other": .other
]

private let sleepStages: [String: HKCategoryValueSleepAnalysis] = [
  "awake": .awake,
  "light": .asleepCore,
  "deep": .asleepDeep,
  "rem": .asleepREM
]

// Exported by where they start, so they are cleared that way too: a day or hour the window only half covers is not written again.
private let clearedByStart: Set<String> = ["ActiveCaloriesBurned", "Steps"]

/// The end of the night a stage belongs to, so a night is cleared as a whole, also after its start was edited.
private let nightEndKey = "OpenHoopNightEnd"

private let maxSamplesRead = 20_000

public final class AppleHealthModule: Module {
  private let store = HKHealthStore()

  public func definition() -> ModuleDefinition {
    Name("OpenHoopHealth")

    AsyncFunction("availability") { () async -> String in
      await self.availability()
    }

    AsyncFunction("granted") { () async -> [String] in
      await self.granted()
    }

    AsyncFunction("request") { (write: [String], read: [String]) async throws in
      let share = Set(try write.map(Self.shareType))
      let asked = Set(try read.map { try Self.readQuantity($0).type as HKObjectType })
      try await self.store.requestAuthorization(toShare: share, read: asked)
    }

    AsyncFunction("save") { (samples: [HealthSampleRecord]) async throws -> Int in
      try await self.save(samples)
    }

    AsyncFunction("deleteOwn") { (type: String, from: Double, to: Double) async throws in
      let start = Date(timeIntervalSince1970: from)
      let options: HKQueryOptions = clearedByStart.contains(type) ? .strictStartDate : .strictEndDate
      var cleared = HKQuery.predicateForSamples(withStart: start, end: Date(timeIntervalSince1970: to), options: options)
      if type == "SleepSession" {
        cleared = NSCompoundPredicate(orPredicateWithSubpredicates: [
          cleared, HKQuery.predicateForObjects(withMetadataKey: nightEndKey, operatorType: .greaterThan, value: start)
        ])
      }
      let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [cleared, HKQuery.predicateForObjects(from: HKSource.default())])
      _ = try await self.store.deleteObjects(of: try Self.shareType(type), predicate: predicate)
    }

    AsyncFunction("readSamples") { (type: String, from: Double, to: Double) async throws -> [[String: Any]] in
      try await self.readSamples(Self.readQuantity(type), from: from, to: to)
    }

    AsyncFunction("dailySteps") { (from: Double, to: Double) async throws -> [[String: Any]] in
      try await self.dailySteps(from: from, to: to)
    }
  }

  private static func shareType(_ name: String) throws -> HKSampleType {
    if let quantity = written[name] { return quantity.type }
    switch name {
    case "SleepSession": return HKCategoryType(.sleepAnalysis)
    case "ExerciseSession": return HKObjectType.workoutType()
    default: throw HealthTypeException()
    }
  }

  private static func readQuantity(_ name: String) throws -> Quantity {
    guard let quantity = read[name] else { throw HealthTypeException() }
    return quantity
  }

  private func availability() async -> String {
    guard HKHealthStore.isHealthDataAvailable() else { return "unsupported" }
    guard SigningProfile.allows(SigningProfile.healthKit) else { return "not-entitled" }
    do {
      _ = try await store.statusForAuthorizationRequest(toShare: [], read: [HKQuantityType(.stepCount)])
      return "available"
    } catch {
      return error.localizedDescription.contains("entitlement") ? "not-entitled" : "unsupported"
    }
  }

  private func granted() async -> [String] {
    var keys: [String] = []
    for name in Array(written.keys) + ["SleepSession", "ExerciseSession"] {
      guard let type = try? Self.shareType(name) else { continue }
      if store.authorizationStatus(for: type) == .sharingAuthorized { keys.append("write:\(name)") }
    }
    for (name, quantity) in read {
      let status = try? await store.statusForAuthorizationRequest(toShare: [], read: [quantity.type])
      if status == .unnecessary { keys.append("read:\(name)") }
    }
    return keys
  }

  private func save(_ samples: [HealthSampleRecord]) async throws -> Int {
    var objects: [HKObject] = []
    var workouts: [HealthSampleRecord] = []
    for sample in samples {
      if sample.type == "ExerciseSession" {
        workouts.append(sample)
      } else {
        objects.append(try Self.object(sample))
      }
    }
    if !objects.isEmpty { try await store.save(objects) }
    for workout in workouts { try await save(workout: workout) }
    return samples.count
  }

  private static func metadata(_ sample: HealthSampleRecord) -> [String: Any] {
    var metadata: [String: Any] = [
      HKMetadataKeySyncIdentifier: sample.id,
      HKMetadataKeySyncVersion: NSNumber(value: sample.version)
    ]
    if sample.manual { metadata[HKMetadataKeyWasUserEntered] = true }
    if sample.nightEnd > 0 { metadata[nightEndKey] = Date(timeIntervalSince1970: sample.nightEnd) }
    return metadata
  }

  private static let device = HKDevice(
    name: "Fitness band", manufacturer: nil, model: nil, hardwareVersion: nil, firmwareVersion: nil,
    softwareVersion: nil, localIdentifier: nil, udiDeviceIdentifier: nil
  )

  private static func object(_ sample: HealthSampleRecord) throws -> HKObject {
    let start = Date(timeIntervalSince1970: sample.start)
    let end = Date(timeIntervalSince1970: max(sample.end, sample.start))
    if sample.type == "SleepSession" {
      return HKCategorySample(
        type: HKCategoryType(.sleepAnalysis),
        value: (sleepStages[sample.stage] ?? .asleepUnspecified).rawValue,
        start: start, end: end, device: device, metadata: metadata(sample)
      )
    }
    guard let quantity = written[sample.type] else { throw HealthTypeException() }
    return HKQuantitySample(
      type: quantity.type,
      quantity: HKQuantity(unit: quantity.unit, doubleValue: sample.value),
      start: start, end: end, device: device, metadata: metadata(sample)
    )
  }

  private func save(workout sample: HealthSampleRecord) async throws {
    let configuration = HKWorkoutConfiguration()
    configuration.activityType = activities[sample.activity] ?? .other
    let builder = HKWorkoutBuilder(healthStore: store, configuration: configuration, device: Self.device)
    try await builder.beginCollection(at: Date(timeIntervalSince1970: sample.start))
    try await builder.addMetadata(Self.metadata(sample))
    try await builder.endCollection(at: Date(timeIntervalSince1970: sample.end))
    _ = try await builder.finishWorkout()
  }

  private func readSamples(_ quantity: Quantity, from: Double, to: Double) async throws -> [[String: Any]] {
    let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
      HKQuery.predicateForSamples(withStart: Date(timeIntervalSince1970: from), end: Date(timeIntervalSince1970: to)),
      NSCompoundPredicate(notPredicateWithSubpredicate: HKQuery.predicateForObjects(from: HKSource.default()))
    ])
    let query = HKSampleQueryDescriptor(
      predicates: [.quantitySample(type: quantity.type, predicate: predicate)],
      sortDescriptors: [SortDescriptor(\.startDate)],
      limit: maxSamplesRead
    )
    return try await query.result(for: store).map { sample in
      [
        "id": sample.uuid.uuidString,
        "time": sample.startDate.timeIntervalSince1970,
        "value": sample.quantity.doubleValue(for: quantity.unit),
        "source": sample.sourceRevision.source.bundleIdentifier
      ]
    }
  }

  private func dailySteps(from: Double, to: Double) async throws -> [[String: Any]] {
    let start = Date(timeIntervalSince1970: from)
    let end = Date(timeIntervalSince1970: to)
    // Without the steps OpenHoop wrote itself, or a day would come back in as its own import.
    let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
      HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate),
      NSCompoundPredicate(notPredicateWithSubpredicate: HKQuery.predicateForObjects(from: HKSource.default()))
    ])
    let query = HKStatisticsCollectionQueryDescriptor(
      predicate: .quantitySample(type: HKQuantityType(.stepCount), predicate: predicate),
      options: [.cumulativeSum, .separateBySource],
      anchorDate: Calendar.current.startOfDay(for: start),
      intervalComponents: DateComponents(day: 1)
    )
    let format = DateFormatter()
    format.calendar = Calendar(identifier: .gregorian)
    format.locale = Locale(identifier: "en_US_POSIX")
    format.dateFormat = "yyyy-MM-dd"
    return try await query.result(for: store).statistics().compactMap { day in
      guard let sum = day.sumQuantity() else { return nil }
      return [
        "day": format.string(from: day.startDate),
        "steps": sum.doubleValue(for: .count()),
        "sources": (day.sources ?? []).map(\.bundleIdentifier)
      ]
    }
  }
}
