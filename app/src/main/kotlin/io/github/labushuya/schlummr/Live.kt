package io.github.labushuya.schlummr

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Alles, was außerhalb der geöffneten App sichtbar ist: laufende Timer als Benachrichtigung,
 * geplante Erinnerungen und das Widget. Die Oberfläche liefert den gewünschten Zustand als JSON
 * (js/live.js), hier wird er hergestellt. So braucht es keinen Dienst, der dauernd läuft.
 */
object Live {
    private const val CHANNEL_TIMER = "timer"
    private const val CHANNEL_REMINDER = "reminder"
    private const val NOTE_SLEEP = 101
    private const val NOTE_FEED = 102
    private const val NOTE_REMINDER = 200
    private const val NOTE_UPDATED = 300
    private val REMINDER_IDS = intArrayOf(1, 2)
    private const val KEY = "live"

    /** Neuen Zustand merken und herstellen. */
    @Synchronized
    fun apply(context: Context, live: JSONObject) {
        Db.get(context).setKv(KEY, live.toString())
        render(context, live)
    }

    fun current(context: Context): JSONObject =
        Db.get(context).getKv(KEY)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject()

    /** Nach Neustart, Update oder geänderten Rechten. */
    @Synchronized
    fun refresh(context: Context) = render(context, current(context))

    private fun render(context: Context, live: JSONObject) {
        ensureChannels(context)
        val nm = context.getSystemService(NotificationManager::class.java)
        val timers = live.optJSONArray("timers") ?: JSONArray()
        var sleep = false
        var feed = false
        for (i in 0 until timers.length()) {
            val t = timers.getJSONObject(i)
            if (t.optString("kind") == "sleep") {
                sleep = true
                nm.notify(NOTE_SLEEP, timerNote(context, t, isSleep = true))
            } else {
                feed = true
                nm.notify(NOTE_FEED, timerNote(context, t, isSleep = false))
            }
        }
        if (!sleep) nm.cancel(NOTE_SLEEP)
        if (!feed) nm.cancel(NOTE_FEED)
        schedule(context, live.optJSONArray("reminders") ?: JSONArray())
        TodayWidget.update(context, live.optJSONObject("widget"))
    }

    private fun timerNote(context: Context, t: JSONObject, isSleep: Boolean): Notification {
        val running = t.optBoolean("running", true)
        val id = t.getString("id")
        val b = Notification.Builder(context, CHANNEL_TIMER)
            .setSmallIcon(R.drawable.ic_stat)
            .setColor(context.getColor(R.color.sleep))
            .setContentTitle(t.optString("title"))
            .setContentText(t.optString("text"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(running)
            .setUsesChronometer(running)
            .setContentIntent(open(context, null))
        if (running) b.setWhen(t.getLong("base"))
        if (Build.VERSION.SDK_INT >= 31) {
            b.setCategory(Notification.CATEGORY_STOPWATCH)
        }
        if (isSleep) {
            b.addAction(action(context, R.string.action_awake, ActionReceiver.STOP_SLEEP, id))
        } else {
            b.addAction(action(context, if (running) R.string.action_switch else R.string.action_continue, ActionReceiver.SWITCH_SIDE, id))
            b.addAction(action(context, R.string.action_done, ActionReceiver.FINISH_FEED, id))
        }
        return b.build()
    }

    private fun action(context: Context, label: Int, action: String, id: String): Notification.Action {
        val intent = Intent(context, ActionReceiver::class.java).setAction(action).putExtra("id", id)
        val pi = PendingIntent.getBroadcast(context, action.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat), context.getString(label), pi).build()
    }

    /** App öffnen, optional gleich mit einer Aktion (sleep, feed, diaper). */
    fun open(context: Context, what: String?): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .setAction(if (what == null) Intent.ACTION_MAIN else MainActivity.ACTION_SHORTCUT)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (what != null) intent.putExtra("what", what)
        return PendingIntent.getActivity(context, (what ?: "open").hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    @SuppressLint("MissingPermission")
    private fun schedule(context: Context, reminders: JSONArray) {
        val am = context.getSystemService(AlarmManager::class.java)
        val now = System.currentTimeMillis()
        for (id in REMINDER_IDS) {
            var r: JSONObject? = null
            for (i in 0 until reminders.length()) {
                val x = reminders.getJSONObject(i)
                if (x.optInt("id") == id) r = x
            }
            val intent = Intent(context, ReminderReceiver::class.java).setAction("reminder.$id").putExtra("id", id)
            if (r == null) {
                PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let {
                    am.cancel(it)
                    it.cancel()
                }
                continue
            }
            // Schon fällig: Der Alarm hat ausgelöst oder kommt gleich, also nichts anfassen.
            if (r.optLong("at") <= now) continue
            intent.putExtra("title", r.optString("title")).putExtra("text", r.optString("text"))
            val pi = PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val at = r.getLong("at")
            // Ohne die Freigabe „Wecker und Erinnerungen“ darf Android etwas später auslösen.
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            }
        }
    }

    fun showReminder(context: Context, id: Int, title: String, text: String) {
        ensureChannels(context)
        val note = Notification.Builder(context, CHANNEL_REMINDER)
            .setSmallIcon(R.drawable.ic_stat)
            .setColor(context.getColor(R.color.sleep))
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(open(context, if (id == 2) "feed" else null))
            .build()
        context.getSystemService(NotificationManager::class.java).notify(NOTE_REMINDER + id, note)
    }

    /** Beim Aktualisieren schließt Android die App. Dieser Hinweis führt zurück. */
    fun showUpdated(context: Context) {
        ensureChannels(context)
        val note = Notification.Builder(context, CHANNEL_TIMER)
            .setSmallIcon(R.drawable.ic_stat)
            .setColor(context.getColor(R.color.sleep))
            .setContentTitle(context.getString(R.string.updated_title, BuildConfig.VERSION_NAME))
            .setContentText(context.getString(R.string.updated_text))
            .setAutoCancel(true)
            .setContentIntent(open(context, null))
            .build()
        context.getSystemService(NotificationManager::class.java).notify(NOTE_UPDATED, note)
    }

    fun clearUpdated(context: Context) = context.getSystemService(NotificationManager::class.java).cancel(NOTE_UPDATED)

    /** Läuft gerade ein Schlaf, seine Kennung. */
    fun runningSleep(context: Context): String? {
        val timers = current(context).optJSONArray("timers") ?: return null
        for (i in 0 until timers.length()) if (timers.getJSONObject(i).optString("kind") == "sleep") return timers.getJSONObject(i).getString("id")
        return null
    }

    fun widgetChild(context: Context): String? = current(context).optJSONObject("widget")?.optString("child")?.takeIf { it.isNotEmpty() }

    // ---- Zustand nach einem Tipp in Benachrichtigung oder Widget fortschreiben

    /** Sofort sichtbar machen, was im Widget eingetragen wurde. Genau rechnet danach js/background.js */
    @Synchronized
    fun afterEntry(context: Context, rec: JSONObject) {
        val live = current(context)
        val widget = live.optJSONObject("widget") ?: return
        val start = rec.getLong("start")
        val clock = SimpleDateFormat("HH:mm", Locale.GERMANY).format(Date(start))
        if (rec.getString("type") == "sleep") {
            val title = context.getString(R.string.sleeping, widget.optString("name"))
            val timers = live.optJSONArray("timers") ?: JSONArray()
            timers.put(JSONObject().put("kind", "sleep").put("id", rec.getString("id")).put("title", title).put("text", context.getString(R.string.since, clock)).put("base", start).put("running", true))
            live.put("timers", timers)
            val reminders = JSONArray()
            val old = live.optJSONArray("reminders") ?: JSONArray()
            for (i in 0 until old.length()) if (old.getJSONObject(i).optInt("id") != 1) reminders.put(old.getJSONObject(i))
            live.put("reminders", reminders)
            widget.put("title", title).put("asleep", true).put("base", start).put("text", "")
            widget.put("note", context.getString(R.string.note_sleep, clock))
        } else {
            widget.put("note", context.getString(if (rec.getJSONObject("data").optBoolean("dirty")) R.string.note_dirty else R.string.note_wet, clock))
        }
        apply(context, live)
    }

    @Synchronized
    fun afterSleepStopped(context: Context, rec: JSONObject) {
        val live = current(context)
        live.put("timers", without(live.optJSONArray("timers"), rec.getString("id")))
        val reminders = JSONArray()
        val old = live.optJSONArray("reminders") ?: JSONArray()
        for (i in 0 until old.length()) if (old.getJSONObject(i).optInt("id") != 1) reminders.put(old.getJSONObject(i))
        val end = rec.getLong("end")
        live.optJSONObject("afterWake")?.let { a ->
            val c = Calendar.getInstance().apply { timeInMillis = end }
            val minute = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)
            if (!Edits.inBand(minute, a.getInt("nightFrom"), a.getInt("nightTo"))) {
                reminders.put(JSONObject().put("id", 1).put("at", end + a.getLong("delay")).put("title", a.getString("title")).put("text", a.getString("text")))
            }
        }
        live.put("reminders", reminders)
        live.put("afterWake", JSONObject.NULL)
        live.optJSONObject("widget")?.put("asleep", false)?.put("base", end)?.put("title", context.getString(R.string.widget_awake))?.put("text", "")
        apply(context, live)
    }

    @Synchronized
    fun afterFeedChanged(context: Context, rec: JSONObject, now: Long) {
        val live = current(context)
        val id = rec.getString("id")
        if (!Edits.isOpen(rec)) {
            live.put("timers", without(live.optJSONArray("timers"), id))
        } else {
            val timers = live.optJSONArray("timers") ?: JSONArray()
            for (i in 0 until timers.length()) {
                val t = timers.getJSONObject(i)
                if (t.optString("id") != id) continue
                val side = Edits.openSide(rec)
                t.put("running", side != null).put("base", if (side != null) now - Edits.elapsed(rec, now) else 0L)
                t.put("text", context.getString(if (side == "L") R.string.side_left else R.string.side_right))
            }
        }
        apply(context, live)
    }

    @Synchronized
    fun afterReminderShown(context: Context, id: Int) {
        val live = current(context)
        val rest = JSONArray()
        val old = live.optJSONArray("reminders") ?: return
        for (i in 0 until old.length()) if (old.getJSONObject(i).optInt("id") != id) rest.put(old.getJSONObject(i))
        Db.get(context).setKv(KEY, live.put("reminders", rest).toString())
    }

    private fun without(list: JSONArray?, id: String): JSONArray {
        val out = JSONArray()
        if (list != null) for (i in 0 until list.length()) if (list.getJSONObject(i).optString("id") != id) out.put(list.getJSONObject(i))
        return out
    }

    private fun ensureChannels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_TIMER, context.getString(R.string.channel_timer), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_REMINDER, context.getString(R.string.channel_reminder), NotificationManager.IMPORTANCE_DEFAULT),
        )
    }
}
