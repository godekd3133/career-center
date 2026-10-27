import Capacitor
import UIKit

/// 앱에 들어 있는 로컬 플러그인을 브리지에 등록한다
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CareerWidgetPlugin())
    }
}
