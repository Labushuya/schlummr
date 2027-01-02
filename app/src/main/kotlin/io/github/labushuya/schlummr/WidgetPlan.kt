package io.github.labushuya.schlummr

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Ein Platz im Widget in dp, von links oben gemessen. */
class Box(val x: Float, val y: Float, val w: Float, val h: Float) {
    val right get() = x + w
    val bottom get() = y + h

    fun inset(dx: Float, dy: Float = dx) = Box(x + dx, y + dy, max(0f, w - 2 * dx), max(0f, h - 2 * dy))

    /** Mittig in diesem Platz. */
    fun mid(width: Float, height: Float) = Box(x + (w - width) / 2, y + (h - height) / 2, width, height)
    fun left(width: Float) = Box(x, y, width, h)
    fun rest(from: Float) = Box(x + from, y, max(0f, w - from), h)
}

enum class Align { START, CENTER, END }
enum class Ink { STRONG, PLAIN, SOFT, HOT }

/** Was an einem Platz steht. Widgets.kt macht daraus Ansichten. */
sealed class Part {
    /** Die Schrift füllt die Höhe ihres Platzes und wird schmaler, wenn die Breite nicht reicht. */
    class Text(val text: String, val ink: Ink, val align: Align) : Part()

    /** Läuft von selbst weiter. */
    class Clock(val base: Long, val ticking: Boolean, val align: Align) : Part()

    /** Wie lange etwas her ist, in Stunden und Minuten. Läuft auch von selbst, aber ruhiger. */
    class Since(val at: Long, val align: Align) : Part()

    /** Runde Taste. Der Platz ist die Fläche zum Tippen, `dot` der sichtbare Kreis darin. */
    /** @param icon Zeichen auf der Taste, meist dasselbe wie key */
    class Button(val key: String, val command: String, val dot: Box, val icon: String = key) : Part()
    class Pill(val text: String, val command: String, val usual: String) : Part()
    class Dot(val key: String) : Part()
    class Icon(val key: String) : Part()

    /** Farbfläche: track, sleep, soft oder rule. */
    class Fill(val key: String) : Part()
    class Bar : Part()
    class Ring(val hours: Boolean) : Part()

    /** Liste zum Scrollen. */
    class Log(val rows: List<JSONObject>, val short: Boolean, val tight: Boolean) : Part()
}

class Spot(val box: Box, val part: Part)

/** Was alle Widgets in diesem Moment zeigen, aus live.widget (js/widget.js). */
class Face(
    val now: Long,
    state: JSONObject?,
    val panel: JSONObject?,
    /** Taste, die gerade „Zurück“ zeigt */
    val undo: String?,
    val word: (Int) -> String,
) {
    /** Ein Stand von vor 0.8.0 reicht nicht. Gleich nach dem Update rechnet js/background.js neu. */
    val state: JSONObject? = state?.takeIf { it.has("ago") }
    val ready = this.state != null
    val plum = text("palette") == "pflaume"
    val feed: JSONObject? = this.state?.optJSONObject("feed")
    val steps = list("steps")
    private val step: JSONObject? = steps.lastOrNull { it.optLong("at") <= now }
    val since = this.state?.optLong("since") ?: 0L
    val asleep = this.state?.optBoolean("asleep") == true
    val ticking = feed == null || !feed.isNull("side")

    /** Beginn der laufenden Uhr. Beim Stillen ohne Pausen gerechnet, in der Pause steht sie. */
    val base = if (feed == null) since else if (ticking) feed.optLong("base") else now - feed.optLong("held")
    val until = if (feed == null) step?.optLong("until") ?: 0L else 0L
    val hot = feed == null && step?.optBoolean("hot") == true
    private val said = step?.optString("title").orEmpty()
    private val who = text("who")
    val title = feed?.optString("title") ?: said.ifEmpty { word(R.string.app_name) }

    /** Dasselbe, immer kürzer. Der Name fällt erst weg, wenn es nicht anders geht. */
    val titles = listOf(title, title.removePrefix("$who ").replaceFirstChar { it.uppercase() }).distinct()

    /** Groß, was ist, daneben oder darunter der Rest: „Schläft“ und „seit 18:42“, „Trinkt“ und „links“ */
    private val cut = (if (SINCE in title) title.indexOf(SINCE) else if (feed != null) title.indexOf(' ') else -1).takeIf { it > 0 } ?: title.length
    val head = title.take(cut).trimEnd(',', ':')
    val tail = title.drop(cut).trim()

    /** Läuft ein Stilltimer, steht der Schlaf an der Stelle der Prognose. */
    private val beside = if (feed == null) null else said.takeIf { SINCE in it }.orEmpty()
    /** „Schläft“ oder „Wach“, auch während gestillt wird. */
    val nap = said.takeIf { SINCE in it }?.substringBefore(SINCE).orEmpty()
    val label = beside?.substringBeforeLast(' ', "") ?: step?.optString("label").orEmpty()
    val value = beside?.substringAfterLast(' ') ?: step?.optString("value").orEmpty()

    /** Aussicht in einer Zeile, von ausführlich bis knapp. */
    val lines: List<String> = when {
        !ready -> listOf(word(R.string.widget_open))
        beside != null -> listOf(beside, beside.replace(SINCE, " ")).filter { it.isNotEmpty() }
        value.isEmpty() -> listOf(label, step?.optString("tag").orEmpty()).filter { it.isNotEmpty() }
        else -> listOf("$label $value", "${step?.optString("tag")} $value", "${step?.optString("mini")} $value")
    }.ifEmpty { listOf("") }
    val others = text("others")
    /** „Brei“ oder „Essen“, je nach Alter */
    val food = text("food").ifEmpty { word(R.string.w_solid) }
    private val meals = this.state?.optJSONArray("meals")?.let { a -> (0 until a.length()).map { a.getJSONArray(it) } } ?: emptyList()

    /** Welche Mahlzeit gerade dran ist, leer bei Brei. */
    val meal = meals.lastOrNull { it.getLong(0) <= now }?.getString(2).orEmpty()

    /** Wo „Klein“ und „Groß“ landen können, Schlüssel und Name. Leer, solange das Kind nur Windeln trägt. */
    val places = this.state?.optJSONArray("places")?.let { a -> (0 until a.length()).map { a.getJSONArray(it).getString(0) to a.getJSONArray(it).getString(1) } } ?: emptyList()

    /** Dort landete es zuletzt. Das trägt eine Taste ohne Platz für die Auswahl ein. */
    val place = text("place")
    val placeName = places.find { it.first == place }?.second.orEmpty()

    private val milk = this.state?.optJSONObject("milk")
    val portions = milk?.optJSONArray("rows")?.objects() ?: emptyList()
    val shelves = milk?.optJSONArray("shelves")?.objects() ?: emptyList()
    val stock = ml(milk?.optInt("total") ?: 0)
    fun ml(n: Int) = "%,d ml".format(java.util.Locale.GERMANY, n)

    /** Ab dann steht etwas anderes da. */
    val turns = steps.map { it.optLong("at") } + meals.map { it.getLong(0) } + portions.map { it.optLong("until") }
    val sleepKey = if (asleep) "wake" else "sleep"
    private val feeds = this.state?.optJSONArray("feeds")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: listOf("breast", "bottle")

    fun text(key: String): String = state?.optString(key).orEmpty()
    fun list(key: String): List<JSONObject> = state?.optJSONArray(key)?.objects() ?: emptyList()
    fun time(key: String): String = state?.optJSONObject("times")?.optString(key).orEmpty()

    /** So viele Tasten gibt es höchstens. */
    val most = if (feed != null) 5 else 3 + feeds.size

    /** Die wichtigsten Tasten, immer in derselben Reihenfolge. */
    fun keys(count: Int): List<String> = when {
        feed != null -> when (count) {
            1 -> listOf("done")
            2 -> listOf("swap", "done")
            3 -> listOf(sleepKey, "swap", "done")
            4 -> listOf("swap", "done", "wet", "dirty")
            else -> listOf(sleepKey, "swap", "done", "wet", "dirty")
        }
        count <= 1 -> listOf(sleepKey)
        count == 2 -> listOf(sleepKey, feeds.first())
        count == 3 -> listOf(sleepKey, feeds.first(), "wet")
        else -> listOf(sleepKey) + FEEDS.filter { it in feeds.take(count - 3) } + listOf("wet", "dirty")
    }

    /** Nach dem Tipp heißt die Taste anders: Aus „Schlaf“ wird „Wach“, aus „Stillen“ werden zwei. */
    fun undoes(key: String) = undo != null && undo == when (key) { "wake" -> "sleep"; "swap" -> "breast"; else -> key }

    companion object {
        const val SINCE = " seit "
        val FEEDS = listOf("breast", "bottle", "solid")
        val OUTS = listOf("wet", "dirty")
    }
}

/**
 * Setzt ein Widget für genau diese Größe. Es gibt keine festen Fassungen und keine Annahme über das Raster des Startbildschirms:
 * Jedes Widget ist eine Liste von Blöcken mit Rang. Was passt, kommt nach Rang hinein. Bleibt Platz, wachsen erst die Blöcke,
 * dann die Abstände. Wird es eng, schrumpft zuerst die Schrift, dann gelten kürzere Texte, zuletzt entfällt der letzte Rang.
 *
 * @param font Schriftgröße aus den Einstellungen des Handys
 * @param scroll Ab Android 12 kann der Tagesverlauf scrollen, davor stehen so viele Zeilen da, wie passen
 * @param measure Breite eines Textes in dp bei dieser Schriftgröße, fett oder nicht
 */
class WidgetPlan(private val face: Face, private val w: Float, private val h: Float, font: Float, private val scroll: Boolean, private val measure: (String, Float, Boolean) -> Float) {
    private val spots = ArrayList<Spot>()
    private val fs = font.coerceIn(1f, 1.7f)

    fun of(kind: Widgets.Kind): List<Spot> {
        when (kind) {
            Widgets.Kind.SLEEP -> sleep()
            Widgets.Kind.TODAY -> today()
            Widgets.Kind.RING -> ring()
            Widgets.Kind.QUICK -> quick()
            Widgets.Kind.AGO -> ago()
            Widgets.Kind.LOG -> log()
            Widgets.Kind.WEEK -> week()
            Widgets.Kind.MILK -> milk()
            else -> single(kind.button)
        }
        return spots
    }

    // ---- Werkzeug

    private fun put(box: Box, part: Part) {
        if (box.w >= 1 && box.h >= 1) spots += Spot(box, part)
    }

    /** Größte Schrift bis `max`, mit der der Text in die Breite passt. */
    private fun size(text: String, width: Float, max: Float, bold: Boolean = false): Float {
        val full = measure(text, max, bold)
        return if (full <= width) max else max * width / full
    }

    /** Die ausführlichste Fassung, die ohne starkes Schrumpfen passt, mit ihrer Schriftgröße. */
    private fun pick(texts: List<String>, width: Float, max: Float, bold: Boolean = false): Pair<String, Float> {
        for (t in texts) size(t, width, max, bold).let { if (it >= max * 0.88f && it >= 10.5f || it >= max) return t to it }
        for (t in texts) size(t, width, max, bold).let { if (it >= 10.5f) return t to it }
        return texts.last().let { it to size(it, width, max, bold) }
    }

    /** Eine Zeile, senkrecht mittig. Die Schrift richtet sich nach der Höhe und endet bei `max`. */
    private fun line(box: Box, texts: List<String>, max: Float, ink: Ink, align: Align = Align.START, bold: Boolean = ink == Ink.STRONG) {
        val options = texts.filter { it.isNotBlank() }
        if (options.isEmpty()) return
        val (text, size) = pick(options, box.w, min(max * fs, box.h / LINE), bold)
        val high = min(box.h, size * LINE)
        put(Box(box.x, box.y + (box.h - high) / 2, box.w, high), Part.Text(text, ink, align))
    }

    private fun line(box: Box, text: String, max: Float, ink: Ink, align: Align = Align.START) = line(box, listOf(text), max, ink, align)

    /** Eine Aufzählung, bei Platzmangel ohne ihre letzten Teile. */
    private fun shorter(text: String) = text.split(", ").let { parts -> (parts.size downTo 1).map { parts.take(it).joinToString(", ") } }

    /** So sieht die laufende Uhr gerade aus. */
    private fun stop(base: Long): String {
        val s = max(0, (face.now - base) / 1000)
        return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s % 3600 / 60, s % 60) else "%02d:%02d".format(s / 60, s % 60)
    }

    private fun clockSize(base: Long, width: Float, max: Float) = size(stop(base), width, max, true)

    private fun clock(box: Box, base: Long, ticking: Boolean, max: Float, align: Align = Align.START) {
        val high = min(box.h, clockSize(base, box.w, min(max, box.h / LINE)) * LINE)
        put(Box(box.x, box.y + (box.h - high) / 2, box.w, high), Part.Clock(base, ticking, align))
    }

    /**
     * @param rank 0 steht immer da, je höher, desto eher entfällt der Block @param gap Abstand zum Block darüber
     * @param lift ab diesem Rang bekommt der Block seine ideale Höhe, bevor weitere Blöcke dazukommen @param step reicht es dafür nicht, genügt diese
     * @param after steht nur da, wenn auch dieser Block da ist, damit eine Liste keine Lücken hat
     */
    private class Block(val rank: Int, val min: Float, val ideal: Float = min, val max: Float = ideal, val gap: Float = 6f, val lift: Int = 99, val step: Float = ideal, val after: Block? = null, val draw: (Box) -> Unit)

    private fun needs(blocks: List<Block>, lifted: Map<Block, Float>) =
        blocks.sumOf { (lifted[it] ?: it.min).toDouble() }.toFloat() + blocks.drop(1).sumOf { it.gap.toDouble() }.toFloat()

    /** Setzt Blöcke untereinander und verteilt den übrigen Platz. */
    private fun stack(area: Box, blocks: List<Block>) {
        val kept = HashSet<Block>()
        val lifted = HashMap<Block, Float>()
        for ((rank, b) in (blocks.map { it.rank to it } + blocks.filter { it.lift < 99 }.map { it.lift to it }).sortedBy { it.first }) {
            val free = area.h + 0.5f - needs(blocks.filter { it in kept || it === b }, lifted)
            if (b in kept && rank == b.lift) {
                val high = min(b.ideal, b.min + free)
                if (high >= b.step && high > b.min) lifted[b] = high
            } else if (b.rank == 0 || free >= 0 && (b.after == null || b.after in kept)) kept += b
        }
        val order = blocks.filter { it in kept }
        if (order.isEmpty()) return
        val high = FloatArray(order.size) { lifted[order[it]] ?: order[it].min }
        val need = needs(order, lifted)
        var free = area.h - need
        // Ist selbst das Nötigste zu hoch, schrumpft alles gleichmäßig
        val squeeze = if (free < 0) area.h / need else 1f
        for (goal in listOf<(Block) -> Float>({ it.ideal }, { it.max })) {
            val want = order.indices.sumOf { max(0f, goal(order[it]) - high[it]).toDouble() }.toFloat()
            if (free <= 0 || want <= 0) continue
            val part = min(1f, free / want)
            for (i in order.indices) high[i] += max(0f, goal(order[i]) - high[i]) * part
            free -= want * part
        }
        val extra = max(0f, free) / order.size
        var y = area.y + extra / 2
        for ((i, b) in order.withIndex()) {
            if (i > 0) y += b.gap * squeeze + extra
            b.draw(Box(area.x, y, area.w, high[i] * squeeze))
            y += high[i] * squeeze
        }
    }

    // ---- Bausteine

    /** Aussicht: schmal in einer Zeile, mit mehr Höhe groß in zwei. */
    private fun forecast(box: Box, align: Align = Align.START) {
        val ink = if (face.hot) Ink.HOT else Ink.SOFT
        if (box.h < 36 * min(fs, 1.2f) || face.value.isEmpty() || face.label.isEmpty()) return line(box, face.lines, 15f, ink, align)
        val top = box.h * 0.42f
        line(Box(box.x, box.y, box.w, top), face.label, 15f, ink, align)
        line(Box(box.x, box.y + top, box.w, box.h - top), face.value, 28f, Ink.STRONG, align)
    }

    private fun progress(box: Box) {
        val share = ((face.now - face.since).toFloat() / (face.until - face.since)).coerceIn(0.03f, 1f)
        put(box, Part.Fill("track"))
        put(box.left(max(box.h, box.w * share)), Part.Fill("sleep"))
    }

    private val running = face.until > face.since && face.since > 0

    private fun bar(rank: Int) = Block(rank, 32f, 38f, 54f, 7f) { put(it, Part.Bar()) }

    /** Letzte Einträge, je nach Breite mit langem oder kurzem Text. */
    private fun rows(rank: Int, rows: List<JSONObject>, most: Int, high: Float = 24f, edge: Float = 0f): List<Block> = rows.take(most).fold(emptyList()) { list, r ->
        list + Block(rank + list.size, high, high * 1.2f, high * 1.4f, if (list.isEmpty()) 7f else 3f, after = list.lastOrNull()) { entry(Box(it.x + edge, it.y, it.w - 2 * edge, it.h), r) }
    }

    private fun entry(box: Box, r: JSONObject) {
        val head = r.optString("head")
        if (head.isNotEmpty()) return line(box, head, 13f, Ink.SOFT)
        val tone = r.optString("tone")
        val d = if (tone.isEmpty()) 0f else min(min(box.h * 0.9f, 30f), box.w * 0.36f)
        if (d > 0) put(Box(box.x, box.y + (box.h - d) / 2, d, d), Part.Dot(tone))
        val left = if (d > 0) d + 8 else 0f
        val max = min(15f * fs, box.h * 0.58f)
        // Schmal überall die kurze Fassung, sonst wäre jede Zeile anders groß
        val tight = box.w < 190
        // Milch, die zu lange liegt
        val over = r.optLong("until").let { it in 1..face.now }
        val late = if (over) Ink.HOT else Ink.SOFT
        val whens = if (over) face.word(R.string.w_milk_over) else r.optString("when").let { if (tight) it.removePrefix("bis ") else it }
        val (time, timeSize) = pick(listOf(whens), box.w * 0.5f, max * 0.95f)
        val timeWide = min(measure(time, timeSize, false) + 2, box.w * 0.5f)
        val space = Box(box.x + left, box.y, box.w - left - timeWide - 6, box.h)
        if (space.w < 36 && tone.isNotEmpty()) {
            // Nur Zeichen und Uhrzeit, mittig
            val free = min(measure(whens, max * 0.95f, false) + 2, box.w - d - 4)
            val x = box.x + (box.w - d - 5 - free).coerceAtLeast(0f) / 2
            spots.removeAt(spots.lastIndex)
            put(Box(x, box.y + (box.h - d) / 2, d, d), Part.Dot(tone))
            return line(Box(x + d + 5, box.y, free, box.h), whens, max * 0.95f / fs, late)
        }
        line(space, if (tight) listOf(r.optString("short")) else listOf(r.optString("text"), r.optString("short")), max / fs, Ink.PLAIN)
        line(Box(box.right - timeWide, box.y, timeWide, box.h), time, max * 0.95f / fs, late, Align.END)
    }

    /** Runde Tasten in Zeilen. @param rows die Zeilen, die es geworden sind */
    private fun buttons(rows: List<Box>, cols: Int, want: Int, labels: Boolean = true) {
        if (rows.isEmpty()) return
        val all = Box(rows[0].x, rows[0].y, rows[0].w, rows.last().bottom - rows[0].y)
        val panel = face.panel?.takeIf { panelFits(it.optString("mode"), all.w, all.h) }
        if (panel != null) return panel(all, panel)
        val keys = face.keys(min(want, cols * rows.size))
        keys.chunked(cols).forEachIndexed { r, line ->
            val row = rows.getOrNull(r) ?: return@forEachIndexed
            val cell = row.w / max(line.size, if (r > 0) cols else line.size)
            // Die letzte Zeile steht mittig, wenn sie nicht voll ist
            val start = row.x + (row.w - cell * line.size) / 2
            val names = line.map { name(it, all) }
            line.forEachIndexed { i, key -> button(Box(start + i * cell, row.y, cell, row.h), key, all, if (labels) names else emptyList()) }
        }
    }

    private fun split(b: Box, lines: Int, into: ArrayList<Box>) {
        val high = (b.h - 4 * (lines - 1)) / lines
        repeat(lines) { into += Box(b.x, b.y + it * (high + 4), b.w, high) }
    }

    /** Passen nicht alle Tasten in eine Zeile, verteilen sie sich gleichmäßig: drei und zwei statt vier und eine. */
    private fun even(fit: Int): Int {
        val most = fit.coerceIn(1, face.most)
        return ceil(face.most / ceil(face.most / most.toFloat())).toInt()
    }

    /** Ohne Platz für die Auswahl trägt die Taste direkt ein, was üblich ist. Dann steht das auch darauf. */
    private fun direct(key: String, room: Box) = (key in Face.FEEDS || key in Face.OUTS && face.places.isNotEmpty()) && !panelFits(key, room.w, room.h)

    /** Wann zuletzt. Steht auf der Taste die Mahlzeit, die sie einträgt, gehörte die Uhrzeit darunter zu einer anderen. */
    private fun time(key: String, room: Box) = when {
        !direct(key, room) -> face.time(key)
        key == "solid" && face.meal.isNotEmpty() -> ""
        // Hier steht, wohin die Taste einträgt
        key in Face.OUTS -> face.placeName
        else -> face.time(key)
    }

    private fun name(key: String, room: Box): String = when {
        key == "sleep" && face.since > 0 -> face.word(R.string.w_wake)
        key == "wake" -> face.word(R.string.w_sleeping)
        face.undoes(key) -> face.word(R.string.w_undo)
        direct(key, room) && key == "bottle" -> "${face.state?.optJSONObject("bottle")?.optInt("ml") ?: 90} ml"
        direct(key, room) && key == "breast" && face.text("side").isNotEmpty() -> face.word(if (face.text("side") == "L") R.string.side_left else R.string.side_right)
        direct(key, room) && key == "solid" && face.meal.isNotEmpty() -> face.meal
        key == "solid" -> face.food
        else -> face.word(
            when (key) {
                "sleep" -> R.string.w_sleep
                "breast" -> R.string.w_breast
                "bottle" -> R.string.w_bottle
                "wet" -> R.string.w_wet
                "dirty" -> R.string.w_dirty
                "swap" -> R.string.w_swap
                else -> R.string.w_done
            },
        )
    }

    /**
     * Beim Schlaf zeigt die Taste, was gerade ist: Auge zu, solange das Kind schläft, sonst offen. Auch gleich nach dem Tipp,
     * ein zweiter Tipp nimmt ihn dann zurück. Alle anderen Tasten zeigen so lange den Pfeil.
     */
    private fun key(key: String, command: String, dot: Box) = when (key) {
        "sleep" -> Part.Button(key, command, dot, "wake")
        "wake" -> Part.Button(key, command, dot, "sleep")
        else -> Part.Button(if (command == "UNDO") "undo" else key, command, dot)
    }

    private fun command(key: String, room: Box) = if (face.undoes(key)) "UNDO" else key.uppercase() + if (direct(key, room)) "NOW" else ""

    /** Kreis, darunter Name und letzte Uhrzeit, soweit die Höhe reicht. @param names alle Namen der Zeile, damit sie gleich groß sind */
    private fun button(cell: Box, key: String, room: Box, names: List<String>) {
        val max = min(cell.w * 0.27f, 15f) * min(fs, 1.25f)
        val label = names.minOfOrNull { size(it, cell.w - 2, max, true) } ?: 0f
        val time = time(key, room)
        val anyTime = TIMED.any { face.time(it).isNotEmpty() }
        val labelHigh = label * LINE
        val timeHigh = label * 0.92f * LINE
        val withLabel = cell.h >= DOT + labelHigh + 2 && label >= 9f
        val withTime = withLabel && anyTime && cell.h >= DOT + labelHigh + timeHigh + 3
        val text = (if (withLabel) labelHigh + 2 else 0f) + (if (withTime) timeHigh + 1 else 0f)
        val d = min(min(if (names.isEmpty()) cell.w else max(cell.w * 0.88f, 40f), cell.h - text), BIG)
        val top = cell.y + (cell.h - d - text) / 2
        val dot = Box(cell.x + (cell.w - d) / 2, top, d, d)
        put(cell, key(key, command(key, room), dot))
        if (withLabel) put(Box(cell.x + 1, dot.bottom + 2, cell.w - 2, labelHigh), Part.Text(name(key, room), Ink.STRONG, Align.CENTER))
        if (withTime && time.isNotEmpty() && !face.undoes(key)) line(Box(cell.x + 1, dot.bottom + 2 + labelHigh + 1, cell.w - 2, timeHigh), time, 15f, Ink.SOFT, Align.CENTER)
    }

    private fun panelFits(mode: String, width: Float, height: Float) = when (mode) {
        "bottle" -> width >= 176 && height >= 40 || width >= 92 && height >= 88
        "breast" -> width >= 104 && height >= 38 || width >= 50 && height >= 84
        "solid" -> width >= 156 && height >= 38 || width >= 100 && height >= 84 || width >= 50 && height >= 126
        "wet", "dirty" -> face.places.isNotEmpty() && (width >= 204 && height >= 38 || width >= 132 && height >= 84 || width >= 66 && height >= 126)
        else -> false
    }

    /** Auswahl nach dem Tipp auf Stillen, Flasche oder Brei, mit Töpfchen auch bei Klein und Groß. */
    private fun panel(area: Box, panel: JSONObject) {
        val mode = panel.optString("mode")
        if (mode == "bottle") {
            val ml = face.word(R.string.w_ml).format(panel.optInt("ml"))
            if (area.w >= 176 && (area.h < 88 || area.w >= 230)) {
                val d = min(min(area.h, 58f), area.w / 4.6f)
                val a = area.mid(min(area.w, d * 8), d)
                val close = a.w >= d * 5.6f
                var x = a.x
                if (close) {
                    round(Box(x, a.y, d, d), "close", "CLOSE")
                    x += d + 8
                }
                round(Box(x, a.y, d, d), "less", "LESS")
                round(Box(a.right - d, a.y, d, d), "save", "SAVE")
                round(Box(a.right - 2 * d - 5, a.y, d, d), "more", "MORE")
                line(Box(x + d + 2, a.y, a.right - 2 * d - 5 - x - d - 4, d), ml, d * 0.42f, Ink.STRONG, Align.CENTER)
                return
            }
            val a = area.mid(min(area.w, 200f), min(area.h, 150f))
            val ch = a.h / 2
            val cw = a.w / 2
            val d = min(min(ch, cw) - 2, BIG)
            line(Box(a.x, a.y, cw, ch), ml, 20f, Ink.STRONG, Align.CENTER)
            round(Box(a.x + cw, a.y, cw, ch).mid(d, d), "save", "SAVE")
            round(Box(a.x, a.y + ch, cw, ch).mid(d, d), "less", "LESS")
            round(Box(a.x + cw, a.y + ch, cw, ch).mid(d, d), "more", "MORE")
            return
        }
        val side = face.text("side")
        val pills = if (mode == "breast") {
            listOf(Part.Pill(face.word(R.string.side_left), "LEFT", if (side == "L") "breast" else ""), Part.Pill(face.word(R.string.side_right), "RIGHT", if (side == "R") "breast" else ""))
        } else if (mode in Face.OUTS) {
            face.places.map { (key, name) -> Part.Pill(name, mode.uppercase() + key.uppercase(), if (key == face.place) mode else "") }
        } else {
            listOf(Part.Pill(face.word(R.string.w_taste), "TASTE", ""), Part.Pill(face.word(R.string.w_some), "SOME", "solid"), Part.Pill(face.word(R.string.w_lots), "LOTS", ""))
        }
        val each = if (mode == "breast") 52f else if (mode in Face.OUTS) 66f else 50f
        if (area.w >= pills.size * each && (area.h < 84 || area.w >= 230)) {
            val high = min(area.h, 54f)
            val a = area.mid(area.w, high)
            val close = a.w >= pills.size * (each + 6) + high + 6
            if (close) round(Box(a.x, a.y, high, high), "close", "CLOSE")
            val from = if (close) high + 6 else 0f
            val wide = (a.w - from - 6 * (pills.size - 1)) / pills.size
            pills.forEachIndexed { i, p -> put(Box(a.x + from + i * (wide + 6), a.y, wide, high), p) }
            return
        }
        // Schmal: untereinander, oder zu zweit nebeneinander mit dem Schließen als viertem Feld
        val cols = if (mode != "breast" && area.w >= 2 * each && area.h < 126) 2 else 1
        val rows = ceil(pills.size / cols.toFloat()).toInt()
        val high = min((area.h - 5 * (rows - 1)) / rows, 54f)
        val a = area.mid(area.w, high * rows + 5 * (rows - 1))
        val wide = (a.w - 5 * (cols - 1)) / cols
        pills.forEachIndexed { i, p -> put(Box(a.x + i % cols * (wide + 5), a.y + i / cols * (high + 5), wide, high), p) }
        if (cols == 2) round(Box(a.x + wide + 5, a.y + high + 5, wide, high).mid(min(high, wide), min(high, wide)), "close", "CLOSE")
    }

    private fun round(box: Box, key: String, command: String) = put(box, Part.Button(key, command, box))

    /** Spalten und Zeilen, in denen möglichst viele Felder möglichst groß werden. @param score größer ist besser, 0 passt nicht */
    /** @param list bei gleich gutem Platz lieber untereinander als nebeneinander */
    private fun grid(area: Box, most: Int, list: Boolean = false, score: (Float, Float) -> Float): Triple<Int, Int, Int>? {
        for (n in most downTo 1) {
            val best = (if (list) n downTo 1 else 1..n).map { rows -> Triple(n, ceil(n / rows.toFloat()).toInt(), rows) }
                .map { it to score(area.w / it.second, area.h / it.third) }.filter { it.second > 0 }.maxByOrNull { it.second }
            if (best != null) return best.first
        }
        return null
    }

    // ---- Widgets

    private val pad = (min(w, h) * 0.08f).coerceIn(6f, 14f)
    private val area = Box(0f, 0f, w, h).inset(pad)

    /** Flach wie eine Zeile: links der Zustand, rechts Uhr und Tasten. */
    private fun flat(most: Int, withClock: Boolean) {
        val a = Box(0f, 0f, w, h).inset(min(14f, w * 0.08f), min(pad, 7f))
        val d = min(a.h, 54f).coerceAtLeast(min(40f, h))
        val text = 84f * min(fs, 1.3f)
        // Noch nichts eingetragen: Dann ist die Taste das Wichtigste
        val n = floor((a.w - text) / (d + 6)).toInt().coerceIn(0, most)
        var right = a.right
        if (n > 0) {
            val wide = min((a.w - text) / n, d * 1.35f)
            val box = Box(a.right - wide * n, a.y + (a.h - d) / 2, wide * n, d)
            buttons(listOf(box), n, n, h >= 74)
            right = box.x - 6
        }
        if (withClock && face.base > 0) {
            val wide = right - a.x - text - 8
            val size = min(min(wide / measure(stop(face.base), 1f, true), a.h * 0.62f), 44f)
            if (size >= 17) {
                val cw = measure(stop(face.base), size, true) + 4
                clock(Box(right - cw, a.y, cw, a.h), face.base, face.ticking, size, Align.END)
                right -= cw + 8
            }
        }
        val t = Box(a.x, a.y, right - a.x, a.h)
        stack(t, listOf(
            Block(0, 13f, 19f * fs, 26f * fs, 2f) { line(it, face.titles + face.head, 21f, Ink.STRONG) },
            Block(1, 12f, 17f * fs, 22f * fs, 2f) { line(it, face.lines, 17f, if (face.hot) Ink.HOT else Ink.SOFT) },
        ))
    }

    /** Schmal wie ein einzelnes Feld: alles mittig untereinander. */
    private fun slim(most: Int) {
        val a = Box(0f, 0f, w, h).inset(min(5f, w * 0.07f), min(pad, 7f))
        if (face.base <= 0) return single(face.sleepKey)
        val size = clockSize(face.base, a.w, 34f)
        val cols = max(1, floor(a.w / 46).toInt())
        val rows = ArrayList<Box>()
        val lines = ceil(min(most, face.most) / cols.toFloat()).toInt()
        stack(a, listOf(
            Block(2, 13f, 17f, 21f) { line(it, listOf(face.title.takeIf { t -> Face.SINCE !in t }.orEmpty(), face.head), 15f, Ink.SOFT, Align.CENTER) },
            Block(0, min(18f, size * LINE), size * LINE, size * LINE, 1f) { clock(it, face.base, face.ticking, size, Align.CENTER) },
            Block(1, 13f, 17f, 21f, 1f) { line(it, face.lines, 15f, if (face.hot) Ink.HOT else Ink.SOFT, Align.CENTER) },
        ) + (0 until lines).map { i -> Block(3 + i, 44f, 60f, 78f, 6f) { rows += it } } + (if (most > 1) rows(12, face.list("recent").filter { !it.has("head") }, 6, 20f) else naps()).filter { h > 240 })
        buttons(rows, cols, most)
    }

    /** Letzte Schlafdauern für die schmalste Fassung. */
    private fun naps() = (face.state?.optJSONObject("nights")?.optJSONArray("rows")?.objects() ?: emptyList()).fold(emptyList<Block>()) { list, r ->
        list + Block(12 + list.size, 32f, 38f, 46f, 4f, after = list.lastOrNull()) { b ->
            line(Box(b.x, b.y, b.w, b.h * 0.46f), r.optString("short"), 12f, Ink.SOFT, Align.CENTER)
            line(Box(b.x, b.y + b.h * 0.46f, b.w, b.h * 0.54f), r.optString("when"), 15f, Ink.STRONG, Align.CENTER)
        }
    }

    private fun sleep() {
        if (w < 100) return slim(1)
        if (h < 92) return flat(1, true)
        val nights = face.state?.optJSONObject("nights")
        val past = nights?.optJSONArray("rows")?.objects() ?: emptyList()
        val sum = nights?.optString("sum").orEmpty()
        val days = face.state?.optJSONObject("week")?.optJSONArray("days")?.objects() ?: emptyList()
        val more = listOf(bar(6)).filter { face.ready && area.w >= 100 } +
            listOf(Block(7, 16f, 19f * fs, 22f * fs, 8f) { line(it, listOf("$sum geschlafen", sum), 15f, Ink.SOFT) }).filter { sum.isNotEmpty() } +
            rows(8, past, 8, 21f) +
            listOf(Block(20, 84f, 110f, 190f, 12f) { b ->
                columns(Box(b.x, b.y, b.w, b.h - 17), days, true)
                names(Box(b.x, b.bottom - 15, b.w, 15f), days)
            }).filter { days.any { it.optInt("night") + it.optInt("nap") > 0 } && area.w >= 100 }
        if (w >= 460 && h >= 170 && h < w * 0.9f && past.isNotEmpty()) {
            sleepNow(area.left(area.w * 0.56f), listOf(bar(6)))
            return stack(area.rest(area.w * 0.56f + 20), more.drop(1))
        }
        sleepNow(area, more)
    }

    private fun sleepNow(a: Box, more: List<Block>) {
        val ticks = face.base > 0
        if (a.w < 176) {
            val d = (a.w * 0.42f).coerceIn(42f, 56f)
            val limit = if (ticks) clockSize(face.base, a.w, 56f) * LINE else 0f
            return stack(a, listOf(
                Block(0, 42f, d, d) { b ->
                    val side = min(d, b.h)
                    val t = Box(b.x, b.y, b.w - side - 6, b.h)
                    line(Box(t.x, t.y + t.h * 0.02f, t.w, t.h * 0.54f), listOf(face.head, face.head.substringAfterLast(' ').replaceFirstChar { it.uppercase() }), 20f, Ink.STRONG)
                    line(Box(t.x, t.y + t.h * 0.56f, t.w, t.h * 0.42f), face.tail, 14f, Ink.SOFT)
                    buttons(listOf(Box(b.right - side, b.y, side, side)), 1, 1, false)
                },
            ) + listOf(
                Block(2, 24f, min(40f, limit), limit, lift = 4) { clock(it, face.base, face.ticking, 56f) },
            ).filter { ticks } + listOf(
                Block(3, 5f, 6f, 7f, 7f) { progress(it) },
            ).filter { running } + Block(1, 16f, 42f, 50f, 7f, lift = 5) { forecast(it) } + more)
        }
        // Breit: Zustand und Aussicht in einer Zeile, wenn darunter kein Platz mehr für eine eigene ist
        val own = a.h >= 16 + 46 + 18 + 14
        val limit = if (ticks) clockSize(face.base, a.w - 64, 84f) * LINE else 56f
        stack(a, listOf(
            Block(0, 15f, 19f * fs, 24f * fs) { b ->
                if (own) return@Block line(b, face.titles, 18f, Ink.SOFT)
                val left = pick(face.titles, b.w * 0.56f, 16f).let { measure(it.first, it.second, false) } + 10
                line(b.left(left), face.titles, 16f, Ink.SOFT)
                line(b.rest(left), face.lines, 16f, if (face.hot) Ink.HOT else Ink.SOFT, Align.END)
            },
            Block(0, 44f, 54f, max(54f, limit), 4f, lift = 4) { b ->
                val d = min(b.h, 68f).coerceAtLeast(min(44f, b.h))
                if (ticks) clock(b.left(b.w - d - 8), face.base, face.ticking, 84f)
                buttons(listOf(Box(b.right - d, b.y + (b.h - d) / 2, d, d)), 1, 1, false)
            },
        ) + listOf(Block(3, 5f, 6f, 8f, 7f) { progress(it) }).filter { running } + listOf(
            Block(1, 16f, 21f * fs, 27f * fs, 6f) { b ->
                if (face.value.isEmpty()) return@Block line(b, face.lines, 17f, Ink.SOFT)
                val right = measure(face.value, min(22f * fs, b.h / LINE), true) + 4
                line(b.left(b.w - right - 6), face.label, 17f, if (face.hot) Ink.HOT else Ink.SOFT)
                line(b.rest(b.w - right), face.value, 22f, Ink.STRONG, Align.END)
            },
        ).filter { own } + more)
    }

    /** Kopf vom Überblick: links seit wann, rechts wann sich das ändert. Flach nur als zwei Zeilen Text. */
    private fun status(b: Box) {
        if (b.h < 46) {
            line(Box(b.x, b.y, b.w, b.h * 0.54f), face.titles, 18f, Ink.STRONG)
            return line(Box(b.x, b.y + b.h * 0.56f, b.w, b.h * 0.44f), face.lines, 15f, if (face.hot) Ink.HOT else Ink.SOFT)
        }
        val top = min(b.h * 0.34f, 22f * fs)
        val low = Box(b.x, b.y + top, b.w, b.h - top)
        val value = min(low.h / LINE, 36f) * 0.8f
        val right = if (face.value.isEmpty()) 0f else max(measure(face.value, value, true), 0f) + 4
        val titleMax = min(16f * fs, top / LINE)
        // Die Beschriftung braucht oft mehr Platz als die Uhrzeit darunter. Dann steht links nur „Mila wach“, den Rest sagt die Uhr
        val labels = if (face.value.isEmpty()) listOf("") else listOf(face.label, face.lines.getOrElse(1) { face.lines[0] }.removeSuffix(" ${face.value}"))
        val pairs = listOf(face.title, face.head, face.titles.last()).flatMap { t -> labels.map { t to it } }
        val need = { p: Pair<String, String> -> measure(p.first, titleMax, false) + measure(p.second, titleMax, false) + 14 }
        val (title, label) = pairs.firstOrNull { need(it) * 0.86f <= b.w } ?: pairs.minBy(need)
        val each = min(1f, b.w / need(title to label))
        val labelWide = measure(label, titleMax, false) * each + 2
        line(Box(b.x, b.y, b.w - labelWide - 8, top), title, titleMax * each / fs, Ink.SOFT)
        if (face.base > 0) clock(Box(low.x, low.y, low.w - right - 10, low.h), face.base, face.ticking, 64f)
        if (face.value.isEmpty()) return line(low, if (face.base > 0) listOf("") else face.lines, 15f, Ink.SOFT)
        line(Box(b.right - labelWide, b.y, labelWide, top), label, titleMax * each / fs, if (face.hot) Ink.HOT else Ink.SOFT, Align.END)
        line(Box(b.right - right, low.y, right, low.h), face.value, value, Ink.STRONG, Align.END)
    }

    /** Letzte Mahlzeit und Windeln nebeneinander, nur mit Zeichen. */
    private fun facts(b: Box) {
        val facts = face.list("facts")
        val texts = facts.map { f -> f.optString("text").let { if (b.w < 190 || facts.size * 60 > b.w * 0.7f && b.w < 240) it.substringAfterLast(", ") else it } }
        val size = min(14f * fs, b.h / LINE)
        val icon = min(b.h, 17f)
        var wide = texts.map { measure(it, size, false) + icon + 6 }
        while (wide.size > 1 && wide.sum() + 5 * (wide.size - 1) > b.w) wide = wide.dropLast(1)
        val gap = ((b.w - wide.sum()) / max(1, wide.size - 1)).coerceIn(4f, 40f)
        var x = b.x
        facts.take(wide.size).forEachIndexed { i, f ->
            val room = min(wide[i], b.right - x)
            put(Box(x, b.y + (b.h - icon) / 2, icon, icon), Part.Icon(f.optString("tone")))
            line(Box(x + icon + 4, b.y, room - icon - 4, b.h), texts[i], size / fs, Ink.SOFT)
            x += room + gap
        }
    }

    private fun today() {
        if (w < 100) return slim(6)
        if (h < 92) return flat(5, w > 330)
        val split = w >= 460 && h >= 170 && h < w * 0.9f
        val a = if (split) area.left(area.w * 0.56f) else area
        val recent = face.list("recent").filter { !it.has("head") }
        val facts = face.list("facts").isNotEmpty()
        val note = face.others.ifEmpty { face.text("sum") }
        // Tasten dürfen bis fast an den Rand, der Text nicht
        val edge = min(6f, pad - 4)
        val wide = a.w >= 166
        val cols = floor((a.w + 2 * edge) / 46f).toInt().let { if (wide || h < 150) it.coerceIn(1, face.most) else even(it) }
        val rows = ArrayList<Box>()
        val actions = (0 until ceil(face.most / cols.toFloat()).toInt().coerceAtMost(if (wide) 1 else 3)).map { i ->
            Block(if (i == 0) 0 else 2 + i, 41f, 64f, 98f, if (i == 0) 6f else 4f, lift = if (wide) 3 else 99) { rows += Box(it.x - edge, it.y, it.w + 2 * edge, it.h) }
        }
        val lower = listOf(Block(5, 15f, 18f * fs, 21f * fs, 5f) { facts(it) }).filter { facts && a.w >= 100 } +
            listOf(Block(6, 15f, 18f * fs, 21f * fs, 4f) { line(it, shorter(note), 14f, Ink.SOFT) }).filter { note.isNotEmpty() && a.w >= 140 }
        val list = rows(7, recent, if (split) 0 else 14)
        if (wide) {
            stack(a, listOf(Block(0, 34f, 57f, 104f, lift = 1) { status(it) }) + listOf(bar(2)).filter { face.ready } + lower + actions + list)
        } else {
            val limit = if (face.base > 0) clockSize(face.base, a.w, 52f) * LINE else 0f
            stack(a, listOf(Block(0, 15f, 19f * fs, 22f * fs) { line(it, face.titles + face.head, 17f, if (face.base > 0) Ink.SOFT else Ink.STRONG) }) +
                listOf(Block(2, 24f, min(38f, limit), limit, 1f, lift = 4) { clock(it, face.base, face.ticking, 52f) }).filter { face.base > 0 } +
                Block(1, 14f, 18f * fs, 21f * fs, 2f) { line(it, face.lines, 16f, if (face.hot) Ink.HOT else Ink.SOFT) } +
                listOf(bar(5)).filter { face.ready } + actions + lower.map { Block(it.rank + 1, it.min, it.ideal, it.max, it.gap, draw = it.draw) } + list)
        }
        buttons(rows, cols, cols * rows.size)
        if (split) stack(area.rest(area.w * 0.56f + 20), rows(0, recent, max(1, floor(area.h / 29).toInt())))
    }

    private fun ring() {
        val p = min(8f, pad)
        val all = Box(0f, 0f, w, h).inset(p)
        if (w - h >= 78) {
            val side = min(all.h, all.w * 0.56f)
            val art = Box(all.x, all.y + (all.h - side) / 2, side, side)
            var from = art.right + 12
            if (side < 66 && face.base > 0) {
                // Zu klein für Zahlen in der Mitte: Die Uhr steht daneben
                put(art, Part.Ring(false))
                val size = clockSize(face.base, (all.w - side) * 0.4f, 30f)
                val wide = measure(stop(face.base).replace(Regex("\\d"), "0"), size, true) + 8
                clock(Box(from, all.y, wide, all.h), face.base, face.ticking, size)
                from += wide + 8
            } else {
                dial(art, false)
            }
            val right = Box(from, all.y + 2, all.right - from - 2, all.h - 4)
            val cols = even(floor(right.w / 46f).toInt())
            val rows = ArrayList<Box>()
            val lines = ceil(face.most / cols.toFloat()).toInt().coerceAtMost(3)
            stack(right, listOf(
                Block(0, 14f, 20f * fs, 24f * fs) { line(it, face.titles + listOf(face.head), 18f, Ink.STRONG) },
                Block(1, 14f, 42f, 54f, 3f) { forecast(it) },
            ) + (0 until lines).map { i -> Block(2 + i, 44f, 60f, 84f, if (i == 0) 6f else 4f) { rows += it } } +
                listOf(Block(6, 15f, 18f * fs, 21f * fs, 6f) { facts(it) }).filter { right.w >= 130 && face.list("facts").isNotEmpty() } +
                rows(7, face.list("recent").filter { !it.has("head") }, 10))
            return buttons(rows, cols, cols * rows.size)
        }
        if (all.w - all.h >= 50 && all.h >= 120) {
            // Neben dem Kreis bleibt genau eine Spalte frei
            dial(Box(all.x, all.y, all.h, all.h), true)
            val column = Box(all.x + all.h + 4, all.y, all.w - all.h - 4, all.h)
            val n = floor((column.h + 4) / 50).toInt().coerceIn(1, face.most)
            return buttons(ArrayList<Box>().also { split(column, n, it) }, 1, n, false)
        }
        val whole = min(all.w, all.h)
        // In einem kleinen Kreis ist nur für die Uhr Platz, der Rest steht darunter
        val small = whole < 156
        val cols = floor(all.w / 46f).toInt().let { if (h < w + 140) it.coerceIn(1, face.most) else even(it) }
        val rows = ArrayList<Box>()
        val lines = ceil(face.most / cols.toFloat()).toInt().coerceAtMost(3)
        var art = all
        var titled = false
        stack(all, listOf(
            // Fast quadratisch: Der Kreis nimmt alles. Erst wenn darunter eine Zeile Platz hat, teilt er sich die Fläche
            Block(0, if (all.h - all.w < 44) whole else min(all.w, all.h * 0.66f), all.w, all.w) { art = it.mid(min(it.w, it.h), min(it.w, it.h)) },
        ) + listOf(
            Block(1, 13f, 17f * fs, 20f * fs, 3f) {
                titled = true
                line(it, listOf(face.title.removePrefix("${face.text("who")} ").replaceFirstChar { c -> c.uppercase() }, face.tail.ifEmpty { face.lines.last() }), 15f, Ink.SOFT, Align.CENTER)
            },
        ).filter { small } + listOf(
            Block(2, 13f, 17f * fs, 20f * fs, 1f) { line(it, face.lines, 15f, if (face.hot) Ink.HOT else Ink.SOFT, Align.CENTER) },
        ).filter { small && (face.base > 0 || all.w >= 110) } + (0 until lines).map { i -> Block(3 + i, 44f, 62f, 86f, if (i == 0) 7f else 4f) { rows += it } } +
            listOf(Block(7, 15f, 18f * fs, 21f * fs, 6f) { facts(Box(it.x + 6, it.y, it.w - 12, it.h)) }).filter { all.w >= 130 && face.list("facts").isNotEmpty() } +
            rows(8, face.list("recent").filter { !it.has("head") }, 10, edge = 6f).filter { all.w >= 52 })
        dial(art, !titled)
        buttons(rows, cols, cols * rows.size)
    }

    /**
     * Kreis mit Uhr in der Mitte. Ab mittlerer Größe steht dort auch, was ist und was kommt.
     *
     * @param captions auch ein kleiner Kreis sagt in der Mitte, was die Uhr misst
     */
    private fun dial(b: Box, captions: Boolean) {
        put(b, Part.Ring(b.w >= 180))
        // Freier Platz innerhalb des Rings, oben und unten schmaler
        val wide = b.w * (if (b.w >= 180) 0.5f else 0.6f)
        val small = b.w * 0.062f
        val labels = small >= 9.2f
        if (face.base <= 0) return line(b.mid(wide, b.w * 0.14f), if (size(face.title, wide, 17f) >= 9.5f) face.title else "–", 17f, Ink.SOFT, Align.CENTER)
        val size = clockSize(face.base, wide, b.w * 0.2f)
        val high = size * LINE
        val line = min(small, 17f) * LINE
        val top = b.y + (b.h - high) / 2
        clock(Box(b.x + (b.w - wide) / 2, top, wide, high), face.base, face.ticking, size, Align.CENTER)
        if (!labels) {
            if (!captions || b.w < 104) return
            line(Box(b.x + (b.w - wide) / 2, top - 11, wide, 13f), face.head, 11f, Ink.SOFT, Align.CENTER)
            return line(Box(b.x + (b.w - wide) / 2, top + high - 2, wide, 13f), face.tail, 11f, Ink.SOFT, Align.CENTER)
        }
        val tight = wide * 0.9f
        line(Box(b.x + (b.w - tight) / 2, top - line, tight, line), listOf(face.feed?.optString("title") ?: face.text("who").let { if (it.isEmpty()) "${face.head} seit" else face.head }, face.head), 17f, Ink.SOFT, Align.CENTER)
        if (face.value.isNotEmpty()) line(Box(b.x + (b.w - tight) / 2, top + high, tight, line), face.lines.drop(if (face.feed == null) 1 else 0), 17f, if (face.hot) Ink.HOT else Ink.SOFT, Align.CENTER)
    }

    private fun quick() {
        val a = Box(0f, 0f, w, h).inset(min(6f, w * 0.05f), min(pad, 7f))
        // Ab 62 dp zählt Größe nicht mehr, dann lieber weniger Zeilen
        val score = { cw: Float, ch: Float -> if (cw < 44 || ch < 42) 0f else min(min(cw, ch / 1.3f), 62f) }
        val (n, cols, lines) = grid(a, face.most, score = score) ?: return single(face.sleepKey)
        val rows = ArrayList<Box>()
        // Namen unter den Tasten gehen vor
        val tight = (if (a.h >= 64f * lines - 4) 64f else 46f) * lines - 4
        val text = { b: Box -> Box(b.x + 6, b.y, b.w - 12, b.h) }
        stack(a, listOf(Block(1, 34f, 40f * fs, 46f * fs) { b ->
            line(text(Box(b.x, b.y, b.w, b.h * 0.54f)), face.titles, 19f, Ink.STRONG)
            line(text(Box(b.x, b.y + b.h * 0.56f, b.w, b.h * 0.44f)), face.lines, 15f, if (face.hot) Ink.HOT else Ink.SOFT)
        }).filter { a.w >= 120 } + Block(0, tight, 84f * lines - 4, 116f * lines - 4, 7f, lift = 2, step = tight) { split(it, lines, rows) } +
            rows(3, face.list("recent").filter { !it.has("head") }, 10, edge = 6f).filter { a.w >= 120 })
        buttons(rows, cols, n)
    }

    /** Eine einzelne Taste, so groß wie möglich. Breit steht der Text daneben, mit viel Platz liegt die Auswahl offen. */
    private fun single(name: String) {
        val key = when {
            name == "sleep" || name == "wake" -> face.sleepKey
            name == "breast" && face.feed != null -> "done"
            else -> name
        }
        val a = Box(0f, 0f, w, h).inset(min(6f, w * 0.06f), min(pad, 6f))
        val open = face.panel?.takeIf { it.optString("mode") == key && panelFits(key, a.w, a.h) }
        if (open != null) return panel(a, open)
        val timer = when {
            key == "done" -> face.base
            key == "sleep" || key == "wake" -> face.since
            else -> 0L
        }
        val ticking = key != "done" || face.ticking
        val sleeps = key == "sleep" || key == "wake"
        val info = if (sleeps) face.lines.filter { face.feed == null } else listOf(time(if (key == "done") "breast" else key, a))
        val back = face.undoes(if (key == "done") "swap" else key)
        val undo = back && !sleeps
        val act = if (back) "UNDO" else command(key, a)
        val label = if (undo) face.word(R.string.w_undo) else if (sleeps && face.nap.isNotEmpty()) face.nap else name(key, a)
        if (a.w >= a.h * 1.35f && a.w >= 96) {
            val d = min(min(a.h, BIG), a.w * 0.44f)
            val dot = Box(a.x + 2, a.y + (a.h - d) / 2, d, d)
            put(Box(0f, 0f, w, h), key(key, act, dot))
            val t = Box(dot.right + 10, a.y, a.right - dot.right - 12, a.h).let { it.mid(it.w, min(it.h, 66f * fs)) }
            return stack(t, listOf(Block(0, 14f, 21f * fs, 28f * fs, 1f) { line(it, label, 22f, Ink.STRONG) }) +
                listOf(Block(1, 14f, 21f * fs, 30f * fs, 1f) { clock(it, timer, ticking, 24f) }).filter { timer > 0 && !undo } +
                listOf(Block(2, 12f, 17f * fs, 20f * fs, 1f) { line(it, info, 16f, if (face.hot && timer > 0) Ink.HOT else Ink.SOFT) }).filter { info.any { i -> i.isNotBlank() } && !undo })
        }
        stack(a, listOf(Block(0, min(40f, a.h), min(a.w, BIG), min(a.w, BIG * 1.2f)) { b ->
            val d = min(b.h, b.w)
            put(Box(0f, 0f, w, h), key(key, act, b.mid(d, d)))
        }) + listOf(Block(1, 12f, 17f * fs, 24f * fs, 2f) { line(it, label, 19f, Ink.STRONG, Align.CENTER) }) +
            listOf(Block(2, 12f, 16f * fs, 26f * fs, 0f) { clock(it, timer, ticking, 22f, Align.CENTER) }).filter { timer > 0 && !undo } +
            listOf(Block(3, 12f, 15f * fs, 20f * fs, 0f) { line(it, info, 15f, Ink.SOFT, Align.CENTER) }).filter { info.any { i -> i.isNotBlank() } && !undo })
    }

    private fun empty(a: Box) = line(a, listOf(face.word(if (face.ready) R.string.w_empty else R.string.widget_open), face.word(R.string.w_empty_short)), 16f, Ink.SOFT, Align.CENTER)

    private fun ago() {
        val a = Box(0f, 0f, w, h).inset(min(10f, w * 0.07f), min(pad, 8f))
        val data = face.state?.optJSONObject("ago")
        val drinking = face.feed?.let { JSONObject().put("tone", "breast").put("label", it.optString("title")).put("at", face.base).put("day", "").put("text", "") }
        fun items(key: String) = listOfNotNull(drinking) + (data?.optJSONArray(key)?.objects() ?: emptyList())
        val few = items("few")
        if (few.isEmpty()) return empty(a)
        // Nebeneinander: Kreis und Text in einer Zeile. Übereinander: wenn das Feld dafür zu schmal ist
        val score = { cw: Float, ch: Float -> min(1f, max(if (cw >= 100 && ch >= 34) min(cw / 150, ch / 40) else 0f, if (cw >= 54 && ch >= 48) min(cw / 76, ch / 84) else 0f)) }
        // Lieber drei gut lesbare als fünf winzige
        val all = items("more")
        val many = grid(a, all.size, true) { cw, ch -> if (ch < (if (cw >= 210) 40 else 46)) 0f else score(cw, ch) }?.takeIf { it.first == all.size && all.size > few.size && score(a.w / it.second, a.h / it.third) >= 0.72f }
        val (n, cols, lines) = many ?: grid(a, few.size, true, score) ?: Triple(1, 1, 1)
        val list = (if (many != null) all else few).take(n)
        val rows = ArrayList<Box>()
        val recent = face.list("recent").filter { !it.has("head") }
        val each = a.h / lines - 4
        stack(a, listOf(Block(0, min(34f, each) * lines + 4 * (lines - 1), 76f * lines - 4, 100f * lines - 4, 0f, lift = 1, step = 0f) { split(it, lines, rows) }) +
            rows(2, recent, 12).filter { a.w >= 120 })
        list.chunked(cols).forEachIndexed { r, line ->
            val cell = rows[r].w / cols
            val start = rows[r].x + (rows[r].w - cell * line.size) / 2
            line.forEachIndexed { i, item -> since(Box(start + i * cell, rows[r].y, cell, rows[r].h), item) }
        }
    }

    private fun since(cell: Box, item: JSONObject) {
        val at = item.optLong("at")
        val day = item.optString("day")
        val tone = item.optString("tone")
        val ago = face.now - at
        val time = { b: Box, max: Float, align: Align ->
            when {
                tone == "breast" && face.feed != null && at == face.base -> clock(b, at, face.ticking, max, align)
                day.isNotEmpty() || ago >= 20 * 3_600_000L -> line(b, day.ifEmpty { face.word(R.string.w_yesterday) }, max, Ink.STRONG, align)
                else -> {
                    // Dieselbe Breite, egal wie viele Stunden es werden
                    val high = min(b.h, size("10:00 h", b.w, min(max, b.h / LINE), true) * LINE)
                    put(Box(b.x, b.y + (b.h - high) / 2, b.w, high), Part.Since(at, align))
                }
            }
        }
        // „Windel klein“ nur abkürzen, wenn es sonst unleserlich klein würde
        val full = item.optString("label")
        val label = { b: Box, most: Float -> if (size(full, b.w, most * fs) >= 10.5f || most * fs < 10.5f) full else full.substringAfterLast(' ') }
        if (cell.w >= 100 && (cell.w >= 110 && cell.w >= cell.h * 1.25f || cell.h < 56)) {
            val d = min(min(cell.h - 4, cell.w * 0.34f), 60f)
            put(Box(cell.x + 2, cell.y + (cell.h - d) / 2, d, d), Part.Dot(tone))
            val text = listOf(item.optString("text"), item.optString("text").substringAfterLast(", "))
            if (cell.w >= 210) {
                // Breit wie eine Liste: links was und wann, rechts wie lange her
                val right = min(cell.w * 0.38f, 130f)
                time(Box(cell.right - right - 4, cell.y, right, cell.h), 30f, Align.END)
                return stack(Box(cell.x + d + 12, cell.y + 1, cell.w - d - right - 20, cell.h - 2).let { it.mid(it.w, min(it.h, 44f * fs)) }, listOf(
                    Block(0, 13f, 20f * fs, 26f * fs) { line(it, label(it, 15f), if (cell.w < 290) 15f else 17f, Ink.PLAIN) },
                    Block(1, 11f, 16f * fs, 20f * fs, 0f) { line(it, text, 15f, Ink.SOFT) },
                ))
            }
            // Zusammen lassen: überzählige Höhe trennt sonst Name, Dauer und Uhrzeit
            return stack(Box(cell.x + d + 11, cell.y + 1, cell.w - d - 15, cell.h - 2).let { it.mid(it.w, min(it.h, 38f + 38f * fs)) }, listOf(
                Block(1, 11f, 15f * fs, 19f * fs) { line(it, label(it, 13f), 13f, Ink.SOFT) },
                Block(0, 16f, 26f, 42f, 0f) { time(it, 34f, Align.START) },
                Block(2, 11f, 15f * fs, 19f * fs, 0f) { line(it, text, 13f, Ink.SOFT) },
            ))
        }
        val c = cell.inset(2f, 1f)
        stack(c, listOf(
            Block(2, 18f, min(c.w * 0.62f, 46f), min(c.w * 0.8f, 64f)) { b -> min(b.h, b.w).let { d -> put(b.mid(d, d), Part.Dot(tone)) } },
            Block(0, 16f, 24f, 38f, 2f) { time(it, 30f, Align.CENTER) },
            Block(1, 11f, 14f * fs, 18f * fs, 0f) { line(it, label(it, 11f), 14f, Ink.SOFT, Align.CENTER) },
            Block(3, 11f, 14f * fs, 17f * fs, 0f) { line(it, listOf(item.optString("text"), item.optString("text").substringAfterLast(", ")), 13f, Ink.SOFT, Align.CENTER) },
        ))
    }

    private fun log() {
        val rows = face.list("recent")
        val a = Box(0f, 0f, w, h).inset(min(14f, w * 0.08f), min(pad, 12f))
        val entries = rows.filter { !it.has("head") }
        if (entries.isEmpty()) return empty(a)
        if (w < 100) {
            // Ein Feld breit: Zeichen, Uhrzeit, Stichwort
            val each = if (a.h < 104) a.h else max(58f, a.h / floor(a.h / 66))
            val n = max(1, floor(a.h / each + 0.01f).toInt())
            return stack(a, entries.take(n).mapIndexed { i, r ->
                Block(i, if (i == 0) min(40f, a.h) else 50f, each - 6, each, 5f) { b ->
                    val d = min(b.h * 0.46f, b.w * 0.6f)
                    put(Box(b.x + (b.w - d) / 2, b.y, d, d), Part.Dot(r.optString("tone")))
                    line(Box(b.x, b.y + d + 1, b.w, (b.h - d) * 0.54f), r.optString("when").removePrefix("bis "), 17f, Ink.STRONG, Align.CENTER)
                    line(Box(b.x, b.y + d + 1 + (b.h - d) * 0.54f, b.w, (b.h - d) * 0.42f), r.optString("short"), 13f, Ink.SOFT, Align.CENTER)
                }
            })
        }
        if (h < 60) return entry(a, entries[0])
        val sum = face.text("sum").removePrefix("Heute ")
        val head = Block(1, 17f, 22f * fs, 26f * fs) { b ->
            val title = face.text("who").ifEmpty { face.word(R.string.w_today) }
            val left = min(measure(title, min(17f * fs, b.h / LINE), true) + 10, b.w * 0.5f)
            line(b.left(left), title, 17f, Ink.STRONG)
            line(b.rest(left), listOf(sum, sum.substringAfter(", "), sum.substringBefore(", "), sum.substringAfterLast(", ")), 14f, Ink.SOFT, Align.END)
        }
        if (!scroll) return stack(a, listOf(head).filter { h >= 108 } + rows(2, rows, 30, 26f))
        stack(a, listOf(head).filter { h >= 108 } + Block(0, 36f, 4000f, 4000f, 5f) { b -> put(b, Part.Log(rows.take(40), b.w < 190, b.w < 150)) })
    }

    private fun week() {
        val a = Box(0f, 0f, w, h).inset(min(14f, w * 0.08f), min(pad, 12f))
        val week = face.state?.optJSONObject("week")
        val days = week?.optJSONArray("days")?.objects() ?: emptyList()
        val mean = week?.optString("mean").orEmpty()
        if (days.none { it.optInt("night") + it.optInt("nap") > 0 }) return empty(a)
        val title = face.word(R.string.w_week)
        val average = listOf("${face.word(R.string.w_mean)} $mean", "Ø $mean", mean).filter { mean.isNotEmpty() }
        if (w < 100) {
            return stack(a, listOf(
                Block(1, 12f, 16f, 20f) { line(it, title.substringBefore(' '), 15f, Ink.SOFT, Align.CENTER) },
                Block(2, 16f, 26f, 4000f, 3f) { columns(it, days, false) },
                Block(0, 15f, 20f, 26f, 2f) { line(it, mean.ifEmpty { "–" }, 20f, Ink.STRONG, Align.CENTER) },
                Block(3, 12f, 15f, 19f, 0f) { line(it, face.word(R.string.w_mean), 13f, Ink.SOFT, Align.CENTER) },
            ))
        }
        val gutter = if (a.w >= 190) 20f else 0f
        val inner = { b: Box -> Box(b.x + gutter, b.y, b.w - gutter, b.h) }
        val counts = { b: Box, key: String, icon: String ->
            put(Box(b.x, b.y + (b.h - 15) / 2, 15f, 15f), Part.Icon(icon))
            val i = inner(b)
            days.forEachIndexed { d, x -> line(Box(i.x + d * i.w / 7, b.y, i.w / 7, b.h), "${x.optInt(key)}", 14f, Ink.STRONG, Align.CENTER) }
        }
        val fed = face.keys(4)[1].let { if (it in Face.FEEDS) it else "breast" }
        stack(a, listOf(
            Block(2, 15f, 20f * fs, 24f * fs) { b ->
                if (average.isEmpty()) return@Block line(b, listOf(title, title.substringBefore(' ')), 17f, Ink.STRONG)
                val (text, size) = pick(average, b.w * 0.56f, min(14f * fs, b.h / LINE))
                val right = measure(text, size, false) + 3
                line(b.left(b.w - right - 8), listOf(title, title.substringBefore(' ')), 17f, Ink.STRONG)
                line(b.rest(b.w - right), text, 14f, Ink.SOFT, Align.END)
            },
            Block(0, 26f, 96f, if (h > 380) 250f else 4000f, 5f, lift = 3) { b -> columns(if (gutter > 0 && h in 210f..380f) inner(b) else b, days, true) },
            Block(1, 11f, 15f, 19f, 2f) { b -> names(if (gutter > 0 && h in 210f..380f) inner(b) else b, days) },
        ) + listOf(
            Block(4, 15f, 19f * fs, 23f * fs, 5f) { counts(it, "feeds", fed) },
            Block(5, 15f, 19f * fs, 23f * fs, 3f) { if (days.any { d -> d.optInt("potty") > 0 }) counts(it, "potty", "potty") else counts(it, "diapers", "wet") },
        ).filter { gutter > 0 && h in 210f..380f } + listOf(
            Block(6, 13f, 16f * fs, 18f * fs, 6f) { b ->
                val space = if (gutter > 0 && h in 210f..380f) inner(b) else b
                val names = listOf("sleep" to face.word(R.string.w_night), "soft" to face.word(R.string.w_day))
                val size = names.minOf { size(it.second, space.w / 2 - 18, min(13f * fs, b.h / LINE)) }
                var x = space.x
                for ((fill, text) in names) {
                    put(Box(x, b.y + (b.h - 9) / 2, 9f, 9f), Part.Fill(fill))
                    val wide = measure(text, size, false) + 3
                    line(Box(x + 14, b.y, wide, b.h), text, size / fs, Ink.SOFT)
                    x += min(wide + 28, space.w / 2)
                }
            },
        ).filter { a.w >= 120 } + (if (h <= 380f) emptyList() else (listOf("feeds" to fed, "diapers" to "wet") + listOf("potty" to "potty").filter { days.any { d -> d.optInt("potty") > 0 } }).flatMapIndexed { i, (key, tone) ->
            listOf(
                Block(7 + 2 * i, 16f, 20f * fs, 24f * fs, 12f) { line(it, face.word(listOf(R.string.w_week_feeds, R.string.w_week_diapers, R.string.w_week_potty)[i]), 15f, Ink.STRONG) },
                Block(7 + 2 * i, 52f, 76f, 150f, 3f) { counted(it, days, key, tone) },
            )
        }))
    }

    /** Milchvorrat: Menge, wo sie liegt, und die Portionen, die zuerst weg müssen. */
    private fun milk() {
        val a = Box(0f, 0f, w, h).inset(min(14f, w * 0.08f), min(pad, 12f))
        val first = face.portions.firstOrNull() ?: return line(a, listOf(face.word(if (face.ready) R.string.w_milk_empty else R.string.widget_open), face.word(R.string.w_milk_empty_short)), 16f, Ink.SOFT, Align.CENTER)
        val due = first.optString("when")
        val over = first.optLong("until") <= face.now
        val soon = listOf(if (over) face.word(R.string.w_milk_over) else due, if (over) face.word(R.string.w_milk_over) else due.removePrefix("bis "))
        if (w < 100) {
            return stack(a, listOf(
                Block(2, 20f, min(a.w * 0.7f, 46f), min(a.w * 0.8f, 60f)) { b -> min(b.h, b.w).let { d -> put(b.mid(d, d), Part.Dot("pump")) } },
                Block(0, 15f, 22f * fs, 28f * fs, 3f) { line(it, face.stock, 22f, Ink.STRONG, Align.CENTER) },
                Block(1, 12f, 15f * fs, 18f * fs, 1f) { line(it, soon, 14f, if (over) Ink.HOT else Ink.SOFT, Align.CENTER) },
            ))
        }
        if (h < 60) {
            // Flach: Zeichen und Menge, mit mehr Breite auch bis wann
            val d = min(a.h, 40f)
            put(Box(a.x, a.y + (a.h - d) / 2, d, d), Part.Dot("pump"))
            val t = a.rest(d + 8)
            if (w < 190) return line(t, face.stock, 20f, Ink.STRONG)
            line(t.left(t.w * 0.5f), face.stock, 20f, Ink.STRONG)
            return line(t.rest(t.w * 0.5f + 6), soon, 15f, if (over) Ink.HOT else Ink.SOFT, Align.END)
        }
        val spread = face.shelves.map { "${it.optString("name")} ${face.ml(it.optInt("ml"))}" }
        val head = Block(0, 18f, 24f * fs, 30f * fs) { b ->
            val title = face.word(R.string.w_milk_name)
            val right = min(measure(face.stock, min(20f * fs, b.h / LINE), true) + 4, b.w * 0.6f)
            line(b.left(b.w - right - 8), listOf(title, title.take(5)), 16f, Ink.SOFT)
            line(b.rest(b.w - right), face.stock, 20f, Ink.STRONG, Align.END)
        }
        if (a.w >= 150) {
            val places = Block(2, 15f, 18f * fs, 21f * fs, 3f) { line(it, shorter(spread.joinToString(", ")), 14f, Ink.SOFT) }
            return stack(a, listOf(head) + listOf(places).filter { spread.size > 1 } + rows(1, face.portions, 20))
        }
        // Schmal zählt die Menge mehr als das Datum. Das steht einmal, für die erste Portion
        stack(a, listOf(head, Block(1, 15f, 18f * fs, 21f * fs, 2f) { line(it, soon, 14f, if (over) Ink.HOT else Ink.SOFT) }) + face.portions.take(20).fold(emptyList<Block>()) { list, r ->
            list + Block(2 + list.size, 22f, 27f, 32f, 4f, after = list.lastOrNull()) { b ->
                val d = min(b.h * 0.92f, 28f)
                put(Box(b.x, b.y + (b.h - d) / 2, d, d), Part.Dot("pump"))
                line(b.rest(d + 8), r.optString("short"), 15f, if (r.optLong("until") <= face.now) Ink.HOT else Ink.PLAIN)
            }
        })
    }

    /** Anzahl je Tag als Säule. */
    private fun counted(b: Box, days: List<JSONObject>, key: String, tone: String) {
        val each = b.w / days.size
        val wide = (each * 0.68f).coerceAtMost(54f)
        val top = 15f * min(fs, 1.2f)
        val most = days.maxOf { it.optInt(key) }.coerceAtLeast(1)
        days.forEachIndexed { i, d ->
            val high = d.optInt(key) * (b.h - top) / most
            put(Box(b.x + i * each + (each - wide) / 2, b.bottom - high, wide, high), Part.Fill(tone))
            line(Box(b.x + i * each, b.bottom - high - top, each, top), "${d.optInt(key)}", 12f, if (i == days.size - 1) Ink.STRONG else Ink.SOFT, Align.CENTER)
        }
    }

    private fun names(b: Box, days: List<JSONObject>) {
        val each = b.w / days.size
        // Alle gleich groß, und wenn es eng wird, nur der Anfangsbuchstabe
        val most = { short: Boolean -> days.minOf { size(it.optString("day").take(if (short) 1 else 2), each - 2, min(13f * fs, b.h / LINE), true) } }
        val short = most(false) < 9.5f
        val size = most(short)
        days.forEachIndexed { i, d -> line(Box(b.x + i * each, b.y, each, b.h), d.optString("day").take(if (short) 1 else 2), size / fs, if (i == days.size - 1) Ink.STRONG else Ink.SOFT, Align.CENTER) }
    }

    /** Schlaf je Tag als Säule: unten die Nacht, oben der Tag. */
    private fun columns(b: Box, days: List<JSONObject>, numbers: Boolean) {
        val each = b.w / days.size
        val wide = (each * 0.68f).coerceAtMost(54f)
        val withNumbers = numbers && each >= 27 && b.h >= 70
        val top = if (withNumbers) 15f * min(fs, 1.2f) else 0f
        val most = days.maxOf { it.optInt("night") + it.optInt("nap") }.coerceAtLeast(1)
        val scale = (b.h - top) / most
        days.forEachIndexed { i, d ->
            val x = b.x + i * each + (each - wide) / 2
            val night = d.optInt("night") * scale
            val nap = d.optInt("nap") * scale
            val gap = if (night > 3 && nap > 3) 2f else 0f
            put(Box(x, b.bottom - night, wide, night), Part.Fill("sleep"))
            put(Box(x, b.bottom - night - nap, wide, nap - gap), Part.Fill("soft"))
            val sum = d.optInt("night") + d.optInt("nap")
            if (withNumbers && sum > 0) line(Box(b.x + i * each, b.bottom - night - nap - top, each, top), "%.1f".format(java.util.Locale.GERMANY, sum / 60f), 12f, if (i == days.size - 1) Ink.STRONG else Ink.SOFT, Align.CENTER)
        }
    }

    companion object {
        /** Zeilenhöhe im Verhältnis zur Schriftgröße, mit etwas Luft für andere Systemschriften. */
        const val LINE = 1.24f

        /** Kleinster und größter Kreis einer Taste. */
        private const val DOT = 42f
        private const val BIG = 84f
        private val TIMED = listOf("breast", "bottle", "solid", "wet", "dirty")
    }
}

fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }
