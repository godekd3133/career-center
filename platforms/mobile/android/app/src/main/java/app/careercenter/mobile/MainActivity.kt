package app.careercenter.mobile

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // 앱에 들어 있는 로컬 플러그인은 브리지가 만들어지기 전에 등록한다
        registerPlugin(CareerWidgetPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
