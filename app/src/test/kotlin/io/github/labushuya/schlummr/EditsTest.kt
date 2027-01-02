package io.github.labushuya.schlummr

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EditsTest {
    private val min = 60_000L

    private fun sleep(start: Long) = JSONObject()
        .put("id", "a").put("kind", "event").put("child", "k").put("type", "sleep")
        .put("start", start).put("end", JSONObject.NULL).put("data", JSONObject()).put("note", "in der Trage").put("updatedAt", start)

    private fun feed(vararg segments: Triple<String, Long, Long?>): JSONObject {
        val list = JSONArray()
        for ((side, start, end) in segments) list.put(JSONObject().put("side", side).put("start", start).put("end", end ?: JSONObject.NULL))
        return JSONObject().put("id", "f").put("type", "breast").put("start", segments[0].second).put("end", JSONObject.NULL)
            .put("data", JSONObject().put("segments", list)).put("updatedAt", segments[0].second)
    }

    @Test
    fun `Schlaf beenden behaelt alle Felder und ist neuer als vorher`() {
        val out = Edits.stopSleep(sleep(1000), 1000 + 30 * min)
        assertEquals(1000 + 30 * min, out.getLong("end"))
        assertEquals("in der Trage", out.getString("note"))
        assertTrue(out.getLong("updatedAt") > 1000)
        assertFalse(Edits.isOpen(out))
    }

    @Test
    fun `Brei ohne Mahlzeit, Essen mit der, die gerade dran ist`() {
        val brei = Edits.solid("some", JSONArray(), 5)
        assertEquals(listOf("", "some", false), listOf(brei.getString("food"), brei.getString("amount"), brei.has("meal")))
        assertFalse(Edits.solid("some", null, 5).has("meal"))
        val meals = JSONArray().put(JSONArray().put(0).put("snack").put("Snack")).put(JSONArray().put(100).put("dinner").put("Abend"))
        assertEquals(listOf("snack", "snack", "dinner"), listOf(5L, 99L, 100L).map { Edits.solid("lots", meals, it).getString("meal") })
    }

    @Test
    fun `Klein und Gross tragen den Ort nur mit Toepfchen`() {
        val plain = Edits.out(false, "")
        assertEquals(listOf(true, false, false), listOf(plain.getBoolean("wet"), plain.getBoolean("dirty"), plain.has("where")))
        val potty = Edits.out(true, "potty")
        assertEquals(listOf(false, true, "potty"), listOf(potty.getBoolean("wet"), potty.getBoolean("dirty"), potty.getString("where")))
    }

    @Test
    fun `Springt die Uhr zurueck, bleibt das Ende gueltig`() {
        val out = Edits.stopSleep(sleep(10 * min), 5 * min)
        assertEquals(10 * min, out.getLong("end"))
        assertEquals(10 * min + 1, out.getLong("updatedAt"))
    }

    @Test
    fun `Neuer Eintrag aus dem Widget hat dieselben Felder wie in der App`() {
        val sleep = Edits.create("ab", "k", "sleep", 5 * min, JSONObject(), "handy")
        assertTrue(Edits.isOpen(sleep))
        assertEquals(setOf("id", "kind", "child", "type", "start", "end", "data", "note", "by", "updatedAt"), sleep.keys().asSequence().toSet())
        val diaper = Edits.create("cd", "k", "diaper", 5 * min, JSONObject().put("wet", true).put("dirty", false), "handy")
        assertEquals(5 * min, diaper.getLong("end"))
        assertEquals("handy", diaper.getString("by"))
    }

    @Test
    fun `Stillen aus dem Widget laeuft wie in der App gestartet`() {
        val feed = Edits.create("ef", "k", "breast", 5 * min, Edits.firstSide("R", 5 * min), "handy")
        assertTrue(Edits.isOpen(feed))
        assertEquals("R", Edits.openSide(feed))
        assertEquals(3 * min, Edits.elapsed(feed, 8 * min))
    }

    @Test
    fun `Zuruecknehmen loescht Neues, stellt Altes wieder her und ist immer neuer`() {
        val diaper = Edits.create("cd", "k", "diaper", 5 * min, JSONObject().put("wet", true), "handy")
        val gone = Edits.undo(diaper, null, 5 * min)
        assertTrue(gone.getBoolean("deleted"))
        assertTrue(gone.getLong("updatedAt") > diaper.getLong("updatedAt"))
        val before = sleep(1000)
        val stopped = Edits.stopSleep(before, 30 * min)
        val back = Edits.undo(stopped, before, 31 * min)
        assertTrue(Edits.isOpen(back))
        assertEquals("in der Trage", back.getString("note"))
        assertEquals(31 * min, back.getLong("updatedAt"))
    }

    @Test
    fun `Seite wechseln und nach Pause weiter`() {
        val changed = Edits.switchSide(feed(Triple("L", 0, null)), 6 * min)
        assertEquals("R", Edits.openSide(changed))
        assertEquals(6 * min, Edits.elapsed(changed, 6 * min))
        val resumed = Edits.switchSide(feed(Triple("L", 0, 4 * min)), 9 * min)
        assertEquals("L", Edits.openSide(resumed))
        assertEquals(5 * min, Edits.elapsed(resumed, 10 * min))
    }

    @Test
    fun `Fertig nach einer Pause endet mit dem letzten Abschnitt`() {
        val out = Edits.finishFeed(feed(Triple("L", 0, 4 * min), Triple("R", 4 * min, 7 * min)), 30 * min)
        assertEquals(7 * min, out.getLong("end"))
        assertNull(Edits.openSide(out))
    }

    @Test
    fun `Nachtspanne geht ueber Mitternacht`() {
        assertTrue(Edits.inBand(23 * 60, 1170, 330))
        assertTrue(Edits.inBand(120, 1170, 330))
        assertFalse(Edits.inBand(420, 1170, 330))
        assertTrue(Edits.inBand(600, 540, 660))
        assertFalse(Edits.inBand(700, 540, 660))
    }
}
