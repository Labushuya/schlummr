package io.github.labushuya.schlummr

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/** Startbildschirm-Widget: Zustand, Stoppuhr, letzter Eintrag. Schlaf und Windeln trägt es selbst ein, Trinken öffnet die App. */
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
            val note = state?.optString("note").orEmpty()
            v.setTextViewText(R.id.w_note, note)
            v.setViewVisibility(R.id.w_note, if (note.isEmpty()) View.GONE else View.VISIBLE)
            val others = state?.optString("others").orEmpty()
            v.setTextViewText(R.id.w_others, others)
            v.setViewVisibility(R.id.w_others, if (others.isEmpty()) View.GONE else View.VISIBLE)
            v.setOnClickPendingIntent(R.id.w_feed, Live.open(context, "feed"))
            // Ohne Kind gibt es noch nichts einzutragen
            val ready = !state?.optString("child").isNullOrEmpty()
            v.setOnClickPendingIntent(R.id.w_sleep, if (ready) entry(context, ActionReceiver.WIDGET_SLEEP) else Live.open(context, null))
            v.setOnClickPendingIntent(R.id.w_wet, if (ready) entry(context, ActionReceiver.WIDGET_WET) else Live.open(context, null))
            v.setOnClickPendingIntent(R.id.w_dirty, if (ready) entry(context, ActionReceiver.WIDGET_DIRTY) else Live.open(context, null))
            return v
        }

        private fun entry(context: Context, action: String): PendingIntent =
            PendingIntent.getBroadcast(context, action.hashCode(), Intent(context, ActionReceiver::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
