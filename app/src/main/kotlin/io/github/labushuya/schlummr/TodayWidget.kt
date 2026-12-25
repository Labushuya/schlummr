package io.github.labushuya.schlummr

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/** Startbildschirm-Widget: Zustand, Stoppuhr und drei Tasten, die die App an der richtigen Stelle öffnen. */
class TodayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        update(context, Live.current(context).optJSONObject("widget"))
    }

    companion object {
        fun update(context: Context, state: JSONObject?) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(context, TodayWidget::class.java))
            if (ids.isEmpty()) return
            manager.updateAppWidget(ids, views(context, state))
        }

        private fun views(context: Context, state: JSONObject?): RemoteViews {
            val v = RemoteViews(context.packageName, R.layout.widget_today)
            v.setTextViewText(R.id.w_title, state?.optString("title") ?: context.getString(R.string.app_name))
            v.setTextViewText(R.id.w_text, state?.optString("text") ?: context.getString(R.string.widget_open))
            val since = state?.optLong("base") ?: 0L
            if (since > 0) {
                val base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - since)
                v.setChronometer(R.id.w_clock, base, null, true)
                v.setViewVisibility(R.id.w_clock, View.VISIBLE)
            } else {
                v.setChronometer(R.id.w_clock, SystemClock.elapsedRealtime(), null, false)
                v.setViewVisibility(R.id.w_clock, View.GONE)
            }
            val asleep = state?.optBoolean("asleep") ?: false
            v.setTextViewText(R.id.w_sleep, context.getString(if (asleep) R.string.action_awake else R.string.sc_sleep))
            v.setOnClickPendingIntent(R.id.w_root, Live.open(context, null))
            v.setOnClickPendingIntent(R.id.w_sleep, Live.open(context, "sleep"))
            v.setOnClickPendingIntent(R.id.w_feed, Live.open(context, "feed"))
            v.setOnClickPendingIntent(R.id.w_diaper, Live.open(context, "diaper"))
            return v
        }
    }
}
