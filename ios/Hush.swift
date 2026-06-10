import Foundation
import AVFoundation
import Speech
import React

/**
 * Hush iOS module.
 *
 * Acoustic layer: AVAudioEngine input node with `setVoiceProcessingEnabled(true)`,
 * which activates Apple's built-in echo cancellation + noise suppression
 * (the same pipeline FaceTime uses). A software RMS meter feeds the noise
 * gate signal back to JS.
 *
 * STT layer: SFSpeechRecognizer fed from the *processed* audio buffers,
 * so recognition runs on the denoised signal. Confidence scores forwarded.
 */
@objc(Hush)
class Hush: RCTEventEmitter {

    private let audioEngine = AVAudioEngine()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var listening = false
    private var continuous = true
    private var gateThreshold: Float = 0.005 // linear RMS ≈ -46 dBFS

    override static func requiresMainQueueSetup() -> Bool { false }

    override func supportedEvents() -> [String]! {
        ["hushResult", "hushAudioLevel", "hushStart", "hushEnd", "hushError"]
    }

    @objc(start:resolver:rejecter:)
    func start(_ options: NSDictionary,
               resolver resolve: @escaping RCTPromiseResolveBlock,
               rejecter reject: @escaping RCTPromiseRejectBlock) {

        let locale = (options["locale"] as? String) ?? "en-US"
        continuous = (options["continuous"] as? Bool) ?? true
        let interim = (options["interimResults"] as? Bool) ?? true
        let wantNS = (options["noiseSuppression"] as? Bool) ?? true

        SFSpeechRecognizer.requestAuthorization { [weak self] auth in
            guard let self = self else { return }
            guard auth == .authorized else {
                self.emitError("permission-denied", "Speech recognition not authorized")
                reject("permission-denied", "Speech recognition not authorized", nil)
                return
            }
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                guard granted else {
                    self.emitError("permission-denied", "Microphone permission denied")
                    reject("permission-denied", "Microphone permission denied", nil)
                    return
                }
                DispatchQueue.main.async {
                    do {
                        try self.beginSession(locale: locale, interim: interim, noiseSuppression: wantNS)
                        resolve(nil)
                    } catch {
                        self.emitError("audio-capture", error.localizedDescription)
                        reject("audio-capture", error.localizedDescription, error)
                    }
                }
            }
        }
    }

    private func beginSession(locale: String, interim: Bool, noiseSuppression: Bool) throws {
        recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale))
        guard let recognizer = recognizer, recognizer.isAvailable else {
            emitError("not-supported", "SFSpeechRecognizer unavailable for locale \(locale)")
            return
        }

        let session = AVAudioSession.sharedInstance()
        // .measurement mode disables system EQ; voice processing handles NS/AEC
        try session.setCategory(.playAndRecord, mode: .measurement,
                                options: [.duckOthers, .defaultToSpeaker, .allowBluetooth])
        try session.setActive(true, options: .notifyOthersOnDeactivation)

        let inputNode = audioEngine.inputNode

        // === Acoustic noise cancellation (Apple voice-processing DSP) ===
        if noiseSuppression, #available(iOS 13.0, *) {
            try? inputNode.setVoiceProcessingEnabled(true)
        }

        request = SFSpeechAudioBufferRecognitionRequest()
        request?.shouldReportPartialResults = interim
        if #available(iOS 13.0, *), recognizer.supportsOnDeviceRecognition {
            request?.requiresOnDeviceRecognition = false // allow fallback, prefer quality
        }

        let format = inputNode.outputFormat(forBus: 0)
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            guard let self = self else { return }

            // Software noise gate + level meter on the (already denoised) signal
            let rms = self.rms(of: buffer)
            let gated = rms < self.gateThreshold
            self.sendEvent(withName: "hushAudioLevel",
                           body: ["rms": rms, "gated": gated])

            // Gate closed → feed silence-free stream only (keeps STT from
            // hallucinating words out of residual noise)
            if !gated {
                self.request?.append(buffer)
            }
        }

        task = recognizer.recognitionTask(with: request!) { [weak self] result, error in
            guard let self = self else { return }
            if let result = result {
                let best = result.bestTranscription
                let confidences = best.segments.map { $0.confidence }
                let avg = confidences.isEmpty
                    ? -1.0
                    : Double(confidences.reduce(0, +)) / Double(confidences.count)
                self.sendEvent(withName: "hushResult", body: [
                    "text": best.formattedString,
                    "confidence": avg,
                    "isFinal": result.isFinal,
                ])
                if result.isFinal && self.continuous && self.listening {
                    // restart for continuous mode
                    self.restart()
                }
            }
            if let error = error as NSError? {
                if self.continuous && self.listening && error.domain == "kAFAssistantErrorDomain" {
                    self.restart()
                    return
                }
                self.emitError("unknown", error.localizedDescription)
            }
        }

        audioEngine.prepare()
        try audioEngine.start()
        listening = true
        sendEvent(withName: "hushStart", body: nil)
    }

    private func restart() {
        request?.endAudio()
        task?.cancel()
        request = SFSpeechAudioBufferRecognitionRequest()
        request?.shouldReportPartialResults = true
        if let recognizer = recognizer, let request = request {
            task = recognizer.recognitionTask(with: request) { _, _ in }
        }
    }

    private func rms(of buffer: AVAudioPCMBuffer) -> Float {
        guard let data = buffer.floatChannelData?[0] else { return 0 }
        let n = Int(buffer.frameLength)
        guard n > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<n { sum += data[i] * data[i] }
        return sqrt(sum / Float(n))
    }

    @objc(stop:rejecter:)
    func stop(_ resolve: @escaping RCTPromiseResolveBlock,
              rejecter reject: @escaping RCTPromiseRejectBlock) {
        teardown()
        resolve(nil)
    }

    @objc(abort:rejecter:)
    func abort(_ resolve: @escaping RCTPromiseResolveBlock,
               rejecter reject: @escaping RCTPromiseRejectBlock) {
        teardown()
        resolve(nil)
    }

    private func teardown() {
        listening = false
        audioEngine.inputNode.removeTap(onBus: 0)
        audioEngine.stop()
        request?.endAudio()
        task?.cancel()
        task = nil
        request = nil
        sendEvent(withName: "hushEnd", body: nil)
    }

    @objc(capabilities:rejecter:)
    func capabilities(_ resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
        var voiceProcessing = false
        if #available(iOS 13.0, *) { voiceProcessing = true }
        resolve([
            "speechToText": SFSpeechRecognizer(locale: Locale(identifier: "en-US"))?.isAvailable ?? false,
            "platformNoiseSuppression": voiceProcessing,
            "echoCancellation": voiceProcessing,
            "confidenceScores": true,
        ])
    }

    private func emitError(_ code: String, _ message: String) {
        sendEvent(withName: "hushError", body: ["code": code, "message": message])
    }
}
