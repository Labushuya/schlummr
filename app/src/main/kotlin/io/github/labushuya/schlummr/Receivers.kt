package io.github.labushuya.schlummr

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.Locale

/** Tasten in den laufenden Benachrichtigungen und in den Widgets. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        when {
            action.startsWith(WIDGET) -> tapped(context, action.removePrefix(WIDGET))
            action == GIVEN -> given(context, intent)
            else -> change(context, action, intent.getStringExtra("id") ?: return)
        }
    }

    /** Tasten der Widgets, siehe Widgets.kt. Jede trägt sofort ein, ohne die App zu öffnen. */
    private fun tapped(context: Context, command: String) {
        val sleep = Live.running(context, "sleep")
        val feed = Live.running(context, "breast")
        when (command) {
            "SLEEP" -> if (sleep == null) enter(context, "sleep", JSONObject(), "sleep")
            "WAKE" -> if (sleep != null) change(context, STOP_SLEEP, sleep, "sleep")
            "LEFT", "RIGHT" -> if (feed == null) enter(context, "breast", Edits.firstSide(if (command == "LEFT") "L" else "R", System.currentTimeMillis()), "breast")
            "SWAP" -> if (feed != null) change(context, SWITCH_SIDE, feed)
            "DONE" -> if (feed != null) change(context, FINISH_FEED, feed, "breast")
            "SAVE" -> WidgetTaps.panel(context, System.currentTimeMillis())?.let { enter(context, "bottle", JSONObject().put("ml", it.optInt("ml")).put("what", it.optString("what")), "bottle") }
            "TASTE", "SOME", "LOTS" -> enter(context, "solid", solid(context, command.lowercase(Locale.ROOT)), "solid")
            // Kleine Widgets ohne Platz für eine Auswahl nehmen, was üblich ist. Auf der Taste steht, was eingetragen wird.
            "BREASTNOW" -> if (feed == null) enter(context, "breast", Edits.firstSide(WidgetTaps.usualSide(context), System.currentTimeMillis()), "breast")
            "BOTTLENOW" -> enter(context, "bottle", WidgetTaps.usualBottle(context), "bottle")
            "SOLIDNOW" -> enter(context, "solid", solid(context, "some"), "solid")
            "UNDO" -> WidgetTaps.undo(context)
            // Ab hier nur die Anzeige
            "BREAST", "BOTTLE", "SOLID" -> WidgetTaps.open(context, command.lowercase(Locale.ROOT))
            "LESS" -> WidgetTaps.step(context, -10)
            "MORE" -> WidgetTaps.step(context, 10)
            "CLOSE" -> WidgetTaps.close(context)
            else -> out(context, command)
        }
        Widgets.update(context)
    }

    /** WET und DIRTY. Mit Töpfchen öffnen sie erst die Auswahl, dann steht der Ort dahinter: WETPOTTY, DIRTYMISSED. NOW nimmt den letzten Ort. */
    private fun out(context: Context, command: String) {
        val key = listOf("WET", "DIRTY").find { command.startsWith(it) } ?: return
        val usual = WidgetTaps.usualPlace(context)
        val rest = command.removePrefix(key).lowercase(Locale.ROOT)
        if (rest.isEmpty() && usual.isNotEmpty()) return WidgetTaps.open(context, key.lowercase(Locale.ROOT))
        enter(context, "diaper", Edits.out(key == "DIRTY", if (rest.isEmpty() || rest == "now") usual else rest), key.lowercase(Locale.ROOT))
    }

    private fun solid(context: Context, amount: String) = Edits.solid(amount, Live.current(context).optJSONObject("widget")?.optJSONArray("meals"), System.currentTimeMillis())

    /** „Gegeben“ in der Erinnerung an ein Medikament. */
    private fun given(context: Context, intent: Intent) {
        val tag = intent.getStringExtra("tag") ?: return
        val child = intent.getStringExtra("child") ?: return
        val entry = runCatching { JSONObject(intent.getStringExtra("entry").orEmpty()) }.getOrNull() ?: return
        // Doppelt getippt oder inzwischen vom anderen Handy eingetragen
        if (!Live.afterGiven(context, tag)) return
        enter(context, "med", entry, null, child)
    }

    /** Neuer Eintrag aus dem Widget oder einer Erinnerung. @param key Taste im Widget, die ihn wieder zurücknimmt */
    private fun enter(context: Context, type: String, data: JSONObject, key: String?, child: String? = Live.widgetChild(context)) {
        if (child == null || (key != null && WidgetTaps.twice(context, key))) return
        val db = Db.get(context)
        val id = ByteArray(12).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        val rec = Edits.create(id, child, type, System.currentTimeMillis(), data, db.text("deviceId"))
        val list = JSONArray().put(rec)
        db.markDirty(id, null)
        db.put(list)
        if (key != null) {
            WidgetTaps.close(context)
            WidgetTaps.remember(context, key, rec, null, Live.current(context))
            Live.afterEntry(context, rec)
        }
        MainActivity.notifyRecords(list)
        Background.now(context)
    }

    /** @param key wie bei enter() */
    private fun change(context: Context, action: String, id: String, key: String? = null) {
        if (key != null && WidgetTaps.twice(context, key)) return
        val db = Db.get(context)
        val rec = db.get(id)
        if (rec == null || !Edits.isOpen(rec)) {
            // Schon anderswo beendet, etwa auf dem zweiten Handy.
            return Live.refresh(context)
        }
        val now = System.currentTimeMillis()
        val changed = when (action) {
            STOP_SLEEP -> Edits.stopSleep(rec, now)
            SWITCH_SIDE -> Edits.switchSide(rec, now)
            FINISH_FEED -> Edits.finishFeed(rec, now)
            else -> return
        }
        val list = JSONArray().put(changed)
        db.markDirty(id, rec)
        db.put(list)
        if (key != null) WidgetTaps.remember(context, key, changed, rec, Live.current(context))
        if (action == STOP_SLEEP) Live.afterSleepStopped(context, changed) else Live.afterFeedChanged(context, changed, now)
        MainActivity.notifyRecords(list)
        Background.now(context)
    }

    companion object {
        /** Davor, dahinter der Befehl aus tapped() */
        const val WIDGET = "io.github.labushuya.schlummr.WIDGET_"
        const val STOP_SLEEP = "io.github.labushuya.schlummr.STOP_SLEEP"
        const val SWITCH_SIDE = "io.github.labushuya.schlummr.SWITCH_SIDE"
        const val FINISH_FEED = "io.github.labushuya.schlummr.FINISH_FEED"
        const val GIVEN = "io.github.labushuya.schlummr.GIVEN"
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra("key") ?: return
        fun text(name: String) = intent.getStringExtra(name).orEmpty()
        val tag = text("tag").ifEmpty { key }
        Live.showReminder(context, tag, text("title"), text("text"), text("what").ifEmpty { "show" }, text("child"), text("entry"))
        Live.afterReminderShown(context, key, tag)
        // Gleich abgleichen: Hat das andere Handy die Gabe schon eingetragen, verschwindet die Meldung wieder. Und die nächsten Zeiten sind gestellt.
        if (tag.startsWith(Live.MED)) Background.now(context)
    }
}

/** Nach Neustart oder App-Update sind Alarme und Benachrichtigungen weg und müssen neu gesetzt werden. Nach der Freigabe auch, damit sie pünktlich sind. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED -> {
                Live.refresh(context)
                Background.plan(context)
            }
            AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED -> Live.refresh(context)
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                Live.refresh(context)
                Background.plan(context)
                // Die neue Fassung rechnet Timer, Erinnerungen und Widget einmal frisch aus
                Background.now(context)
                if (Updater.SUPPORTED) Live.showUpdated(context)
            }
        }
    }
}
