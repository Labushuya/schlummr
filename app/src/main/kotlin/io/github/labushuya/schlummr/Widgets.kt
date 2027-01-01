package io.github.labushuya.schlummr

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/** Gemeinsamer Teil aller Widgets für den Startbildschirm. */
abstract class Board : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = Widgets.update(context)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = Widgets.update(context)
}

/** Überblick. Der Name stammt aus 0.4.0 und bleibt, sonst verschwinden bereits hingelegte Widgets. */
class TodayWidget : Board()

/** Nur der Schlaf: seit wann und wie lange vermutlich noch. */
class SleepWidget : Board()

/** Der Tageskreis aus der App. */
class RingWidget : Board()

/** Nur Tasten. */
class QuickWidget : Board()

/** Eine Fassung ab dieser Größe in dp. `level` sagt, wie viel hineinpasst. */
class Fit(val w: Int, val h: Int, val layout: Int, val level: Int, val cells: Int = 5)

/**
 * Zeichnet die Widgets. Inhalt und Prognose stehen fertig in live.widget (js/widget.js). Jedes Widget liegt in mehreren Fassungen bereit,
 * Android zeigt die größte, die in den Platz passt. Beim Ziehen am Rand kommt also Inhalt hinzu, statt dass alles breiter wird.
 */
object Widgets {
    enum class Kind(val key: String, val provider: Class<out Board>) {
        SLEEP("sleep", SleepWidget::class.java),
        TODAY("today", TodayWidget::class.java),
        RING("ring", RingWidget::class.java),
        QUICK("quick", QuickWidget::class.java),
    }

    /** So oft rücken Zeiger und Balken weiter, solange das Display an ist. */
    private const val STEP = 10 * 60_000L

    fun kind(key: String): Kind? = Kind.entries.find { it.key == key }

    fun fits(kind: Kind): List<Fit> = when (kind) {
        Kind.SLEEP -> listOf(
            Fit(110, 40, R.layout.w_sleep_row, 0),
            Fit(178, 52, R.layout.w_sleep_row, 1),
            Fit(300, 52, R.layout.w_sleep_row, 2),
            Fit(110, 96, R.layout.w_sleep_card, 0),
            Fit(110, 132, R.layout.w_sleep_card, 1),
            Fit(110, 176, R.layout.w_sleep_card, 2),
            Fit(212, 122, R.layout.w_sleep_wide, 0),
        )
        Kind.TODAY -> listOf(210 to 4, 276 to 5).flatMap { (w, cells) ->
            listOf(108, 136, 178, 214, 262, 330, 396).mapIndexed { level, h -> Fit(w, h, R.layout.w_today, level, cells) }
        }
        Kind.RING -> listOf(
            Fit(110, 110, R.layout.w_ring, 0),
            Fit(150, 150, R.layout.w_ring, 1),
            Fit(200, 200, R.layout.w_ring, 2),
            Fit(270, 270, R.layout.w_ring, 3),
            Fit(206, 262, R.layout.w_ring, 4, 4),
            Fit(276, 344, R.layout.w_ring, 5),
            Fit(240, 110, R.layout.w_ring_wide, 0),
            Fit(290, 150, R.layout.w_ring_wide, 1),
        )
        Kind.QUICK -> listOf(210 to 4, 276 to 5).flatMap { (w, cells) ->
            listOf(48, 76, 92, 134).mapIndexed { level, h -> Fit(w, h, R.layout.w_quick, level, cells) }
        }
    }

    /** Alle hingelegten Widgets neu zeichnen. */
    @Synchronized
    fun update(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val placed = Kind.entries.associateWith { manager.getAppWidgetIds(ComponentName(context, it.provider)) }.filterValues { it.isNotEmpty() }
        if (placed.isEmpty()) return schedule(context, 0)
        val face = Face(context)
        for ((kind, ids) in placed) for (id in ids) manager.updateAppWidget(id, views(face, kind, sizes(manager.getAppWidgetOptions(id))))
        schedule(context, face.next)
    }

    /** Vorschau mit den eigenen Daten im Dialog „Zum Startbildschirm hinzufügen“. */
    fun preview(context: Context, kind: Kind): RemoteViews = views(Face(context), kind, emptyList())

    /** Ab welcher Größe diese Fassung passt. Mit größerer Schrift braucht sie mehr Platz, die runden Tasten wachsen dabei nicht mit. */
    fun need(fit: Fit, fontScale: Float): SizeF {
        val more = fontScale.coerceIn(1f, 2f) - 1
        return SizeF(fit.w * (1 + 0.7f * more), fit.h * (1 + 0.6f * more))
    }

    /** @param sizes Größen, die der Startbildschirm meldet: erst hochkant, dann quer. Leer, wenn er keine nennt */
    fun views(face: Face, kind: Kind, sizes: List<SizeF>): RemoteViews {
        val font = face.context.resources.configuration.fontScale
        val fits = fits(kind)
        if (Build.VERSION.SDK_INT >= 31) {
            return RemoteViews(fits.associate { f -> need(f, font) to draw(face, f, sizes.filter { best(fits, it, font) === f }.maxOfOrNull { it.width } ?: need(f, font).width) })
        }
        val upright = sizes.firstOrNull() ?: need(fits[fits.size / 2], font)
        val across = sizes.lastOrNull() ?: upright
        return RemoteViews(draw(face, best(fits, across, font), across.width), draw(face, best(fits, upright, font), upright.width))
    }

    /** Dieselbe Wahl, die Android ab Version 12 selbst trifft. */
    fun best(fits: List<Fit>, at: SizeF, fontScale: Float): Fit {
        val inside = fits.map { it to need(it, fontScale) }.filter { (_, n) -> n.width <= at.width + 1 && n.height <= at.height + 1 }
        return inside.minByOrNull { (_, n) -> (at.width - n.width) * (at.width - n.width) + (at.height - n.height) * (at.height - n.height) }?.first ?: fits.minBy { it.w * it.h }
    }

    private fun sizes(options: Bundle): List<SizeF> {
        if (Build.VERSION.SDK_INT >= 31) {
            @Suppress("DEPRECATION")
            options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)?.takeIf { it.isNotEmpty() }?.let { return it }
        }
        fun dp(key: String) = options.getInt(key, 0).toFloat()
        val upright = SizeF(dp(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), dp(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT))
        val across = SizeF(dp(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH), dp(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT))
        return listOf(upright, across).filter { it.width > 0 && it.height > 0 }
    }

    /** Wecker fürs nächste Zeichnen. Ohne RTC_WAKEUP kostet das keinen Strom: Ist das Display aus, wartet er. */
    private fun schedule(context: Context, at: Long) {
        val am = context.getSystemService(AlarmManager::class.java)
        val pi = tap(context, "TICK")
        if (at <= 0) return am.cancel(pi)
        val soon = at - System.currentTimeMillis() < 2 * 60_000L
        if (soon && (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms())) am.setExact(AlarmManager.RTC, at, pi) else am.set(AlarmManager.RTC, at, pi)
    }

    fun tap(context: Context, command: String): PendingIntent = PendingIntent.getBroadcast(
        context, command.hashCode(), Intent(context, ActionReceiver::class.java).setAction(ActionReceiver.WIDGET + command),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    // ---- Zeichnen

    /** @param width tatsächliche Breite in dp, soweit bekannt */
    fun draw(face: Face, fit: Fit, width: Float): RemoteViews {
        val v = RemoteViews(face.context.packageName, fit.layout)
        v.setInt(R.id.w_root, "setBackgroundResource", if (face.plum) R.drawable.w_card_pflaume else R.drawable.w_card)
        v.setOnClickPendingIntent(R.id.w_root, Live.open(face.context, null))
        v.setContentDescription(R.id.w_root, listOf(face.title, face.line).filter { it.isNotEmpty() }.joinToString(", "))
        when (fit.layout) {
            R.layout.w_sleep_row -> {
                v.setTextViewText(R.id.w_big, face.title)
                line(v, face, if (fit.level == 2) face.line else face.short)
                clock(v, face, fit.level == 2)
                if (fit.level == 0) v.setViewVisibility(R.id.w_c1, View.GONE) else button(v, face, 1, face.sleepKey)
            }
            R.layout.w_sleep_card -> {
                // Groß, was ist, darunter der Rest: „Schläft“ und „seit 18:42“, „Trinkt“ und „links“
                val cut = face.title.indexOf(if (SINCE in face.title) SINCE else " ").takeIf { it > 0 } ?: face.title.length
                v.setTextViewText(R.id.w_word, face.title.take(cut).trimEnd(',', ':'))
                show(v, R.id.w_since, face.title.drop(cut).trim())
                clock(v, face, fit.level > 0)
                progress(v, face, fit.level == 2)
                forecast(v, face, fit.level == 2)
                line(v, face, if (fit.level == 2) "" else face.short)
                button(v, face, 1, face.sleepKey)
            }
            R.layout.w_sleep_wide -> {
                v.setTextViewText(R.id.w_title, face.title)
                clock(v, face, true)
                // Hält den Platz, sonst rutscht die Taste nach links
                if (face.base <= 0) v.setViewVisibility(R.id.w_clock, View.INVISIBLE)
                progress(v, face, true)
                forecast(v, face, true)
                button(v, face, 1, face.sleepKey)
            }
            R.layout.w_today -> today(v, face, fit, width)
            R.layout.w_ring, R.layout.w_ring_wide -> ring(v, face, fit)
            R.layout.w_quick -> {
                show(v, R.id.w_big, if (fit.level == 3) face.title else "")
                line(v, face, if (fit.level == 3) face.line else "")
                actions(v, face, fit.cells, fit.level > 0, fit.level > 1)
            }
        }
        return v
    }

    private fun today(v: RemoteViews, face: Face, fit: Fit, width: Float) {
        val full = fit.level > 0
        v.setViewVisibility(R.id.w_head, if (full) View.VISIBLE else View.GONE)
        show(v, R.id.w_big, if (full) "" else face.title)
        line(v, face, if (full) "" else face.line)
        v.setTextViewText(R.id.w_title, face.title)
        clock(v, face, true)
        forecast(v, face, true, fit.cells < 5)
        val bar = fit.level > 1 && face.ready
        v.setViewVisibility(R.id.w_bar, if (bar) View.VISIBLE else View.GONE)
        if (bar) {
            v.setImageViewBitmap(R.id.w_bar_day, face.day.bar(face, width - 28))
            v.setImageViewBitmap(R.id.w_bar_night, face.dusk.bar(face, width - 28))
        }
        // Letzte Mahlzeit und Windeln
        val facts = if (fit.level > 2) face.list("facts") else emptyList()
        v.setViewVisibility(R.id.w_facts, if (facts.isEmpty()) View.GONE else View.VISIBLE)
        FACTS.forEachIndexed { i, (cell, icon, text) ->
            val f = facts.getOrNull(i)
            v.setViewVisibility(cell, if (f == null) View.INVISIBLE else View.VISIBLE)
            if (f == null) return@forEachIndexed
            v.setImageViewResource(icon, tag(f.optString("tone")))
            v.setTextViewText(text, f.optString("text").let { if (fit.cells < 5) it.substringAfterLast(", ") else it })
        }
        show(v, R.id.w_note, if (fit.level > 3) face.others.ifEmpty { face.text("sum") } else "")
        actions(v, face, fit.cells, fit.level > 2, fit.level > 2 && facts.isEmpty())
        val rows = if (fit.level < 4) emptyList() else face.list("recent").take(2 * fit.level - 7)
        v.setViewVisibility(R.id.w_list, if (rows.isEmpty()) View.GONE else View.VISIBLE)
        ROWS.forEachIndexed { i, row ->
            val r = rows.getOrNull(i)
            v.setViewVisibility(row[0], if (r == null) View.GONE else View.VISIBLE)
            if (r == null) return@forEachIndexed
            val tone = r.optString("tone").let { if (it == "both") "dirty" else it }
            v.setInt(row[1], "setBackgroundResource", dot(tone, face.plum))
            v.setImageViewResource(row[1], glyph(tone))
            v.setTextViewText(row[2], r.optString("text"))
            v.setTextViewText(row[3], r.optString("when"))
        }
    }

    private fun ring(v: RemoteViews, face: Face, fit: Fit) {
        val wide = fit.layout == R.layout.w_ring_wide
        // Größe der Schrift in der Mitte: Uhr, darüber, darunter
        val (big, small) = when {
            wide -> if (fit.level == 0) 14f to 0f else 21f to 11f
            fit.level == 0 -> 15f to 0f
            fit.level == 1 -> 21f to 11f
            fit.level == 2 || fit.level == 4 -> 30f to 13f
            else -> 38f to 15f
        }
        // Beide Bilder liegen übereinander, sichtbar ist eines davon, siehe values-night. So passt das Widget auch sofort, wenn das Handy umschaltet.
        v.setImageViewBitmap(R.id.w_art_day, face.day.ring(face, big >= 30f))
        v.setImageViewBitmap(R.id.w_art_night, face.dusk.ring(face, big >= 30f))
        clock(v, face, true)
        for (id in listOf(R.id.w_top, R.id.w_sub)) v.setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, if (small > 0) small else 10f)
        v.setTextViewTextSize(R.id.w_clock, TypedValue.COMPLEX_UNIT_DIP, big)
        show(v, R.id.w_top, if (small > 0 || face.since <= 0) face.top else "")
        show(v, R.id.w_sub, if (small > 0 && !wide && face.value.isNotEmpty()) face.short else "")
        tint(v, R.id.w_sub, face)
        if (!wide) return actions(v, face, if (fit.level > 3) fit.cells else 0, true, false)
        v.setTextViewText(R.id.w_big, face.title)
        forecast(v, face, true)
        if (face.value.isEmpty()) v.setViewVisibility(R.id.w_value, View.INVISIBLE)
        button(v, face, 1, face.sleepKey)
    }

    private fun line(v: RemoteViews, face: Face, text: String) {
        show(v, R.id.w_line, text)
        tint(v, R.id.w_line, face)
    }

    private fun forecast(v: RemoteViews, face: Face, on: Boolean, narrow: Boolean = false) {
        show(v, R.id.w_label, if (on) (if (narrow) face.tag else face.label) else "")
        show(v, R.id.w_value, if (on) face.value else "")
        tint(v, R.id.w_label, face)
    }

    private fun clock(v: RemoteViews, face: Face, on: Boolean) {
        val base = face.base
        val visible = on && base > 0
        v.setViewVisibility(R.id.w_clock, if (visible) View.VISIBLE else View.GONE)
        v.setChronometer(R.id.w_clock, SystemClock.elapsedRealtime() - (face.now - (if (base > 0) base else face.now)), null, visible && face.ticking)
    }

    private fun progress(v: RemoteViews, face: Face, on: Boolean) {
        val until = face.step?.optLong("until") ?: 0L
        val visible = on && until > face.since && face.since > 0 && face.feed == null
        v.setViewVisibility(R.id.w_progress, if (visible) View.VISIBLE else View.GONE)
        if (face.plum && Build.VERSION.SDK_INT >= 31) v.setColorStateList(R.id.w_progress, "setProgressTintList", R.color.tone_sleep_pflaume)
        if (visible) v.setProgressBar(R.id.w_progress, 1000, ((face.now - face.since) * 1000 / (until - face.since)).toInt().coerceIn(20, 1000), false)
    }

    /** Die Tastenreihe oder, nach einem Tipp auf Stillen, Flasche oder Brei, die Auswahl dafür. */
    private fun actions(v: RemoteViews, face: Face, cells: Int, labels: Boolean, times: Boolean) {
        val panel = face.panel
        v.setViewVisibility(R.id.w_actions, if (cells > 0 && panel == null) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.w_panel, if (cells > 0 && panel != null) View.VISIBLE else View.GONE)
        if (cells == 0) return
        if (panel != null) return choose(v, face, panel, cells)
        val keys = face.keys(cells)
        CELLS.forEachIndexed { i, c ->
            v.setViewVisibility(c[0], if (i < keys.size) View.VISIBLE else View.GONE)
            if (i < keys.size) button(v, face, i + 1, keys[i], labels, times)
        }
    }

    private fun button(v: RemoteViews, face: Face, cell: Int, name: String, label: Boolean = false, time: Boolean = false) {
        val (box, image, text, sub) = CELLS[cell - 1]
        // Nach dem Tipp heißt die Taste anders: Aus „Schlaf“ wird „Wach“, aus „Stillen“ werden zwei
        val undo = face.undo == (when (name) { "wake" -> "sleep"; "swap" -> "breast"; else -> name })
        val key = if (undo) "undo" else name
        v.setInt(image, "setBackgroundResource", dot(key, face.plum))
        v.setImageViewResource(image, glyph(key))
        show(v, text, if (label) face.context.getString(word(key)) else "")
        show(v, sub, if (time && !undo) face.time(name).ifEmpty { " " } else if (time) " " else "")
        v.setContentDescription(box, face.context.getString(say(key)))
        v.setOnClickPendingIntent(box, if (face.ready) tap(face.context, key.uppercase(Locale.ROOT)) else Live.open(face.context, null))
    }

    private fun choose(v: RemoteViews, face: Face, panel: JSONObject, cells: Int) {
        val c = face.context
        val mode = panel.optString("mode")
        val pills = when (mode) {
            "breast" -> listOf("LEFT" to c.getString(R.string.side_left), "RIGHT" to c.getString(R.string.side_right))
            "solid" -> listOf("TASTE" to c.getString(R.string.w_taste), "SOME" to c.getString(R.string.w_some), "LOTS" to c.getString(R.string.w_lots))
            else -> emptyList()
        }
        val usual = if (mode == "solid") "SOME" else if (face.text("side") == "R") "RIGHT" else if (face.text("side") == "L") "LEFT" else ""
        listOf(R.id.w_p1, R.id.w_p2, R.id.w_p3).forEachIndexed { i, id ->
            val p = pills.getOrNull(i)
            v.setViewVisibility(id, if (p == null) View.GONE else View.VISIBLE)
            if (p == null) return@forEachIndexed
            v.setTextViewText(id, p.second)
            v.setInt(id, "setBackgroundResource", if (p.first != usual) R.drawable.w_pill else if (mode == "solid") R.drawable.w_pill_solid else R.drawable.w_pill_breast)
            v.setOnClickPendingIntent(id, tap(c, p.first))
        }
        val bottle = mode == "bottle"
        for (id in listOf(R.id.w_less, R.id.w_ml, R.id.w_more, R.id.w_save)) v.setViewVisibility(id, if (bottle) View.VISIBLE else View.GONE)
        // Schmal reicht der Platz nicht für fünf Felder. Die Auswahl schließt sich dann von selbst.
        v.setViewVisibility(R.id.w_close, if (mode != "breast" && cells < 5) View.GONE else View.VISIBLE)
        v.setTextViewText(R.id.w_ml, c.getString(R.string.w_ml, panel.optInt("ml")))
        v.setOnClickPendingIntent(R.id.w_close, tap(c, "CLOSE"))
        v.setOnClickPendingIntent(R.id.w_less, tap(c, "LESS"))
        v.setOnClickPendingIntent(R.id.w_more, tap(c, "MORE"))
        v.setOnClickPendingIntent(R.id.w_save, tap(c, "SAVE"))
    }

    private fun show(v: RemoteViews, id: Int, text: String) {
        v.setViewVisibility(id, if (text.isEmpty()) View.GONE else View.VISIBLE)
        v.setTextViewText(id, text)
    }

    /** Hervorgehoben, wenn jetzt etwas zu tun ist. Ab Android 12 folgt die Farbe dem Nachtmodus von selbst. */
    private fun tint(v: RemoteViews, id: Int, face: Face) {
        val color = if (face.hot) R.color.window else R.color.muted
        if (Build.VERSION.SDK_INT >= 31) v.setColor(id, "setTextColor", color) else v.setTextColor(id, face.context.getColor(color))
    }

    private const val SINCE = " seit "
    private val CELLS = listOf(
        listOf(R.id.w_c1, R.id.w_i1, R.id.w_l1, R.id.w_s1), listOf(R.id.w_c2, R.id.w_i2, R.id.w_l2, R.id.w_s2), listOf(R.id.w_c3, R.id.w_i3, R.id.w_l3, R.id.w_s3),
        listOf(R.id.w_c4, R.id.w_i4, R.id.w_l4, R.id.w_s4), listOf(R.id.w_c5, R.id.w_i5, R.id.w_l5, R.id.w_s5),
    )
    private val FACTS = listOf(Triple(R.id.w_f1, R.id.w_fi1, R.id.w_ft1), Triple(R.id.w_f2, R.id.w_fi2, R.id.w_ft2), Triple(R.id.w_f3, R.id.w_fi3, R.id.w_ft3))
    private val ROWS = listOf(
        listOf(R.id.w_r1, R.id.w_ri1, R.id.w_rt1, R.id.w_rw1), listOf(R.id.w_r2, R.id.w_ri2, R.id.w_rt2, R.id.w_rw2), listOf(R.id.w_r3, R.id.w_ri3, R.id.w_rt3, R.id.w_rw3),
        listOf(R.id.w_r4, R.id.w_ri4, R.id.w_rt4, R.id.w_rw4), listOf(R.id.w_r5, R.id.w_ri5, R.id.w_rt5, R.id.w_rw5),
    )

    private fun glyph(key: String) = when (key) {
        "sleep" -> R.drawable.w_sleep
        "wake" -> R.drawable.w_wake
        "breast" -> R.drawable.w_breast
        "bottle" -> R.drawable.w_bottle
        "solid" -> R.drawable.w_solid
        "wet" -> R.drawable.w_wet
        "dirty" -> R.drawable.w_dirty
        "swap" -> R.drawable.w_swap
        "done" -> R.drawable.w_check
        else -> R.drawable.w_undo
    }

    private fun dot(key: String, plum: Boolean) = when (key) {
        "sleep", "wake" -> if (plum) R.drawable.w_dot_sleep_pflaume else R.drawable.w_dot_sleep
        "breast", "done" -> R.drawable.w_dot_breast
        "bottle" -> R.drawable.w_dot_bottle
        "solid" -> R.drawable.w_dot_solid
        "wet" -> R.drawable.w_dot_wet
        "dirty" -> R.drawable.w_dot_dirty
        else -> R.drawable.w_dot_plain
    }

    private fun tag(key: String) = when (key) {
        "breast" -> R.drawable.w_tag_breast
        "bottle" -> R.drawable.w_tag_bottle
        "solid" -> R.drawable.w_tag_solid
        "wet" -> R.drawable.w_tag_wet
        else -> R.drawable.w_tag_dirty
    }

    private fun word(key: String) = when (key) {
        "sleep" -> R.string.w_sleep
        "wake" -> R.string.w_wake
        "breast" -> R.string.w_breast
        "bottle" -> R.string.w_bottle
        "solid" -> R.string.w_solid
        "wet" -> R.string.w_wet
        "dirty" -> R.string.w_dirty
        "swap" -> R.string.w_swap
        "done" -> R.string.w_done
        else -> R.string.w_undo
    }

    private fun say(key: String) = when (key) {
        "sleep" -> R.string.w_say_sleep
        "wake" -> R.string.w_say_wake
        "breast" -> R.string.w_say_breast
        "bottle" -> R.string.w_say_bottle
        "solid" -> R.string.w_say_solid
        "wet" -> R.string.w_say_wet
        "dirty" -> R.string.w_say_dirty
        "swap" -> R.string.w_say_swap
        "done" -> R.string.w_say_done
        else -> R.string.w_say_undo
    }

    /** Was alle Widgets in diesem Moment zeigen. */
    class Face(
        val context: Context,
        val now: Long = System.currentTimeMillis(),
        state: JSONObject? = Live.current(context).optJSONObject("widget"),
        val panel: JSONObject? = WidgetTaps.panel(context, now),
        val undo: String? = WidgetTaps.undoable(context, now),
    ) {
        /** Stand von vor 0.7.0: Gleich nach dem Update rechnet js/background.js neu. */
        val state: JSONObject? = state?.takeIf { it.has("steps") }
        val ready = this.state != null
        val plum = text("palette") == "pflaume"
        val feed: JSONObject? = this.state?.optJSONObject("feed")
        private val steps = list("steps")
        val step: JSONObject? = steps.lastOrNull { it.optLong("at") <= now }
        val since = this.state?.optLong("since") ?: 0L
        val ticking = feed == null || !feed.isNull("side")

        /** Beginn der laufenden Uhr. Beim Stillen ohne Pausen gerechnet, in der Pause steht sie. */
        val base = if (feed == null) since else if (ticking) feed.optLong("base") else now - feed.optLong("held")
        val hot = feed == null && step?.optBoolean("hot") == true
        val title = feed?.optString("title") ?: step?.optString("title") ?: context.getString(R.string.app_name)
        val top = feed?.optString("title") ?: step?.optString("top").orEmpty()

        /** Läuft ein Stilltimer, steht der Schlaf an der Stelle der Prognose. */
        private val beside = if (feed == null) null else step?.optString("title").orEmpty().takeIf { SINCE in it }.orEmpty()
        val label = beside?.substringBeforeLast(' ', "") ?: step?.optString("label").orEmpty()
        val tag = if (beside != null) label else step?.optString("tag").orEmpty()
        val value = beside?.substringAfterLast(' ') ?: step?.optString("value").orEmpty()
        val line = if (!ready) context.getString(R.string.widget_open) else "$label $value".trim()
        val short = if (value.isEmpty()) line else "$tag $value"
        val others = text("others")
        val sleepKey = if (this.state?.optBoolean("asleep") == true) "wake" else "sleep"

        /** Nächster Moment, ab dem etwas anderes dasteht. */
        val next: Long by lazy { (steps.map { it.optLong("at") } + WidgetTaps.expiry(context) + (now + STEP)).filter { it > now }.min() }

        val day by lazy { WidgetArt(context, false, plum) }
        val dusk by lazy { WidgetArt(context, true, plum) }

        fun text(key: String): String = state?.optString(key).orEmpty()
        fun list(key: String): List<JSONObject> = state?.optJSONArray(key)?.objects() ?: emptyList()
        fun time(key: String): String = state?.optJSONObject("times")?.optString(key).orEmpty()

        /** Tasten in fester Reihenfolge. Gefüttert wird meist auf ein oder zwei Arten, mehr Platz braucht es dafür nicht. */
        fun keys(cells: Int): List<String> {
            val diapers = listOf("wet", "dirty")
            if (feed != null) return (listOf(sleepKey) + "swap" + "done" + diapers).takeLast(cells)
            val feeds = state?.optJSONArray("feeds")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: listOf("breast", "bottle")
            val mine = feeds.take(cells - 3)
            return listOf(sleepKey) + listOf("breast", "bottle", "solid").filter { it in mine } + diapers
        }
    }
}

fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }
