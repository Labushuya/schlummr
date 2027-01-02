package io.github.labushuya.schlummr

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Widgets haben keine festen Größen. Also prüft das hier tausende, vom kleinsten Feld bis zum Tablet. */
class WidgetPlanTest {
    private val now = 1_800_000_000_000L
    private val hour = 3_600_000L

    private fun obj(vararg p: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in p) put(k, v ?: JSONObject.NULL) }
    private fun arr(vararg p: Any) = JSONArray().apply { p.forEach { put(it) } }

    private val stock = obj(
        "total" to 1860, "shelves" to arr(obj("name" to "Aufgetaut", "ml" to 150, "n" to 1), obj("name" to "Kühlschrank", "ml" to 340, "n" to 3), obj("name" to "Tiefkühler", "ml" to 1370, "n" to 10)),
        "rows" to JSONArray().apply { for (i in 0 until 14) put(obj("tone" to "pump", "text" to "120 ml, Kühlschrank", "short" to "120 ml", "when" to "bis Mo 14:10", "until" to now + (2 * i - 1) * hour)) },
    )
    private val places = arr(arr("potty", "Töpfchen"), arr("diaper", "Windel"), arr("missed", "Daneben"))

    private fun state(asleep: Boolean, feed: JSONObject? = null, who: String = "", fresh: Boolean = false, potty: Boolean = false): JSONObject {
        val name = if (who.isEmpty()) "" else "$who "
        val doing = if (asleep) "schläft" else "wach"
        val title = "$name$doing seit 13:12".replaceFirstChar { it.uppercase() }
        val step = if (fresh) {
            obj("at" to 0L, "title" to "Noch kein Schlaf", "label" to "Tippen beim Einschlafen", "tag" to "Tippen", "mini" to "", "value" to "", "hot" to false, "until" to 0L)
        } else {
            obj("at" to 0L, "title" to title, "label" to "Länger als sonst seit", "tag" to "bis etwa", "mini" to "bis", "value" to "14:10", "hot" to true, "until" to now + hour)
        }
        val recent = arr(
            obj("tone" to "both", "text" to "Windel klein und groß", "short" to "beides", "when" to "11:41"),
            obj("tone" to "sleep", "text" to "1 h 42 geschlafen", "short" to "1 h 42", "when" to "bis 11:40"),
            obj("head" to "Gestern"),
            obj("tone" to "bottle", "text" to "Flasche 110 ml", "short" to "110 ml", "when" to "23:05"),
        )
        fun since(tone: String, label: String, day: String = "") = obj("tone" to tone, "label" to label, "at" to now - 11 * hour, "day" to day, "text" to "110 ml, 11:15")
        val days = JSONArray().apply { for (d in listOf("Do", "Fr", "Sa", "So", "Mo", "Di", "Mi")) put(obj("day" to d, "night" to 8 * hour, "nap" to 5 * hour, "feeds" to 9, "diapers" to 12, "potty" to if (potty) 4 else 0)) }
        return obj(
            "who" to who, "palette" to "violett", "asleep" to asleep, "since" to if (fresh) 0L else now - 11 * hour - 12_345, "steps" to arr(step),
            "others" to if (who.isEmpty()) "" else "Maximilian: schläft seit 12:50", "sum" to if (fresh) "" else "Heute 9 h 11 geschlafen, 6-mal getrunken, 12 Windeln",
            "facts" to if (fresh) arr() else arr(obj("tone" to "breast", "text" to "rechts dran, 11:15"), obj("tone" to "wet", "text" to "11:41"), obj("tone" to "dirty", "text" to "gestern")),
            "times" to if (fresh) JSONObject() else obj("breast" to "11:15", "bottle" to "gestern", "wet" to "11:41", "dirty" to "gestern"),
            "recent" to if (fresh) arr() else recent,
            "ago" to if (fresh) obj("few" to arr(), "more" to arr()) else obj(
                "few" to arr(since("breast", "Getrunken"), since("both", "Windel"), since("sleep", "Schläft")),
                "more" to arr(since("breast", "Stillen"), since("bottle", "Flasche", "gestern"), since("solid", "Brei"), since("wet", "Windel klein"), since("dirty", "Windel groß", "gestern"), since("sleep", "Schläft")),
            ),
            "nights" to if (fresh) obj("sum" to "", "rows" to arr()) else obj("sum" to "Davor heute 8 h 02", "rows" to arr(obj("text" to "10:58 bis 11:40", "short" to "10:58", "when" to "42 min"), obj("text" to "08:05 bis 09:20", "short" to "08:05", "when" to "1 h 15"))),
            "week" to obj("days" to days, "mean" to "13 h 23"),
            "feeds" to arr("breast", "bottle", "solid"), "food" to "Essen", "meals" to arr(arr(0L, "lunch", "Mittag"), arr(now + hour, "snack", "Snack")), "feed" to feed, "side" to "L", "bottle" to obj("ml" to 120, "what" to "pre"),
            "places" to if (potty) places else arr(), "place" to if (potty) "potty" else "", "milk" to if (fresh) obj("total" to 0, "shelves" to arr(), "rows" to arr()) else stock,
        )
    }

    private val words = mapOf(R.string.w_mean to "im Schnitt", R.string.w_week to "Schlaf pro Tag", R.string.w_ml to "%d ml", R.string.w_taste to "probiert", R.string.side_right to "Rechts", R.string.w_milk_over to "abgelaufen", R.string.w_milk_name to "Milchvorrat")
    private fun face(state: JSONObject?, panel: String? = null, undo: String? = null) =
        Face(now, state, panel?.let { obj("mode" to it, "ml" to 120) }, undo) { words[it] ?: "Flasche" }

    private val faces = mapOf(
        "schläft" to face(state(true)),
        "wach, zurück" to face(state(false, who = "Mila"), undo = "wet"),
        "trinkt" to face(state(false, obj("title" to "Trinkt rechts", "side" to "R", "base" to now - hour, "held" to 0L))),
        "Pause" to face(state(false, obj("title" to "Stillen, Pause", "side" to null, "base" to 0L, "held" to hour))),
        "Seite wählen" to face(state(false), "breast"),
        "Menge wählen" to face(state(true), "bottle"),
        "Brei wählen" to face(state(false), "solid"),
        "Töpfchen" to face(state(false, potty = true)),
        "Ort wählen, klein" to face(state(false, potty = true), "wet"),
        "Ort wählen, groß" to face(state(true, potty = true), "dirty"),
        "neu" to face(state(false, fresh = true)),
        "neu, trinkt" to face(state(false, obj("title" to "Trinkt links", "side" to "L", "base" to now - hour, "held" to 0L), fresh = true)),
        "nach dem Update" to face(null),
    )

    /** Ungefähr Roboto, das reicht für die Plätze. */
    private fun measure(text: String, size: Float, bold: Boolean) = text.length * size * (if (bold) 0.56f else 0.53f)

    private fun plan(face: Face, kind: Widgets.Kind, w: Float, h: Float, font: Float = 1f) = WidgetPlan(face, w, h, font, true, ::measure).of(kind)

    private fun taps(spots: List<Spot>) = spots.filter { it.part is Part.Button || it.part is Part.Pill }

    @Test
    fun `In jeder Groesse bleibt alles im Widget, und keine Taste liegt auf einer anderen`() {
        // Je Widget und Art des Fehlers nur das erste Beispiel
        val faults = LinkedHashMap<String, String>()
        for (kind in Widgets.Kind.entries) for ((name, face) in faces) for (font in listOf(1f, 1.3f, 2f)) {
            var w = 40f
            while (w < 900) {
                var h = 40f
                while (h < 1200) {
                    val where = "${kind.key} ${w.toInt()}x${h.toInt()} Schrift $font $name"
                    val fault = { what: String -> faults.getOrPut("${kind.key} $what") { where } }
                    val spots = plan(face, kind, w, h, font)
                    if (spots.isEmpty()) fault("leer")
                    for (spot in spots) {
                        val b = spot.box
                        val p = spot.part
                        if (b.x < -0.6f || b.y < -0.6f || b.right > w + 0.6f || b.bottom > h + 0.6f) fault("${p.javaClass.simpleName} ragt heraus")
                        if (!(b.w > 0 && b.h > 0)) fault("${p.javaClass.simpleName} ohne Platz")
                    }
                    val taps = taps(spots).map { it.box }
                    for (b in taps) if (b.w < minOf(38f, w - 12) || b.h < minOf(36f, h - 12)) fault("Taste nur ${b.w.toInt()}x${b.h.toInt()}")
                    for (i in taps.indices) for (j in 0 until i) {
                        val (a, b) = taps[i] to taps[j]
                        if (minOf(a.right, b.right) - maxOf(a.x, b.x) > 0.6f && minOf(a.bottom, b.bottom) - maxOf(a.y, b.y) > 0.6f) fault("Tasten liegen aufeinander")
                    }
                    h += if (h < 400) 9 else 37
                }
                w += if (w < 400) 7 else 41
            }
        }
        assertTrue(faults.entries.joinToString("\n") { "${it.key}: ${it.value}" }, faults.isEmpty())
    }

    @Test
    fun `Groesser gezogen wird es nie weniger`() {
        val face = faces.getValue("schläft")
        for (kind in listOf(Widgets.Kind.TODAY, Widgets.Kind.QUICK)) {
            var most = 0
            for (h in listOf(60f, 120f, 200f, 300f, 400f, 600f)) {
                val count = taps(plan(face, kind, 340f, h)).size
                assertTrue("${kind.key} bei $h: $count statt $most Tasten", count >= most)
                most = count
            }
            assertEquals("alle Tasten", 6, most)
        }
    }

    @Test
    fun `Die Uhr steht im Ueberblick, sobald zwei Zeilen Platz haben`() {
        for (w in 130..900 step 10) for (h in 150..900 step 10) {
            assertTrue("$w x $h", plan(faces.getValue("schläft"), Widgets.Kind.TODAY, w.toFloat(), h.toFloat()).any { it.part is Part.Clock })
        }
    }

    @Test
    fun `Das Auge zeigt in jedem Widget und jeder Groesse, was gerade ist`() {
        val states = listOf("schläft" to "sleep", "wach, zurück" to "wake", "trinkt" to "wake", "neu" to "wake")
        val undone = mapOf("gerade eingeschlafen" to (face(state(true), undo = "sleep") to "sleep"), "gerade aufgewacht" to (face(state(false), undo = "sleep") to "wake"))
        for ((name, pair) in states.associate { (n, eye) -> n to (faces.getValue(n) to eye) } + undone) {
            val (face, eye) = pair
            var seen = 0
            for (kind in Widgets.Kind.entries) for (w in listOf(50f, 70f, 134f, 202f, 269f, 340f, 600f)) for (h in listOf(50f, 92f, 186f, 279f, 400f, 700f)) {
                for (b in plan(face, kind, w, h).mapNotNull { it.part as? Part.Button }.filter { it.key == "sleep" || it.key == "wake" }) {
                    seen++
                    assertEquals("$name ${kind.key} ${w}x$h", eye, b.icon)
                    if (name in undone) assertEquals("ein zweiter Tipp nimmt zurück", "UNDO", b.command)
                }
            }
            assertTrue("$name: $seen", seen > 60)
        }
    }

    @Test
    fun `Essen heisst nach Alter und auf der kleinen Taste nach der Mahlzeit`() {
        fun texts(kind: Widgets.Kind, w: Float, h: Float) = plan(faces.getValue("schläft"), kind, w, h).mapNotNull { (it.part as? Part.Text)?.text }
        assertTrue(texts(Widgets.Kind.QUICK, 420f, 110f).toString(), "Essen" in texts(Widgets.Kind.QUICK, 420f, 110f))
        assertTrue(texts(Widgets.Kind.ONE_SOLID, 70f, 92f).toString(), "Mittag" in texts(Widgets.Kind.ONE_SOLID, 70f, 92f))
        assertTrue(texts(Widgets.Kind.ONE_SOLID, 200f, 200f).toString(), "Essen" in texts(Widgets.Kind.ONE_SOLID, 200f, 200f))
    }

    @Test
    fun `Mit Toepfchen fragt jede Taste nach dem Ort oder sagt, wohin sie eintraegt`() {
        for (kind in Widgets.Kind.entries) for (w in listOf(50f, 70f, 134f, 202f, 269f, 340f, 600f)) for (h in listOf(50f, 92f, 186f, 279f, 400f, 700f)) {
            val where = "${kind.key} ${w}x$h"
            fun commands(name: String) = taps(plan(faces.getValue(name), kind, w, h)).map { (it.part as? Part.Button)?.command ?: (it.part as Part.Pill).command }
            // Ohne Töpfchen trägt der Tipp sofort ein
            assertTrue(where, commands("schläft").none { it.startsWith("WET") && it != "WET" || it.startsWith("DIRTY") && it != "DIRTY" })
            val open = commands("Ort wählen, klein")
            for (c in commands("Töpfchen").filter { it.startsWith("WET") }) {
                if (c == "WET") assertTrue("$where: Auswahl fehlt, $open", open.containsAll(listOf("WETPOTTY", "WETDIAPER", "WETMISSED"))) else assertEquals(where, "WETNOW", c)
            }
        }
    }

    @Test
    fun `Milchvorrat nennt die Menge und was abgelaufen ist`() {
        fun texts(w: Float, h: Float) = plan(faces.getValue("schläft"), Widgets.Kind.MILK, w, h).mapNotNull { (it.part as? Part.Text)?.text }
        for (w in 50..700 step 25) for (h in 50..700 step 25) assertTrue("$w x $h: ${texts(w.toFloat(), h.toFloat())}", texts(w.toFloat(), h.toFloat()).any { "1.860" in it })
        val list = texts(270f, 300f)
        assertEquals(list.toString(), 1, list.count { it == words[R.string.w_milk_over] })
    }

    @Test
    fun `Ein Widget fuer eine Taste hat genau diese eine`() {
        for (kind in Widgets.Kind.entries.filter { it.button.isNotEmpty() }) for (size in listOf(50f, 70f, 110f, 300f)) {
            assertEquals("${kind.key} $size", 1, taps(plan(faces.getValue("schläft"), kind, size, size)).size)
        }
    }
}
