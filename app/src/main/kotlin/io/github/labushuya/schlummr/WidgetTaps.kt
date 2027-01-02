package io.github.labushuya.schlummr

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Was ein Widget zwischen zwei Tipps behält: die offene Auswahl und den Eintrag, der sich noch zurücknehmen lässt. */
object WidgetTaps {
    private const val PANEL = "widgetPanel"
    private const val UNDO = "widgetUndo"

    /** So lange steht eine Auswahl offen. */
    private const val PANEL_OPEN = 90_000L

    /** So lange zeigt die gerade benutzte Taste „Zurück“. */
    private const val UNDO_SHOWN = 12_000L

    /** Zeichnet Android später neu, wirkt „Zurück“ noch kurz nach. Danach nicht mehr, sonst verschwände ein alter Eintrag. */
    private const val UNDO_VALID = 45_000L

    /** Doppelt getippt, weil das Widget nicht sofort reagiert hat. */
    private const val DOUBLE = 1500L

    private fun read(context: Context, key: String): JSONObject? = Db.get(context).getKv(key)?.takeIf { it != "null" }?.let { runCatching { JSONObject(it) }.getOrNull() }

    private fun fresh(o: JSONObject?, now: Long, limit: Long) = o?.takeIf { now - it.optLong("at") in 0 until limit }

    fun panel(context: Context, now: Long): JSONObject? = fresh(read(context, PANEL), now, PANEL_OPEN)

    /** Taste, die gerade „Zurück“ zeigt. */
    fun undoable(context: Context, now: Long): String? = fresh(read(context, UNDO), now, UNDO_SHOWN)?.optString("key")

    fun expiry(context: Context): List<Long> = listOfNotNull(
        read(context, PANEL)?.let { it.optLong("at") + PANEL_OPEN },
        read(context, UNDO)?.let { it.optLong("at") + UNDO_SHOWN },
    )

    fun close(context: Context) = Db.get(context).setKv(PANEL, "null")

    private fun widget(context: Context) = Live.current(context).optJSONObject("widget")

    /** Menge und Sorte der letzten Flasche. */
    fun usualBottle(context: Context): JSONObject {
        val usual = widget(context)?.optJSONObject("bottle")
        return JSONObject().put("ml", usual?.optInt("ml", 90) ?: 90).put("what", usual?.optString("what", "pre") ?: "pre")
    }

    /** Die Seite, die als Nächstes dran ist. */
    fun usualSide(context: Context): String = widget(context)?.optString("side")?.takeIf { it == "R" } ?: "L"

    /** Wo „Klein“ und „Groß“ zuletzt landeten. Leer ohne Töpfchen. */
    fun usualPlace(context: Context): String = widget(context)?.optString("place").orEmpty()

    /** Auswahl öffnen, bei der Flasche mit der Menge vom letzten Mal. */
    fun open(context: Context, mode: String) {
        val p = if (mode == "bottle") usualBottle(context) else JSONObject()
        Db.get(context).setKv(PANEL, p.put("mode", mode).put("at", System.currentTimeMillis()).toString())
    }

    /** Menge ändern, in denselben Grenzen wie in der App. */
    fun step(context: Context, by: Int) {
        val now = System.currentTimeMillis()
        val p = panel(context, now) ?: return
        Db.get(context).setKv(PANEL, p.put("ml", (p.optInt("ml") + by).coerceIn(5, 400)).put("at", now).toString())
    }

    /** @param before Eintrag vorher, null bei einem neuen @param live Anzeige vorher, damit sie sofort wieder stimmt */
    fun remember(context: Context, key: String, rec: JSONObject, before: JSONObject?, live: JSONObject) {
        val o = JSONObject().put("key", key).put("at", System.currentTimeMillis()).put("id", rec.getString("id")).put("stamp", rec.getLong("updatedAt"))
            .put("before", before ?: JSONObject.NULL).put("live", live.toString())
        Db.get(context).setKv(UNDO, o.toString())
    }

    /** Doppelt auf dieselbe Taste? */
    fun twice(context: Context, key: String): Boolean = fresh(read(context, UNDO), System.currentTimeMillis(), DOUBLE)?.optString("key") == key

    /** Letzten Eintrag aus dem Widget zurücknehmen. Hat ihn inzwischen jemand geändert, bleibt er, wie er ist. */
    fun undo(context: Context) {
        val now = System.currentTimeMillis()
        val db = Db.get(context)
        val u = fresh(read(context, UNDO), now, UNDO_VALID)
        if (u != null && now - u.optLong("at") < DOUBLE) return
        db.setKv(UNDO, "null")
        val rec = u?.let { db.get(it.getString("id")) }
        if (u == null || rec == null || rec.optLong("updatedAt") != u.optLong("stamp")) return
        val back = Edits.undo(rec, u.optJSONObject("before"), now)
        db.markDirty(rec.getString("id"), rec)
        db.put(JSONArray().put(back))
        Live.apply(context, JSONObject(u.getString("live")))
        MainActivity.notifyRecords(JSONArray().put(back))
        Background.now(context)
    }
}
