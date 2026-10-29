package app.careercenter.mobile

import android.content.Intent
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * 홈 화면 위젯과 웹 화면을 잇는 로컬 플러그인.
 * - update: 웹이 만든 요약(JSON)을 SharedPreferences에 쓰고 위젯을 다시 그린다
 * - widgetOpen 이벤트: 위젯을 눌러 앱이 열리면 웹에 열 화면을 알려 준다
 */
@CapacitorPlugin(name = "CareerWidget")
class CareerWidgetPlugin : Plugin() {
    override fun load() {
        // 위젯을 눌러 앱이 처음 켜진 경우
        activity?.intent?.let { open(it) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        open(intent)
    }

    /** careercenter://widget/inbox → "inbox" */
    private fun open(intent: Intent) {
        val uri = intent.data ?: return
        if (uri.scheme != WidgetData.SCHEME || uri.host != "widget") return
        val route = uri.path.orEmpty().trim('/').ifEmpty { "today" }
        notifyListeners("widgetOpen", JSObject().put("route", route), true)
        // 같은 인텐트로 다시 켜질 때 또 옮겨 가지 않게
        intent.data = null
    }

    @PluginMethod
    fun update(call: PluginCall) {
        val summary = call.getString("summary")
        if (summary == null) {
            call.reject("위젯 요약이 비어 있어요.")
            return
        }
        WidgetData.save(context, summary)
        CareerWidgetProvider.refreshAll(context)
        call.resolve()
    }
}
