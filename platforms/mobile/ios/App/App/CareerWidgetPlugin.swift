import Capacitor
import UIKit
import WidgetKit

/// 홈 화면 위젯과 웹 화면을 잇는 로컬 플러그인.
/// - update: 웹이 만든 요약(JSON)을 App Group 저장소에 쓰고 위젯을 다시 그린다
/// - widgetOpen 이벤트: 위젯을 눌러 앱이 열리면 웹에 열 화면을 알려 준다
@objc(CareerWidgetPlugin)
public class CareerWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CareerWidgetPlugin"
    public let jsName = "CareerWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    static let appGroup = "group.app.careercenter.mobile"
    static let summaryKey = "widget.summary"
    static let avatarKey = "widget.avatar"
    static let avatarFile = "widget-avatar.png"

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(onOpenURL(_:)), name: .capacitorOpenURL, object: nil)
        // 위젯을 눌러 앱이 처음 켜진 경우
        DispatchQueue.main.async {
            if let url = SceneDelegateProxy.shared.lastURL { self.open(url) }
        }
    }

    @objc func onOpenURL(_ notification: Notification) {
        guard let object = notification.object as? [String: Any], let url = object["url"] as? URL else { return }
        open(url)
    }

    /// careercenter://widget/inbox → "inbox"
    private func open(_ url: URL) {
        guard url.scheme == "careercenter", url.host == "widget" else { return }
        let route = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        notifyListeners("widgetOpen", data: ["route": route.isEmpty ? "today" : route], retainUntilConsumed: true)
    }

    @objc func update(_ call: CAPPluginCall) {
        guard let summary = call.getString("summary"), let defaults = UserDefaults(suiteName: Self.appGroup) else {
            call.reject("위젯 저장소를 열지 못했어요.")
            return
        }
        defaults.set(summary, forKey: Self.summaryKey)
        if let data = summary.data(using: .utf8),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let look = json["look"] as? String,
           let stage = json["stage"] as? Int {
            copyAvatar(look: look, stage: stage, defaults: defaults)
        }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    /// 웹 그림(public/assets/avatar)을 작게 줄여 위젯이 읽을 수 있는 App Group 폴더에 둔다
    private func copyAvatar(look: String, stage: Int, defaults: UserDefaults) {
        let name = "\(look)-\(max(0, min(4, stage)))"
        guard defaults.string(forKey: Self.avatarKey) != name,
              let source = Bundle.main.url(forResource: name, withExtension: "webp", subdirectory: "public/assets/avatar"),
              let image = UIImage(contentsOfFile: source.path),
              let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.appGroup) else { return }
        let height: CGFloat = 300
        let size = CGSize(width: image.size.width * height / image.size.height, height: height)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        guard let png = small.pngData() else { return }
        do {
            try png.write(to: folder.appendingPathComponent(Self.avatarFile), options: .atomic)
            defaults.set(name, forKey: Self.avatarKey)
        } catch {
            CAPLog.print("위젯 그림 저장 실패", error.localizedDescription)
        }
    }
}
