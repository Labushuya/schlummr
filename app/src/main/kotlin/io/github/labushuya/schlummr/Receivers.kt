package io.github.labushuya.schlummr

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray

/** Tasten in den laufenden Benachrichtigungen. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val db = Db.get(context)
        val rec = db.get(id)
        if (rec == null || !Edits.isOpen(rec)) {
            // Schon anderswo beendet, etwa auf dem zweiten Handy.
            return Live.refresh(context)
        }
        val now = System.currentTimeMillis()
        val changed = when (intent.action) {
            STOP_SLEEP -> Edits.stopSleep(rec, now)
            SWITCH_SIDE -> Edits.switchSide(rec, now)
            FINISH_FEED -> Edits.finishFeed(rec, now)
            else -> return
        }
        val list = JSONArray().put(changed)
        db.markDirty(rec)
        db.put(list)
        if (intent.action == STOP_SLEEP) Live.afterSleepStopped(context, changed) else Live.afterFeedChanged(context, changed, now)
        MainActivity.notifyRecords(list)
    }

    companion object {
        const val STOP_SLEEP = "io.github.labushuya.schlummr.STOP_SLEEP"
        const val SWITCH_SIDE = "io.github.labushuya.schlummr.SWITCH_SIDE"
        const val FINISH_FEED = "io.github.labushuya.schlummr.FINISH_FEED"
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra("id", 0)
        Live.showReminder(context, id, intent.getStringExtra("title") ?: return, intent.getStringExtra("text") ?: "")
        Live.afterReminderShown(context, id)
    }
}

/** Nach Neustart oder App-Update sind Alarme und Benachrichtigungen weg und müssen neu gesetzt werden. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED -> Live.refresh(context)
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                Live.refresh(context)
                if (Updater.SUPPORTED) Live.showUpdated(context)
            }
        }
    }
}
