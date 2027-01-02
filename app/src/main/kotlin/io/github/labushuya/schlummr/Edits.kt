package io.github.labushuya.schlummr

import org.json.JSONArray
import org.json.JSONObject

/**
 * Änderungen, die direkt aus einer Benachrichtigung oder einem Widget kommen. Reine Funktionen auf JSON,
 * damit sie sich ohne Gerät testen lassen. Gegenstück in der Oberfläche: js/store.js
 */
object Edits {
    fun isOpen(rec: JSONObject): Boolean = rec.isNull("end") && !rec.optBoolean("deleted", false)

    private fun touched(rec: JSONObject, now: Long): JSONObject =
        JSONObject(rec.toString()).put("updatedAt", maxOf(now, rec.getLong("updatedAt") + 1))

    fun stopSleep(rec: JSONObject, now: Long): JSONObject =
        touched(rec, now).put("end", maxOf(now, rec.getLong("start")))

    /** Neuer Eintrag aus dem Widget. Gegenstück: add() in js/store.js */
    fun create(id: String, child: String, type: String, now: Long, data: JSONObject, by: String): JSONObject = JSONObject()
        .put("id", id).put("kind", "event").put("child", child).put("type", type).put("start", now)
        .put("end", if (type == "sleep" || type == "breast") JSONObject.NULL else now).put("data", data).put("note", "").put("by", by).put("updatedAt", now)

    /** Stillen beginnt auf dieser Seite. Gegenstück: startBreast() in js/store.js */
    fun firstSide(side: String, now: Long): JSONObject =
        JSONObject().put("segments", JSONArray().put(JSONObject().put("side", side).put("start", now).put("end", JSONObject.NULL)))

    /** Zurück zum Stand davor. Ein neuer Eintrag wird gelöscht, damit auch das andere Handy davon erfährt. */
    fun undo(rec: JSONObject, before: JSONObject?, now: Long): JSONObject {
        val out = touched(rec, now)
        return if (before == null) out.put("deleted", true) else JSONObject(before.toString()).put("updatedAt", out.getLong("updatedAt"))
    }

    /** Läuft eine Seite, wechselt sie; in der Pause geht es auf der letzten Seite weiter. */
    fun switchSide(rec: JSONObject, now: Long): JSONObject {
        val out = touched(rec, now)
        val segments = closed(out, now)
        val last = segments.optJSONObject(segments.length() - 1)?.optString("side") ?: "L"
        val wasRunning = openSide(rec) != null
        val side = if (wasRunning) (if (last == "L") "R" else "L") else last
        segments.put(JSONObject().put("side", side).put("start", now).put("end", JSONObject.NULL))
        return out
    }

    fun finishFeed(rec: JSONObject, now: Long): JSONObject {
        val out = touched(rec, now)
        val segments = closed(out, now)
        val end = if (segments.length() > 0) segments.getJSONObject(segments.length() - 1).getLong("end") else now
        return out.put("end", end)
    }

    fun openSide(rec: JSONObject): String? {
        val segments = segmentsOf(rec)
        for (i in 0 until segments.length()) {
            val s = segments.getJSONObject(i)
            if (s.isNull("end")) return s.getString("side")
        }
        return null
    }

    /** Bisherige Stillzeit ohne Pausen. */
    fun elapsed(rec: JSONObject, now: Long): Long {
        val segments = segmentsOf(rec)
        var sum = 0L
        for (i in 0 until segments.length()) {
            val s = segments.getJSONObject(i)
            sum += maxOf(0L, (if (s.isNull("end")) now else s.getLong("end")) - s.getLong("start"))
        }
        return sum
    }

    private fun segmentsOf(rec: JSONObject): JSONArray =
        rec.optJSONObject("data")?.optJSONArray("segments") ?: JSONArray()

    private fun closed(rec: JSONObject, now: Long): JSONArray {
        val segments = segmentsOf(rec)
        for (i in 0 until segments.length()) {
            val s = segments.getJSONObject(i)
            if (s.isNull("end")) s.put("end", now)
        }
        return segments
    }

    /** Brei oder Mahlzeit. @param meals ab wann welche Mahlzeit dran ist, leer bei Brei, siehe mealPlan() in js/food.js */
    fun solid(amount: String, meals: JSONArray?, now: Long): JSONObject {
        val data = JSONObject().put("food", "").put("amount", amount)
        val meal = (0 until (meals?.length() ?: 0)).map { meals!!.getJSONArray(it) }.lastOrNull { it.getLong(0) <= now }?.getString(1)
        return if (meal == null) data else data.put("meal", meal)
    }

    /** Klein oder groß. @param where potty, diaper oder missed, leer ohne Töpfchen, siehe js/potty.js */
    fun out(dirty: Boolean, where: String): JSONObject {
        val data = JSONObject().put("wet", !dirty).put("dirty", dirty)
        return if (where.isEmpty()) data else data.put("where", where)
    }

    /** Liegt die Tagesminute in der Spanne [from, to), auch über Mitternacht? */
    fun inBand(minute: Int, from: Int, to: Int): Boolean =
        if (from <= to) minute in from until to else minute >= from || minute < to
}
