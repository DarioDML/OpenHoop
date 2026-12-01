import AVFoundation
import ExpoModulesCore
import Speech
import UIKit

public final class DictationModule: Module {
  private var session: DictationSession?

  public func definition() -> ModuleDefinition {
    Name("OpenHoopDictation")

    Events("start", "result", "end", "error")

    Function("supports") { (locale: String) -> Bool in
      SFSpeechRecognizer(locale: Locale(identifier: locale))?.supportsOnDeviceRecognition ?? false
    }

    AsyncFunction("requestPermission") { () async -> String in
      let speech = await withCheckedContinuation { continuation in
        SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
      }
      guard speech == .authorized else { return "blocked" }
      let microphone = await withCheckedContinuation { continuation in
        AVAudioSession.sharedInstance().requestRecordPermission { continuation.resume(returning: $0) }
      }
      return microphone ? "granted" : "blocked"
    }

    AsyncFunction("start") { (locale: String) -> Bool in
      self.session?.abort()
      self.session = nil
      guard let session = DictationSession(locale: Locale(identifier: locale)) else { return false }
      session.onEvent = { [weak self, weak session] name, body in
        self?.sendEvent(name, body)
        if name == "end", self?.session === session { self?.session = nil }
      }
      self.session = session
      do {
        try session.begin()
        return true
      } catch {
        session.abort()
        self.session = nil
        return false
      }
    }
    .runOnQueue(.main)

    AsyncFunction("stop") {
      self.session?.stop()
    }
    .runOnQueue(.main)

    AsyncFunction("abort") {
      self.session?.abort()
    }
    .runOnQueue(.main)

    OnDestroy {
      let session = self.session
      DispatchQueue.main.async { session?.abort() }
    }
  }
}

/// One dictation, on the main queue. The recogniser must support on-device recognition at the moment it starts,
/// because iOS ignores `requiresOnDeviceRecognition` and uses Apple's servers when it does not.
private final class DictationSession {
  var onEvent: ((String, [String: Any]) -> Void)?

  private enum Failure: Error {
    case notOnDevice
    case noMicrophone
  }

  private let recognizer: SFSpeechRecognizer
  private let request = SFSpeechAudioBufferRecognitionRequest()
  private let engine = AVAudioEngine()
  private var task: SFSpeechRecognitionTask?
  private var observers: [NSObjectProtocol] = []
  private var committed = ""
  private var pending = ""
  private var tapped = false
  private var finished = false

  init?(locale: Locale) {
    guard let recognizer = SFSpeechRecognizer(locale: locale) else { return nil }
    self.recognizer = recognizer
    recognizer.queue = .main
  }

  func begin() throws {
    guard recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else { throw Failure.notOnDevice }
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    request.addsPunctuation = true
    request.taskHint = .dictation

    let audio = AVAudioSession.sharedInstance()
    try audio.setCategory(.record, mode: .measurement, options: .duckOthers)
    try audio.setActive(true, options: .notifyOthersOnDeactivation)
    let format = engine.inputNode.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw Failure.noMicrophone }
    engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [request] buffer, _ in
      request.append(buffer)
    }
    tapped = true
    engine.prepare()
    try engine.start()
    watchInterruptions()

    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      self?.handle(result, error)
    }
    onEvent?("start", [:])
  }

  func stop() {
    guard !finished else { return }
    stopAudio()
    request.endAudio()
  }

  func abort() {
    guard !finished else { return }
    task?.cancel()
    finish()
  }

  private func handle(_ result: SFSpeechRecognitionResult?, _ error: Error?) {
    guard !finished else { return }
    if let result {
      let text = result.bestTranscription.formattedString
      if !committed.isEmpty, !text.hasPrefix(committed) { committed = "" }
      pending = String(text.dropFirst(committed.count))
      if result.isFinal || result.speechRecognitionMetadata != nil {
        commit(text)
      }
      if result.isFinal {
        finish()
        return
      }
    }
    if let error {
      commit(committed + pending)
      if let code = Self.errorCode(error) { onEvent?("error", ["error": code, "message": error.localizedDescription]) }
      finish()
    }
  }

  private func commit(_ text: String) {
    let fresh = pending.trimmingCharacters(in: .whitespacesAndNewlines)
    pending = ""
    committed = text
    if !fresh.isEmpty { onEvent?("result", ["isFinal": true, "results": [["transcript": fresh]]]) }
  }

  private func finish() {
    guard !finished else { return }
    finished = true
    stopAudio()
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    task = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    onEvent?("end", [:])
  }

  private func stopAudio() {
    if engine.isRunning { engine.stop() }
    if tapped {
      engine.inputNode.removeTap(onBus: 0)
      tapped = false
    }
  }

  private func watchInterruptions() {
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, raw == AVAudioSession.InterruptionType.began.rawValue else { return }
        self?.stop()
      },
      center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
        self?.stop()
      }
    ]
  }

  private static func errorCode(_ error: Error) -> String? {
    let error = error as NSError
    if error.domain == "kAFAssistantErrorDomain" {
      switch error.code {
      case 1110: return "no-speech"
      case 203, 216, 301: return "aborted"
      case 1700: return "not-allowed"
      default: return "client"
      }
    }
    return error.domain == "kLSRErrorDomain" && error.code == 102 ? "language-not-supported" : "client"
  }
}
