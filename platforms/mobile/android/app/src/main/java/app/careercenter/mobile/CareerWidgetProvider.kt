package app.careercenter.mobile

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.concurrent.TimeUnit

/** 앱이 써 둔 위젯 요약. 모양은 apps/web/src/lib/widget.ts의 WidgetSummary와 같다 */
data class WidgetSummary(
    val taskTitle: String?,
    val interviewCompany: String?,
    val interviewDate: String?,
    val interviewHref: String?,
    val newJobs: Int,
    val look: String,
    val stage: Int,
    val level: Int,
)

object WidgetData {
    const val SCHEME = "careercenter"
    private const val PREFS = "career_widget"
    private const val KEY = "summary"

    fun save(context: Context, json: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
    }

    fun load(context: Context): WidgetSummary? {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return null
        return try {
            val o = JSONObject(raw)
            val task = o.optJSONObject("task")
            val interview = o.optJSONObject("interview")
            WidgetSummary(
                taskTitle = task?.optString("title"),
                interviewCompany = interview?.optString("company"),
                interviewDate = interview?.optString("date"),
                interviewHref = interview?.optString("href"),
                newJobs = o.optInt("newJobs", 0),
                look = o.optString("look", "a"),
                stage = o.optInt("stage", 0).coerceIn(0, 4),
                level = o.optInt("level", 1),
            )
        } catch (e: Exception) {
            null
        }
    }

    /** 면접까지 남은 날 (오늘이면 0). 날이 바뀌어도 맞도록 위젯이 직접 센다 */
    fun daysLeft(iso: String?): Int? {
        if (iso.isNullOrEmpty()) return null
        val day = try {
            SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(iso)
        } catch (e: Exception) {
            null
        } ?: return null
        val today = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }
        return Math.round((day.time - today.timeInMillis) / TimeUnit.DAYS.toMillis(1).toDouble()).toInt()
    }

    fun ddayLabel(days: Int) = if (days == 0) "D-Day" else "D-$days"

    /** 웹 그림(assets/public/assets/avatar)을 위젯 크기로 줄여 읽는다. 위젯은 앱과 같은 APK라 바로 읽을 수 있다 */
    fun avatar(context: Context, look: String, stage: Int): Bitmap? = try {
        context.assets.open("public/assets/avatar/$look-$stage.png").use {
            BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = 2 })
        }
    } catch (e: Exception) {
        null
    }
}

/** 작은 위젯(2x2)과 중간 위젯(4x2)이 함께 쓰는 그리기 */
abstract class CareerWidgetProvider : AppWidgetProvider() {
    abstract val medium: Boolean

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val views = render(context)
        ids.forEach { manager.updateAppWidget(it, views) }
    }

    private fun open(context: Context, route: String, code: Int): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("${WidgetData.SCHEME}://widget/$route"), context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun render(context: Context): RemoteViews {
        val v = RemoteViews(context.packageName, if (medium) R.layout.widget_medium else R.layout.widget_small)
        val base = if (medium) 200 else 100
        v.setOnClickPendingIntent(R.id.widget_root, open(context, "today", base))
        val s = WidgetData.load(context)
        if (s == null) {
            v.setViewVisibility(R.id.widget_content, View.GONE)
            v.setViewVisibility(R.id.widget_empty, View.VISIBLE)
            return v
        }
        v.setViewVisibility(R.id.widget_content, View.VISIBLE)
        v.setViewVisibility(R.id.widget_empty, View.GONE)
        WidgetData.avatar(context, s.look, s.stage)?.let { v.setImageViewBitmap(R.id.widget_avatar, it) }
        v.setTextViewText(R.id.widget_level, "Lv.${s.level}")
        v.setTextViewText(R.id.widget_task, s.taskTitle ?: context.getString(R.string.widget_task_done))
        val days = WidgetData.daysLeft(s.interviewDate)?.takeIf { it >= 0 }
        if (medium) {
            if (days != null) {
                v.setViewVisibility(R.id.widget_dday_row, View.VISIBLE)
                v.setTextViewText(R.id.widget_dday_label, context.getString(R.string.widget_interview, s.interviewCompany))
                v.setTextViewText(R.id.widget_dday, WidgetData.ddayLabel(days))
                val route = s.interviewHref?.removePrefix("#/") ?: "today"
                v.setOnClickPendingIntent(R.id.widget_dday_row, open(context, route, base + 1))
            } else {
                v.setViewVisibility(R.id.widget_dday_row, View.GONE)
            }
            v.setTextViewText(R.id.widget_jobs, if (s.newJobs > 0) context.getString(R.string.widget_jobs_count, s.newJobs) else context.getString(R.string.widget_jobs_none))
            v.setOnClickPendingIntent(R.id.widget_jobs_row, open(context, "inbox", base + 2))
        } else {
            // 작은 위젯은 한 줄만: 면접이 잡혀 있으면 D-day, 아니면 새 공고 수
            val line = when {
                days != null -> WidgetData.ddayLabel(days)
                s.newJobs > 0 -> context.getString(R.string.widget_jobs_short, s.newJobs)
                else -> null
            }
            v.setViewVisibility(R.id.widget_badge_line, if (line == null) View.GONE else View.VISIBLE)
            v.setTextViewText(R.id.widget_badge_line, line ?: "")
        }
        return v
    }

    companion object {
        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            listOf(CareerWidgetSmall::class.java, CareerWidgetMedium::class.java).forEach { cls ->
                val ids = manager.getAppWidgetIds(ComponentName(context, cls))
                if (ids.isNotEmpty()) {
                    context.sendBroadcast(Intent(context, cls).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids))
                }
            }
        }
    }
}

class CareerWidgetSmall : CareerWidgetProvider() {
    override val medium = false
}

class CareerWidgetMedium : CareerWidgetProvider() {
    override val medium = true
}
