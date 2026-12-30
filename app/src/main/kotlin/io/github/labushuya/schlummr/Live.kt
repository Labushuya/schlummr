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
    private const val KEY = "live"

    /** Anfang der Kennung bei Medikamenten, siehe js/live.js */
    const val MED = "med."

    /** Was gerade angezeigt wird und welche Alarme gestellt sind, um Überzähliges wieder wegzunehmen. */
    private const val SHOWN = "liveShown"
    private const val ALARMS = "liveAlarms"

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
        // Bis 0.4.1 trugen die Benachrichtigungen noch kein Kind
        if (Db.get(context).getKv(SHOWN) == null) for (id in listOf(NOTE_SLEEP, NOTE_FEED)) nm.cancel(id)
        val timers = live.optJSONArray("timers") ?: JSONArray()
        // Je Kind höchstens ein Schlaf- und ein Stilltimer
        val shown = HashSet<String>()
        for (i in 0 until timers.length()) {
            val t = timers.getJSONObject(i)
            val isSleep = t.optString("kind") == "sleep"
            val note = if (isSleep) NOTE_SLEEP else NOTE_FEED
            nm.notify(t.optString("child"), note, timerNote(context, t, isSleep))
            shown += "$note|${t.optString("child")}"
        }
        for (old in remembered(context, SHOWN) - shown) nm.cancel(old.substringAfter('|'), old.substringBefore('|').toInt())
        remember(context, SHOWN, shown)
        clearGiven(nm, live.optJSONArray("due") ?: JSONArray())
        schedule(context, live.optJSONArray("reminders") ?: JSONArray())
        TodayWidget.update(context, live.optJSONObject("widget"))
    }

    /** Gemeldete Medikamente, die inzwischen gegeben sind, etwa vom anderen Handy aus. */
    private fun clearGiven(nm: NotificationManager, due: JSONArray) {
        val open = (0 until due.length()).mapTo(HashSet()) { due.getString(it) }
        for (n in nm.activeNotifications) if (n.id == NOTE_REMINDER && n.tag.orEmpty().startsWith(MED) && n.tag !in open) nm.cancel(n.tag, n.id)
    }

    private fun remembered(context: Context, key: String): Set<String> {
        val list = Db.get(context).getKv(key)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: return emptySet()
        return (0 until list.length()).mapTo(HashSet()) { list.getString(it) }
    }

    private fun remember(context: Context, key: String, now: Set<String>) {
        if (now != remembered(context, key) || Db.get(context).getKv(key) == null) Db.get(context).setKv(key, JSONArray(now.toList()).toString())
    }

    private fun timerNote(context: Context, t: JSONObject, isSleep: Boolean): Notification {
        val running = t.optBoolean("running", true)
        val id = t.getString("id")
        val child = t.optString("child")
        val b = Notification.Builder(context, CHANNEL_TIMER)
            .setSmallIcon(R.drawable.ic_stat)
            .setColor(context.getColor(R.color.sleep))
            .setContentTitle(t.optString("title"))
            .setContentText(t.optString("text"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(running)
            .setUsesChronometer(running)
            .setContentIntent(open(context, "show", child))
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
        val pi = PendingIntent.getBroadcast(context, "$action $id".hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat), context.getString(label), pi).build()
    }

    /** App öffnen, optional gleich mit einer Aktion (show, sleep, feed, diaper, health) für ein bestimmtes Kind. */
    fun open(context: Context, what: String?, child: String = ""): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .setAction(if (what == null) Intent.ACTION_MAIN else MainActivity.ACTION_SHORTCUT)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (what != null) intent.putExtra("what", what).putExtra("child", child)
        return PendingIntent.getActivity(context, "${what ?: "open"} $child".hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun alarm(context: Context, key: String) = Intent(context, ReminderReceiver::class.java).setAction("reminder.$key").putExtra("key", key)

    @SuppressLint("MissingPermission")
    private fun schedule(context: Context, reminders: JSONArray) {
        val am = context.getSystemService(AlarmManager::class.java)
        val now = System.currentTimeMillis()
        val wanted = HashSet<String>()
        for (i in 0 until reminders.length()) {
            val r = reminders.getJSONObject(i)
            val key = r.optString("key")
            if (key.isEmpty()) continue
            wanted += key
            // Schon fällig: Der Alarm hat ausgelöst oder kommt gleich, also nichts anfassen.
            if (r.optLong("at") <= now) continue
            val intent = alarm(context, key)
            for (k in listOf("title", "text", "child", "what", "tag", "entry")) intent.putExtra(k, r.optString(k))
            val pi = PendingIntent.getBroadcast(context, key.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val at = r.getLong("at")
            // Ohne die Freigabe „Wecker und Erinnerungen“ darf Android etwas später auslösen.
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            }
        }
        for (key in remembered(context, ALARMS) - wanted) {
            PendingIntent.getBroadcast(context, key.hashCode(), alarm(context, key), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let {
                am.cancel(it)
                it.cancel()
            }
        }
        remember(context, ALARMS, wanted)
    }

    /** @param entry Angaben zum Medikament als JSON, dann lässt sich die Gabe gleich hier eintragen */
    fun showReminder(context: Context, tag: String, title: String, text: String, what: String, child: String, entry: String) {
        ensureChannels(context)
        val b = Notification.Builder(context, CHANNEL_REMINDER)
            .setSmallIcon(R.drawable.ic_stat)
            .setColor(context.getColor(R.color.sleep))
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(open(context, what, child))
        if (entry.isNotEmpty()) {
            val given = Intent(context, ActionReceiver::class.java).setAction(ActionReceiver.GIVEN).putExtra("tag", tag).putExtra("child", child).putExtra("entry", entry)
            val pi = PendingIntent.getBroadcast(context, "given $tag".hashCode(), given, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            b.addAction(Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat), context.getString(R.string.action_given), pi).build())
        }
        context.getSystemService(NotificationManager::class.java).notify(tag, NOTE_REMINDER, b.build())
    }

    /** Eingetragen aus der Benachrichtigung heraus. Genau rechnet danach js/background.js @return war die Gabe noch offen? */
    @Synchronized
    fun afterGiven(context: Context, tag: String): Boolean {
        context.getSystemService(NotificationManager::class.java).cancel(tag, NOTE_REMINDER)
        val live = current(context)
        val list = live.optJSONArray("due") ?: return false
        val due = (0 until list.length()).map { list.getString(it) }
        if (tag !in due) return false
        Db.get(context).setKv(KEY, live.put("due", JSONArray(due.filter { it != tag })).toString())
        return true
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

    /** Läuft beim Kind im Widget gerade ein Schlaf, seine Kennung. */
    fun runningSleep(context: Context): String? {
        val child = widgetChild(context) ?: return null
        val timers = current(context).optJSONArray("timers") ?: return null
        for (i in 0 until timers.length()) {
            val t = timers.getJSONObject(i)
            if (t.optString("kind") == "sleep" && t.optString("child") == child) return t.getString("id")
        }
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
            val child = rec.getString("child")
            timers.put(JSONObject().put("kind", "sleep").put("id", rec.getString("id")).put("child", child).put("title", title).put("text", context.getString(R.string.since, clock)).put("base", start).put("running", true))
            live.put("timers", timers)
            live.put("reminders", without(live.optJSONArray("reminders"), "key", "sleep.$child"))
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
        val child = rec.getString("child")
        val timers = live.optJSONArray("timers") ?: JSONArray()
        val plan = (0 until timers.length()).map { timers.getJSONObject(it) }.find { it.optString("id") == rec.getString("id") }?.optJSONObject("afterWake")
        live.put("timers", without(timers, "id", rec.getString("id")))
        val reminders = without(without(live.optJSONArray("reminders"), "key", "sleep.$child"), "key", "long.$child")
        val end = rec.getLong("end")
        if (plan != null) {
            val c = Calendar.getInstance().apply { timeInMillis = end }
            val minute = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)
            if (!Edits.inBand(minute, plan.getInt("nightFrom"), plan.getInt("nightTo"))) {
                reminders.put(
                    JSONObject().put("key", "sleep.$child").put("child", child).put("what", "show").put("at", end + plan.getLong("delay"))
                        .put("title", plan.getString("title")).put("text", plan.getString("text")),
                )
            }
        }
        live.put("reminders", reminders)
        val widget = live.optJSONObject("widget")
        if (widget?.optString("child") == child) widget.put("asleep", false).put("base", end).put("title", context.getString(R.string.widget_awake)).put("text", "")
        apply(context, live)
    }

    @Synchronized
    fun afterFeedChanged(context: Context, rec: JSONObject, now: Long) {
        val live = current(context)
        val id = rec.getString("id")
        if (!Edits.isOpen(rec)) {
            live.put("timers", without(live.optJSONArray("timers"), "id", id))
            live.put("reminders", without(live.optJSONArray("reminders"), "key", "long.${rec.optString("child")}"))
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
    fun afterReminderShown(context: Context, key: String, tag: String) {
        val live = current(context)
        if (!live.has("reminders")) return
        live.put("reminders", without(live.optJSONArray("reminders"), "key", key))
        // Ab jetzt offen, sonst räumt der nächste render() die Meldung gleich wieder weg
        if (tag.startsWith(MED)) live.put("due", (live.optJSONArray("due") ?: JSONArray()).put(tag))
        Db.get(context).setKv(KEY, live.toString())
    }

    /** Liste ohne die Einträge, bei denen `field` diesen Wert hat. */
    private fun without(list: JSONArray?, field: String, value: String): JSONArray {
        val out = JSONArray()
        if (list != null) for (i in 0 until list.length()) if (list.getJSONObject(i).optString(field) != value) out.put(list.getJSONObject(i))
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
