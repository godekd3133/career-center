import AVFoundation
import Capacitor
import Speech
import UIKit

/// 앱에 들어 있는 로컬 플러그인을 브리지에 등록한다
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CareerWidgetPlugin())
        bridge?.registerPluginInstance(DriveModePlugin())
    }
}

/// 차 안 핸즈프리 모의면접을 돕는 로컬 플러그인.
/// (새 파일을 Xcode 프로젝트에 넣지 않아도 되게 이 파일에 둔다)
/// - keepAwake: 연습하는 동안 화면이 저절로 꺼지지 않게 한다
/// - audioSession: 차 블루투스로 질문을 듣고 말할 수 있게 오디오 세션을 녹음과 재생 겸용으로 둔다
/// - interrupted 이벤트: 전화, 시리 같은 것으로 오디오가 끊기면 웹에 알려 그 자리에서 멈추게 한다
/// - drive*: 화면이 잠기거나 앱이 뒤로 가도 이어 가는 운전 모드. 웹 화면은 화면이 꺼지면 마이크, 음성, 타이머가 멈춰서
///   앱이 진행을 맡는다 (질문 읽기 → 녹음 → 말이 멈추면 다음 질문). 녹음은 웹이 깨어 있을 때 받아 가서 받아쓰고 평가한다
@objc(DriveModePlugin)
public class DriveModePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DriveModePlugin"
    public let jsName = "DriveMode"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "audioSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveStart", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveUpdate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drivePause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveResume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveStop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveHold", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveInsert", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveRelease", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveTake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveAck", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "driveEndAnswer", returnType: CAPPluginReturnPromise)
    ]

    private lazy var runner = DriveRunner { [weak self] event, data in
        self?.notifyListeners(event, data: data)
    }

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(onInterruption(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(onRouteChange(_:)), name: AVAudioSession.routeChangeNotification, object: nil)
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    @objc func audioSession(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            // 앱이 진행하는 운전 모드가 도는 동안은 웹이 세션을 끄지 못하게 한다 (화면이 꺼져도 녹음을 이어 가야 해서)
            if !on && self.runner.active {
                call.resolve()
                return
            }
            do {
                if on { try DriveRunner.activateSession() } else { try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
                call.resolve()
            } catch {
                call.reject("오디오를 준비하지 못했어요.")
            }
        }
    }

    @objc func onInterruption(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        DispatchQueue.main.async {
            if self.runner.active {
                self.runner.interruption(began: type == .began)
                return
            }
            if type == .began { self.notifyListeners("interrupted", data: ["reason": "interruption"]) }
        }
    }

    @objc func onRouteChange(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: raw),
              reason == .oldDeviceUnavailable else { return }
        // 차에서 내리며 블루투스가 끊기면 멈춘다
        DispatchQueue.main.async {
            if self.runner.active {
                self.runner.pause(reason: "route")
                return
            }
            self.notifyListeners("interrupted", data: ["reason": "route"])
        }
    }

    // ───────── 앱이 진행하는 운전 모드 ─────────

    @objc func driveInfo(_ call: CAPPluginCall) {
        call.resolve(["queue": true, "background": true])
    }

    @objc func driveStart(_ call: CAPPluginCall) {
        var config: [String: Any] = [:]
        for (key, value) in call.options ?? [:] {
            if let key = key as? String { config[key] = value }
        }
        DispatchQueue.main.async {
            self.runner.start(config) { error, commands in
                if let error = error { call.reject(error) } else { call.resolve(["commands": commands]) }
            }
        }
    }

    @objc func driveUpdate(_ call: CAPPluginCall) {
        let audio = call.getObject("audio") ?? [:]
        DispatchQueue.main.async {
            self.runner.addAudio(audio)
            call.resolve()
        }
    }

    @objc func drivePause(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.runner.pause(reason: call.getString("reason") ?? "voice")
            call.resolve()
        }
    }

    @objc func driveResume(_ call: CAPPluginCall) {
        let items = call.getArray("items") as? [[String: Any]]
        DispatchQueue.main.async {
            let ok = self.runner.resume(items: items)
            call.resolve(["ok": ok])
        }
    }

    @objc func driveStop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.runner.stop()
            call.resolve()
        }
    }

    @objc func driveHold(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        DispatchQueue.main.async { call.resolve(["ok": self.runner.hold(id)]) }
    }

    @objc func driveInsert(_ call: CAPPluginCall) {
        let after = call.getString("afterId") ?? ""
        let item = call.getObject("item") ?? [:]
        DispatchQueue.main.async { call.resolve(["ok": self.runner.insert(after: after, item: item)]) }
    }

    @objc func driveRelease(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        DispatchQueue.main.async {
            self.runner.release(id)
            call.resolve()
        }
    }

    @objc func driveTake(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["answers": self.runner.take(), "state": self.runner.state()]) }
    }

    @objc func driveEndAnswer(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.runner.endAnswerNow()
            call.resolve()
        }
    }

    @objc func driveAck(_ call: CAPPluginCall) {
        let ids = (call.getArray("ids") as? [String]) ?? []
        DispatchQueue.main.async {
            self.runner.ack(ids)
            call.resolve()
        }
    }
}

/// 운전 모드 진행을 앱 안에서 돌린다. 모든 상태는 메인 스레드에서만 바꾸고, 녹음 버퍼(오디오 스레드)와 나누는 값은 lock으로 지킨다.
/// 화면이 잠겨도 녹음을 이어 가려면 오디오 엔진을 처음부터 끝까지 켜 둬야 한다 (iOS는 뒤에서 녹음을 새로 시작하지 못하게 한다)
final class DriveRunner: NSObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    struct Item {
        let id: String
        let questionId: String
        let text: String
        let voice: Int
        let maxAnswerMs: Double
    }

    struct Answer {
        let id: String
        let questionId: String
        let durationMs: Double
        let speechStartMs: Double
        let speechEndMs: Double
        let transcript: String
        let skipped: Bool
        let file: URL?
        let levels: [Double]
    }

    enum Phase: String {
        case idle, asking, recording, holding, thinking, paused, done
    }

    private let emit: (String, [String: Any]) -> Void
    private(set) var active = false
    private var phase: Phase = .idle
    private var items: [Item] = []
    private var pos = 0
    private var audioByKey: [String: Data] = [:]
    private var lines: [String: String] = [:]
    private var lang = "ko"
    private var answers: [Answer] = []
    private var relistened: Set<String> = []
    private var pausedReason = ""

    // 시간 값 (웹이 packages/core의 DRIVE_NATIVE_TIMING을 넘겨준다)
    private var silenceEndMs = 7000.0
    private var noSpeechMs = 30000.0
    private var minSpeechMs = 1500.0
    private var holdWaitMs = 1500.0
    private var followUpWaitMs = 25000.0
    private var resumeListenMs = 300000.0

    // 말 명령 표 (packages/core의 driveCommandTable)
    private var rules: [(command: String, re: NSRegularExpression, edge: Bool)] = []
    private var lead: Set<String> = []
    private var maxWords = 5

    // 소리
    private let engine = AVAudioEngine()
    private var engineOn = false
    private var player: AVAudioPlayer?
    private let synth = AVSpeechSynthesizer()
    private var speakToken = 0
    private var speakDone: (() -> Void)?
    private var speakTimer: Timer?

    // 녹음 버퍼와 나누는 값 (lock)
    private let lock = NSLock()
    private var file: AVAudioFile?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var peakDb: Float = -160

    // 녹음 중 재는 값 (메인 스레드)
    private var tick: Timer?
    private var recStart = Date()
    private var recFile: URL?
    private var noiseFloor: Float = -50
    private var spokeMs = 0.0
    private var firstSpeech = -1.0
    private var lastSpeech = -1.0
    private var levels: [Double] = []

    // 기기 받아쓰기 (말 명령)
    private var recognizer: SFSpeechRecognizer?
    private var speechOk = false
    private var task: SFSpeechRecognitionTask?
    private var heardBefore = ""
    private var heard = ""
    private var heardAt = Date()
    private var listenFor: Set<String> = []
    private var listenRestarts = 0
    private var listenUntil: Date?

    // 꼬리질문 기다리기
    private var holdId = ""
    private var holdTimer: Timer?

    init(emit: @escaping (String, [String: Any]) -> Void) {
        self.emit = emit
        super.init()
        synth.delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(onEngineConfig(_:)), name: .AVAudioEngineConfigurationChange, object: engine)
    }

    static func activateSession() throws {
        let session = AVAudioSession.sharedInstance()
        // 블루투스(차 오디오)로도 듣고 말하게, 다른 앱 소리(음악, 네비)는 끄지 않고 줄인다
        try session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.allowBluetooth, .allowBluetoothA2DP, .defaultToSpeaker, .duckOthers])
        try session.setActive(true)
    }

    // ───── 시작과 끝 ─────

    func start(_ config: [String: Any], done: @escaping (String?, Bool) -> Void) {
        stop()
        items = ((config["items"] as? [[String: Any]]) ?? []).compactMap(Self.item)
        pos = 0
        lang = (config["lang"] as? String) == "en" ? "en" : "ko"
        lines = (config["lines"] as? [String: String]) ?? [:]
        audioByKey = [:]
        addAudio((config["audio"] as? [String: Any]) ?? [:])
        relistened = []
        if let t = config["timing"] as? [String: Any] {
            silenceEndMs = Self.num(t["silenceEndMs"]) ?? silenceEndMs
            noSpeechMs = Self.num(t["noSpeechMs"]) ?? noSpeechMs
            minSpeechMs = Self.num(t["minSpeechMs"]) ?? minSpeechMs
            holdWaitMs = Self.num(t["holdWaitMs"]) ?? holdWaitMs
            followUpWaitMs = Self.num(t["followUpWaitMs"]) ?? followUpWaitMs
            resumeListenMs = Self.num(t["resumeListenMs"]) ?? resumeListenMs
        }
        loadCommands(config["commands"] as? [String: Any])
        guard !items.isEmpty else { return done("읽을 질문이 없어요.", false) }

        Self.askMic { micOk in
            guard micOk else { return done("마이크를 쓸 수 없어요.", false) }
            Self.askSpeech { speechOk in
                self.speechOk = speechOk
                self.recognizer = speechOk ? SFSpeechRecognizer(locale: Locale(identifier: self.lang == "en" ? "en-US" : "ko-KR")) : nil
                do {
                    try Self.activateSession()
                    try self.startEngine()
                } catch {
                    self.stopEngine()
                    return done("마이크를 켜지 못했어요.", false)
                }
                self.active = true
                self.startTick()
                done(nil, self.recognizer?.isAvailable ?? false)
                if config["intro"] as? String == "resume" {
                    self.speak(key: "line:resume", text: self.line("resume")) { self.askCurrent() }
                } else {
                    self.askCurrent()
                }
            }
        }
    }

    /// 다 끈다. 받아 가지 않은 녹음은 남겨 둔다 (다시 열면 받아 간다)
    func stop() {
        active = false
        holdTimer?.invalidate()
        holdTimer = nil
        holdId = ""
        stopSpeaking()
        stopRecognition()
        closeFile(keep: false)
        tick?.invalidate()
        tick = nil
        stopEngine()
        phase = .idle
    }

    func state() -> [String: Any] {
        let current = pos < items.count ? items[pos] : nil
        // itemId는 끝난 뒤에도 마지막 질문 이름을 준다 (웹이 어느 연습의 진행인지 알아보게)
        return ["phase": phase.rawValue, "questionId": current?.questionId ?? "", "itemId": current?.id ?? items.last?.id ?? "", "reason": pausedReason, "pending": answers.count, "active": active]
    }

    private func emitState() {
        emit("driveState", state())
    }

    // ───── 질문 하나: 읽기 → 녹음 → 끝 ─────

    private func askCurrent() {
        guard active else { return }
        guard pos < items.count else { return finishAll() }
        let item = items[pos]
        phase = .asking
        emitState()
        speak(key: item.id, text: item.text, voice: item.voice) { [weak self] in
            guard let self = self, self.active, self.phase == .asking else { return }
            self.startRecording()
        }
    }

    private func startRecording() {
        guard pos < items.count else { return finishAll() }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("drive-\(UUID().uuidString).m4a")
        let format = engine.inputNode.outputFormat(forBus: 0)
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: format.sampleRate,
            AVNumberOfChannelsKey: format.channelCount,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue
        ]
        let writer = try? AVAudioFile(forWriting: url, settings: settings, commonFormat: format.commonFormat, interleaved: format.isInterleaved)
        lock.lock()
        file = writer
        peakDb = -160
        lock.unlock()
        recFile = writer == nil ? nil : url
        recStart = Date()
        noiseFloor = -50
        spokeMs = 0
        firstSpeech = -1
        lastSpeech = -1
        levels = []
        phase = .recording
        emitState()
        startRecognition(["next", "repeat", "pause"])
    }

    /// 녹음 파일을 닫는다. keep이 false면 지운다
    @discardableResult
    private func closeFile(keep: Bool) -> URL? {
        lock.lock()
        file = nil
        lock.unlock()
        let url = recFile
        recFile = nil
        if !keep, let url = url { try? FileManager.default.removeItem(at: url) }
        return keep ? url : nil
    }

    private func endAnswer(skipped: Bool) {
        guard phase == .recording, pos < items.count else { return }
        let item = items[pos]
        let said = findCommand(heardAll()).answer
        let elapsed = Date().timeIntervalSince(recStart) * 1000
        // 짧게 소리가 났는데 기기 받아쓰기로 보니 답이라 할 말이 없으면(네비 안내, 라디오) 한 번 더 듣는다.
        // 길게 말했으면 기기 받아쓰기가 못 알아들었어도 버리지 않는다 (서버 받아쓰기가 다시 듣는다)
        if !skipped && speechOk && recognizer?.isAvailable == true && spokeMs < 5000 && Self.syllables(said) < 10 && !relistened.contains(item.questionId) {
            relistened.insert(item.questionId)
            stopRecognition()
            closeFile(keep: false)
            startRecording()
            return
        }
        stopRecognition()
        let url = closeFile(keep: !skipped)
        let answer = Answer(id: item.id, questionId: item.questionId, durationMs: elapsed, speechStartMs: firstSpeech, speechEndMs: lastSpeech, transcript: said, skipped: skipped, file: url, levels: levels)
        answers.append(answer)
        emit("driveAnswer", ["id": item.id, "questionId": item.questionId, "skipped": skipped])
        pos += 1
        if skipped { return askCurrent() }
        offerHold(item.id)
    }

    /// 화면의 "답변 끝내기" 버튼
    func endAnswerNow() {
        guard phase == .recording else { return }
        endAnswer(skipped: spokeMs < minSpeechMs)
    }

    /// 말하던 답을 버린다 ("다시 질문해 줘", "잠깐 멈춰")
    private func discardRecording() {
        stopRecognition()
        closeFile(keep: false)
    }

    // ───── 꼬리질문: 웹이 깨어 있으면 잠깐 기다린다 ─────

    private func offerHold(_ id: String) {
        phase = .holding
        holdId = id
        emitState()
        holdTimer?.invalidate()
        holdTimer = Timer.scheduledTimer(withTimeInterval: holdWaitMs / 1000, repeats: false) { [weak self] _ in
            guard let self = self, self.phase == .holding, self.holdId == id else { return }
            // 화면이 꺼져 웹이 멈춰 있으면 기다리지 않고 다음으로
            self.holdId = ""
            self.askCurrent()
        }
    }

    func hold(_ id: String) -> Bool {
        guard active, holdId == id, phase == .holding || phase == .done else { return false }
        holdTimer?.invalidate()
        if phase == .done {
            // 마지막 질문 뒤: 결과는 웹이 정리해서 읽어 준다
            holdId = ""
            shutdown(keepSession: true)
            return true
        }
        phase = .thinking
        emitState()
        speak(key: "line:thinking", text: line("thinking")) { [weak self] in
            guard let self = self, self.phase == .thinking else { return }
            self.startRecognition(["next", "pause"])
        }
        holdTimer = Timer.scheduledTimer(withTimeInterval: followUpWaitMs / 1000, repeats: false) { [weak self] _ in
            self?.release(id)
        }
        return true
    }

    func insert(after: String, item raw: [String: Any]) -> Bool {
        guard active, holdId == after, let item = Self.item(raw) else { return false }
        items.insert(item, at: min(pos, items.count))
        addAudio((raw["audio"] as? String).map { [item.id: $0] } ?? [:])
        release(after)
        return true
    }

    func release(_ id: String) {
        guard holdId == id else { return }
        holdTimer?.invalidate()
        holdTimer = nil
        holdId = ""
        if phase == .thinking || phase == .holding {
            stopSpeaking()
            stopRecognition()
            askCurrent()
        }
    }

    private func finishAll() {
        stopRecognition()
        phase = .done
        holdId = "done"
        emitState()
        emit("driveDone", [:])
        holdTimer?.invalidate()
        holdTimer = Timer.scheduledTimer(withTimeInterval: holdWaitMs / 1000, repeats: false) { [weak self] _ in
            guard let self = self, self.holdId == "done" else { return }
            self.holdId = ""
            // 화면이 꺼져 있어 웹이 결과를 정리하지 못하면 짧게 마무리만 읽고 끈다
            self.speak(key: "line:finishLater", text: self.line("finishLater")) { [weak self] in
                self?.shutdown(keepSession: false)
            }
        }
    }

    private func shutdown(keepSession: Bool) {
        active = false
        stopRecognition()
        tick?.invalidate()
        tick = nil
        stopEngine()
        if !keepSession { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }

    // ───── 멈춤과 이어 하기 ─────

    func pause(reason: String) {
        if phase == .paused && reason == "route" {
            listenUntil = nil
            stopRecognition()
            stopEngine()
            pausedReason = reason
            emitState()
            return
        }
        guard active, phase != .paused, phase != .done else { return }
        stopSpeaking()
        if phase == .recording { discardRecording() }
        stopRecognition()
        phase = .paused
        pausedReason = reason
        emitState()
        switch reason {
        case "voice":
            speak(key: "line:pause", text: line("pause")) { [weak self] in self?.listenForResume() }
        case "route":
            // 차에서 내렸으면 마이크를 끈다. 다시 열면 이 질문부터
            stopEngine()
        default:
            break
        }
    }

    private func listenForResume() {
        guard active, phase == .paused else { return }
        startRecognition(["resume"])
        listenUntil = Date().addingTimeInterval(resumeListenMs / 1000)
    }

    /// 화면의 "이어서 하기"나 "이어서 해"라는 말. items를 주면 그 줄로 바꾼다 (웹이 답한 질문을 빼고 다시 만든 줄)
    func resume(items raw: [[String: Any]]?) -> Bool {
        guard active || phase == .paused else { return false }
        guard phase == .paused else { return true }
        if let raw = raw {
            items = raw.compactMap(Self.item)
            pos = 0
        }
        if !engineOn {
            do {
                try Self.activateSession()
                try startEngine()
            } catch {
                return false
            }
        }
        active = true
        if tick == nil { startTick() }
        stopRecognition()
        listenUntil = nil
        pausedReason = ""
        phase = .asking
        speak(key: "line:resume", text: line("resume")) { [weak self] in self?.askCurrent() }
        return true
    }

    func interruption(began: Bool) {
        if began {
            // 전화나 시리: 엔진은 시스템이 멈춘다
            guard phase != .done, phase != .idle else { return }
            engineOn = false
            if phase == .paused {
                stopSpeaking()
                stopRecognition()
                listenUntil = nil
                pausedReason = "audio"
                emitState()
            } else {
                pause(reason: "audio")
            }
            return
        }
        guard active, phase == .paused, pausedReason == "audio" else { return }
        do {
            try Self.activateSession()
            try startEngine()
        } catch {
            emitState()
            return
        }
        // 전화가 끝나면 "이어서 해"를 듣는다
        speak(key: "line:afterCall", text: line("afterCall")) { [weak self] in self?.listenForResume() }
    }

    // ───── 받아 가기 ─────

    func take() -> [[String: Any]] {
        answers.map { a in
            var out: [String: Any] = [
                "id": a.id, "questionId": a.questionId, "durationMs": a.durationMs, "speechStartMs": a.speechStartMs, "speechEndMs": a.speechEndMs,
                "transcript": a.transcript, "skipped": a.skipped, "levels": a.levels
            ]
            if let url = a.file, let data = try? Data(contentsOf: url) {
                out["audio"] = data.base64EncodedString()
                out["mime"] = "audio/mp4"
            }
            return out
        }
    }

    func ack(_ ids: [String]) {
        let done = Set(ids)
        for a in answers where done.contains(a.id) {
            if let url = a.file { try? FileManager.default.removeItem(at: url) }
        }
        answers.removeAll { done.contains($0.id) }
    }

    func addAudio(_ map: [String: Any]) {
        for (key, value) in map {
            if let s = value as? String, let data = Data(base64Encoded: s) { audioByKey[key] = data }
        }
    }

    // ───── 오디오 엔진: 한 번 켜면 끝까지 ─────

    private func startEngine() throws {
        if engineOn { return }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw NSError(domain: "DriveMode", code: 1) }
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            self?.onBuffer(buffer)
        }
        engine.prepare()
        try engine.start()
        engineOn = true
    }

    private func stopEngine() {
        engine.inputNode.removeTap(onBus: 0)
        if engine.isRunning { engine.stop() }
        engineOn = false
    }

    /// 오디오 스레드
    private func onBuffer(_ buffer: AVAudioPCMBuffer) {
        var db: Float = -160
        if let ch = buffer.floatChannelData, buffer.frameLength > 0 {
            let n = Int(buffer.frameLength)
            var sum: Float = 0
            for i in 0..<n { sum += ch[0][i] * ch[0][i] }
            let rms = sqrt(sum / Float(n))
            db = rms > 0 ? 20 * log10(rms) : -160
        }
        lock.lock()
        if db > peakDb { peakDb = db }
        if let f = file { try? f.write(from: buffer) }
        request?.append(buffer)
        lock.unlock()
    }

    @objc private func onEngineConfig(_ notification: Notification) {
        DispatchQueue.main.async {
            guard self.active, self.engineOn else { return }
            // 블루투스가 붙거나 떨어지면 입력 형식이 바뀐다. 다시 켜고, 말하던 답은 질문부터 다시
            self.engineOn = false
            do {
                try self.startEngine()
            } catch {
                self.pause(reason: "audio")
                return
            }
            if self.phase == .recording {
                self.discardRecording()
                self.askCurrent()
            }
        }
    }

    // ───── 100ms마다: 말 멈춤, 시간, 말 명령 ─────

    private func startTick() {
        tick?.invalidate()
        let t = Timer(timeInterval: 0.1, repeats: true) { [weak self] _ in self?.onTick() }
        RunLoop.main.add(t, forMode: .common)
        tick = t
    }

    private func onTick() {
        lock.lock()
        let db = peakDb
        peakDb = -160
        lock.unlock()

        if phase == .paused, let until = listenUntil, Date() > until {
            // 오래 멈춰 두면 마이크를 끈다 (거래처에 들어가서도 계속 듣지 않게)
            listenUntil = nil
            stopRecognition()
            stopEngine()
            tick?.invalidate()
            tick = nil
            active = false
            emitState()
            return
        }

        let quietMs = Date().timeIntervalSince(heardAt) * 1000
        if phase == .thinking || phase == .paused {
            let hit = findCommand(heard)
            if let c = hit.command, hit.only, listenFor.contains(c), quietMs > 600 { return onCommand(c, hit: hit) }
            // 명령이 아닌 말이 길게 쌓이면 받아쓰기를 새로 시작한다 (옆 사람 말, 라디오)
            if heard.count > 40 { restartTask() }
            return
        }
        guard phase == .recording else { return }

        let elapsed = Date().timeIntervalSince(recStart) * 1000
        // 차 소음에 맞춰 바닥 소리를 천천히 따라가고, 그보다 9dB 크면 말소리로 본다
        if db < noiseFloor { noiseFloor = db } else { noiseFloor = min(db, noiseFloor + 0.05) }
        let speaking = db > noiseFloor + 9 && db > -55
        if speaking {
            spokeMs += 100
            if firstSpeech < 0 { firstSpeech = elapsed }
            lastSpeech = elapsed
        }
        levels.append(Double(max(0, min(1, (db + 60) / 60))))
        let silentMs = lastSpeech < 0 ? elapsed : elapsed - lastSpeech

        let hit = findCommand(heardAll())
        // 명령을 말하고 잠깐 조용해지면 처리한다 (말하는 중간에 끊지 않게)
        if let c = hit.command, c != "resume", quietMs > (hit.only ? 1000 : 700) {
            return onCommand(c, hit: hit)
        }
        if spokeMs >= minSpeechMs && silentMs >= silenceEndMs { return endAnswer(skipped: false) }
        if spokeMs < minSpeechMs && elapsed >= noSpeechMs { return endAnswer(skipped: true) }
        if pos < items.count && elapsed >= items[pos].maxAnswerMs { return endAnswer(skipped: false) }
    }

    private func onCommand(_ c: String, hit: (command: String?, answer: String, only: Bool)) {
        switch (phase, c) {
        case (.recording, "next"):
            // 답을 말한 뒤 "다음 질문"이면 답으로, 답 없이 말하면 넘긴다
            endAnswer(skipped: Self.syllables(hit.answer) < 10)
        case (.recording, "repeat"):
            discardRecording()
            askCurrent()
        case (.recording, "pause"), (.thinking, "pause"):
            pause(reason: "voice")
        case (.thinking, "next"):
            release(holdId)
        case (.paused, "resume"):
            _ = resume(items: nil)
        default:
            break
        }
    }

    // ───── 기기 받아쓰기: 말 명령만 찾는다 (답 받아쓰기는 웹이 서버로) ─────

    private func startRecognition(_ accept: Set<String>) {
        stopRecognition()
        listenFor = accept
        heardBefore = ""
        heard = ""
        heardAt = Date()
        listenRestarts = 0
        beginTask()
    }

    private func beginTask() {
        guard speechOk, let rec = recognizer, rec.isAvailable, listenRestarts < 40 else { return }
        listenRestarts += 1
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        // 기기 안에서 받아쓰면 인터넷 없이, 1분 제한 없이 듣는다
        if rec.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
        lock.lock()
        request = req
        lock.unlock()
        task = rec.recognitionTask(with: req) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self, self.request === req else { return }
                if let r = result {
                    self.heard = r.bestTranscription.formattedString
                    self.heardAt = Date()
                }
                if error != nil || result?.isFinal == true {
                    // 받아쓰기 한 번이 끝나도(1분 제한, 오류) 듣는 중이면 이어서 듣는다
                    self.heardBefore = [self.heardBefore, self.heard].filter { !$0.isEmpty }.joined(separator: " ")
                    self.heard = ""
                    self.lock.lock()
                    self.request = nil
                    self.lock.unlock()
                    self.task = nil
                    if !self.listenFor.isEmpty { self.beginTask() }
                }
            }
        }
    }

    private func restartTask() {
        task?.cancel()
        task = nil
        lock.lock()
        request?.endAudio()
        request = nil
        lock.unlock()
        heard = ""
        heardBefore = ""
        heardAt = Date()
        beginTask()
    }

    private func stopRecognition() {
        listenFor = []
        task?.cancel()
        task = nil
        lock.lock()
        request?.endAudio()
        request = nil
        lock.unlock()
        heard = ""
        heardBefore = ""
    }

    private func heardAll() -> String {
        [heardBefore, heard].filter { !$0.isEmpty }.joined(separator: " ")
    }

    private func loadCommands(_ table: [String: Any]?) {
        rules = []
        for r in (table?["rules"] as? [[String: Any]]) ?? [] {
            guard let c = r["command"] as? String, let p = r["pattern"] as? String, let re = try? NSRegularExpression(pattern: p) else { continue }
            rules.append((c, re, (r["edge"] as? Bool) ?? false))
        }
        lead = Set((table?["lead"] as? [String]) ?? [])
        maxWords = (table?["maxWords"] as? Int) ?? 5
    }

    /// packages/core findDriveCommand와 같은 순서: 명령만 말했는지 → 답 끝의 분명한 명령 → 답 앞의 분명한 명령
    private func findCommand(_ text: String) -> (command: String?, answer: String, only: Bool) {
        let punct = CharacterSet(charactersIn: ".,!?…~\"“”‘’")
        let ws = text.components(separatedBy: punct).joined(separator: " ").split(whereSeparator: { $0.isWhitespace }).map(String.init)
        var i = 0
        var j = ws.count
        while i < j && lead.contains(ws[i]) { i += 1 }
        while j > i && lead.contains(ws[j - 1]) { j -= 1 }
        let core = Array(ws[i..<j])
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !core.isEmpty, !rules.isEmpty else { return (nil, trimmed, false) }
        if core.count <= maxWords, let c = match(core.joined(), edgeOnly: false) { return (c, "", true) }
        let most = min(maxWords, core.count - 1)
        if most >= 1 {
            for k in stride(from: most, through: 1, by: -1) {
                if let c = match(core.suffix(k).joined(), edgeOnly: true) { return (c, core.dropLast(k).joined(separator: " "), false) }
            }
            for k in stride(from: most, through: 1, by: -1) {
                if let c = match(core.prefix(k).joined(), edgeOnly: true) { return (c, core.dropFirst(k).joined(separator: " "), false) }
            }
        }
        return (nil, trimmed, false)
    }

    private func match(_ joined: String, edgeOnly: Bool) -> String? {
        let drop = CharacterSet(charactersIn: ".,!?…~\"'“”‘’()·-").union(.whitespacesAndNewlines)
        let s = joined.unicodeScalars.filter { !drop.contains($0) }.map(String.init).joined()
        let range = NSRange(s.startIndex..., in: s)
        for r in rules where !edgeOnly || r.edge {
            if r.re.firstMatch(in: s, range: range) != nil { return r.command }
        }
        return nil
    }

    /// 한글 음절 수 (영어는 낱말 하나를 두 음절로 친다)
    static func syllables(_ text: String) -> Int {
        var n = 0
        for u in text.unicodeScalars where (0xAC00...0xD7A3).contains(u.value) { n += 1 }
        let latin = text.split(whereSeparator: { !$0.isLetter || !$0.isASCII }).count
        return n + latin * 2
    }

    // ───── 읽어 주기: 서버 목소리를 미리 받아 두고, 없으면 기기 목소리 ─────

    private func line(_ key: String) -> String {
        lines[key] ?? ""
    }

    private func speak(key: String, text: String, voice: Int = 0, then: @escaping () -> Void) {
        stopSpeaking()
        speakToken += 1
        let token = speakToken
        let finish = { [weak self] in
            guard let self = self, self.speakToken == token else { return }
            self.speakToken += 1
            self.speakTimer?.invalidate()
            self.speakTimer = nil
            self.speakDone = nil
            then()
        }
        speakDone = finish
        var limit = max(4.0, Double(text.count) * 0.3 + 3)
        if let data = audioByKey[key], let p = try? AVAudioPlayer(data: data) {
            p.delegate = self
            player = p
            limit = p.duration + 3
            if !p.play() { return finish() }
        } else if !text.isEmpty {
            let u = AVSpeechUtterance(string: text)
            u.voice = AVSpeechSynthesisVoice(language: lang == "en" ? "en-US" : "ko-KR")
            u.rate = AVSpeechUtteranceDefaultSpeechRate
            u.pitchMultiplier = [1.0, 1.15, 0.85, 1.05][voice % 4]
            synth.speak(u)
        } else {
            return finish()
        }
        // 끝났다는 알림이 오지 않아도 멈춰 서지 않게
        speakTimer = Timer.scheduledTimer(withTimeInterval: limit, repeats: false) { _ in finish() }
    }

    private func stopSpeaking() {
        speakToken += 1
        speakDone = nil
        speakTimer?.invalidate()
        speakTimer = nil
        player?.stop()
        player = nil
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { if player === self.player { self.speakDone?() } }
    }

    func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        DispatchQueue.main.async { if player === self.player { self.speakDone?() } }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { self.speakDone?() }
    }

    // ───── 도우미 ─────

    private static func item(_ raw: [String: Any]) -> Item? {
        guard let id = raw["id"] as? String, let qid = raw["questionId"] as? String, let text = raw["text"] as? String else { return nil }
        return Item(id: id, questionId: qid, text: text, voice: (raw["voice"] as? Int) ?? 0, maxAnswerMs: num(raw["maxAnswerMs"]) ?? 165000)
    }

    private static func num(_ v: Any?) -> Double? {
        if let d = v as? Double { return d }
        if let i = v as? Int { return Double(i) }
        if let n = v as? NSNumber { return n.doubleValue }
        return nil
    }

    private static func askMic(_ done: @escaping (Bool) -> Void) {
        AVAudioSession.sharedInstance().requestRecordPermission { ok in DispatchQueue.main.async { done(ok) } }
    }

    private static func askSpeech(_ done: @escaping (Bool) -> Void) {
        SFSpeechRecognizer.requestAuthorization { status in DispatchQueue.main.async { done(status == .authorized) } }
    }
}
