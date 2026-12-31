package io.github.labushuya.schlummr

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom

/** Tasten in den laufenden Benachrichtigungen und im Widget. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            WIDGET_SLEEP -> Live.runningSleep(context)?.let { change(context, STOP_SLEEP, it) } ?: enter(context, "sleep", JSONObject())
            WIDGET_WET -> enter(context, "diaper", JSONObject().put("wet", true).put("dirty", false))
            WIDGET_DIRTY -> enter(context, "diaper", JSONObject().put("wet", false).put("dirty", true))
            GIVEN -> given(context, intent)
            else -> change(context, intent.action ?: return, intent.getStringExtra("id") ?: return)
        }
    }

    /** „Gegeben“ in der Erinnerung an ein Medikament. */
    private fun given(context: Context, intent: Intent) {
        val tag = intent.getStringExtra("tag") ?: return
        val child = intent.getStringExtra("child") ?: return
        val entry = runCatching { JSONObject(intent.getStringExtra("entry").orEmpty()) }.getOrNull() ?: return
        // Doppelt getippt oder inzwischen vom anderen Handy eingetragen
        if (!Live.afterGiven(context, tag)) return
        enter(context, "med", entry, child)
    }

    /** Neuer Eintrag aus dem Widget oder einer Erinnerung. */
    private fun enter(context: Context, type: String, data: JSONObject, child: String? = Live.widgetChild(context)) {
        if (child == null) return
        val now = System.currentTimeMillis()
        // Doppelt getippt, weil das Widget nicht sofort reagiert hat
        if (type != "med") {
            if (now - lastEntry in 0..1500) return
            lastEntry = now
        }
        val db = Db.get(context)
        val id = ByteArray(12).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        val rec = Edits.create(id, child, type, now, data, db.text("deviceId"))
        val list = JSONArray().put(rec)
        db.markDirty(id, null)
        db.put(list)
        if (type != "med") Live.afterEntry(context, rec)
        MainActivity.notifyRecords(list)
        Background.now(context)
    }

    private fun change(context: Context, action: String, id: String) {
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
        if (action == STOP_SLEEP) Live.afterSleepStopped(context, changed) else Live.afterFeedChanged(context, changed, now)
        MainActivity.notifyRecords(list)
        Background.now(context)
    }

    companion object {
        @Volatile
        private var lastEntry = 0L
        const val WIDGET_SLEEP = "io.github.labushuya.schlummr.WIDGET_SLEEP"
        const val WIDGET_WET = "io.github.labushuya.schlummr.WIDGET_WET"
        const val WIDGET_DIRTY = "io.github.labushuya.schlummr.WIDGET_DIRTY"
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
