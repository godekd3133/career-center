import AVFoundation
import Capacitor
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
/// - keepAwake: 연습하는 동안 화면이 저절로 꺼지지 않게 한다. 화면이 꺼지면 웹 화면의 마이크와 음성이 멈춘다
/// - audioSession: 차 블루투스로 질문을 듣고 말할 수 있게 오디오 세션을 녹음과 재생 겸용으로 둔다
/// - interrupted 이벤트: 전화, 시리 같은 것으로 오디오가 끊기면 웹에 알려 그 자리에서 멈추게 한다
@objc(DriveModePlugin)
public class DriveModePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DriveModePlugin"
    public let jsName = "DriveMode"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "audioSession", returnType: CAPPluginReturnPromise)
    ]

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
        let session = AVAudioSession.sharedInstance()
        do {
            if on {
                // 블루투스(차 오디오)로도 듣고 말하게, 다른 앱 소리(음악, 네비)는 끄지 않고 줄인다
                try session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.allowBluetooth, .allowBluetoothA2DP, .defaultToSpeaker, .duckOthers])
                try session.setActive(true)
            } else {
                try session.setActive(false, options: .notifyOthersOnDeactivation)
            }
            call.resolve()
        } catch {
            call.reject("오디오를 준비하지 못했어요.")
        }
    }

    @objc func onInterruption(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw),
              type == .began else { return }
        notifyListeners("interrupted", data: ["reason": "interruption"])
    }

    @objc func onRouteChange(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: raw),
              reason == .oldDeviceUnavailable else { return }
        // 차에서 내리며 블루투스가 끊기면 멈춘다
        notifyListeners("interrupted", data: ["reason": "route"])
    }
}
