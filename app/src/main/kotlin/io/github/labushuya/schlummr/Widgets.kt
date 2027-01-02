package io.github.labushuya.schlummr

import android.annotation.TargetApi
import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.util.SizeF
import android.util.TypedValue.COMPLEX_UNIT_DIP
import android.view.View
import android.widget.RemoteViews
import java.util.Locale
import org.json.JSONObject

/** Gemeinsamer Teil aller Widgets für den Startbildschirm. */
abstract class Board : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = Widgets.update(context)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = Widgets.update(context)
}

/** Überblick. Der Name stammt aus 0.4.0. Auch alle anderen bleiben, sonst verschwinden bereits hingelegte Widgets. */
class TodayWidget : Board()
class SleepWidget : Board()
class RingWidget : Board()
class QuickWidget : Board()
class AgoWidget : Board()
class LogWidget : Board()
class WeekWidget : Board()

/** Je Taste ein eigenes Widget, ab einem Feld. */
class MilkWidget : Board()
class SleepButton : Board()
class BreastButton : Board()
class BottleButton : Board()
class SolidButton : Board()
class WetButton : Board()
class DirtyButton : Board()

/**
 * Bringt die Widgets auf den Startbildschirm. Inhalt und Prognose stehen fertig in live.widget (js/widget.js), die Anordnung
 * berechnet WidgetPlan für die Größe, die der Startbildschirm meldet. Hier werden daraus Ansichten.
 */
object Widgets {
    enum class Kind(val key: String, val provider: Class<out Board>, val button: String = "") {
        SLEEP("sleep", SleepWidget::class.java),
        TODAY("today", TodayWidget::class.java),
        RING("ring", RingWidget::class.java),
        QUICK("quick", QuickWidget::class.java),
        AGO("ago", AgoWidget::class.java),
        LOG("log", LogWidget::class.java),
        WEEK("week", WeekWidget::class.java),
        MILK("milk", MilkWidget::class.java),
        ONE_SLEEP("one-sleep", SleepButton::class.java, "sleep"),
        ONE_BREAST("one-breast", BreastButton::class.java, "breast"),
        ONE_BOTTLE("one-bottle", BottleButton::class.java, "bottle"),
        ONE_SOLID("one-solid", SolidButton::class.java, "solid"),
        ONE_WET("one-wet", WetButton::class.java, "wet"),
        ONE_DIRTY("one-dirty", DirtyButton::class.java, "dirty"),
    }

    /** So oft rücken Zeiger und Balken weiter, solange das Display an ist. */
    private const val STEP = 10 * 60_000L

    /**
     * Meldet ein Startbildschirm keine Größe oder eine falsche, nimmt Android hiervon die größte, die passt.
     * Bei bekannter Größe reichen die ersten sechs, denn alle Fassungen zusammen dürfen nicht zu groß für die Übergabe an Android werden.
     */
    private val SPARE = listOf(
        56 to 56, 120 to 56, 250 to 56, 120 to 160, 190 to 170, 260 to 170,
        56 to 150, 120 to 250, 190 to 260, 260 to 260, 330 to 170, 330 to 260, 330 to 360, 190 to 360,
    )

    fun kind(key: String): Kind? = Kind.entries.find { it.key == key }

    fun face(context: Context, now: Long = System.currentTimeMillis()) =
        Face(now, Live.current(context).optJSONObject("widget"), WidgetTaps.panel(context, now), WidgetTaps.undoable(context, now), context::getString)

    /** Alle hingelegten Widgets neu zeichnen. */
    @Synchronized
    fun update(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val placed = Kind.entries.associateWith { manager.getAppWidgetIds(ComponentName(context, it.provider)) }.filterValues { it.isNotEmpty() }
        if (placed.isEmpty()) return schedule(context, 0)
        val brush = Brush(context, face(context))
        for ((kind, ids) in placed) for (id in ids) manager.updateAppWidget(id, brush.views(kind, sizes(manager.getAppWidgetOptions(id))))
        // Für den Gerätetest: Was auf dem Startbildschirm liegt, lässt sich dort nicht auslesen
        if (BuildConfig.DEBUG) Log.i("schlummr-widgets", "GEZEICHNET ${placed.values.sumOf { it.size }} ${BuildConfig.VERSION_NAME} Auge ${if (brush.face.asleep) "zu" else "offen"} Essen ${brush.face.food} ${brush.face.meal} Milch ${brush.face.stock}")
        // Nächster Moment, ab dem etwas anderes dasteht
        schedule(context, (brush.face.turns + WidgetTaps.expiry(context) + (brush.face.now + STEP)).filter { it > brush.face.now }.min())
    }

    /** Vorschau mit den eigenen Daten im Dialog „Zum Startbildschirm hinzufügen“. */
    fun preview(context: Context, kind: Kind): RemoteViews = Brush(context, face(context)).views(kind, emptyList())

    /** @return Größen in dp, die der Startbildschirm meldet: erst hochkant, dann quer. Leer, wenn er keine nennt */
    private fun sizes(options: Bundle): List<SizeF> {
        if (Build.VERSION.SDK_INT >= 31) {
            @Suppress("DEPRECATION")
            options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)?.filter { it.width > 0 && it.height > 0 }?.takeIf { it.isNotEmpty() }?.let { return it }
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

    private fun tap(context: Context, command: String): PendingIntent = PendingIntent.getBroadcast(
        context, command.hashCode(), Intent(context, ActionReceiver::class.java).setAction(ActionReceiver.WIDGET + command),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** Macht aus den Plätzen von WidgetPlan Ansichten. Bilder teilen sich alle Größen und Widgets eines Durchgangs. */
    class Brush(private val context: Context, val face: Face) {
        private val day by lazy { WidgetArt(context, false, face.plum) }
        private val dusk by lazy { WidgetArt(context, true, face.plum) }
        private val density = context.resources.displayMetrics.density
        private val plain = Paint().apply { typeface = Typeface.create("sans-serif", Typeface.NORMAL) }
        private val medium = Paint().apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) }
        private val open = Live.open(context, null)

        /** Breite in dp. Gemessen wird groß, damit Rundungen nicht stören. */
        private fun measure(text: String, size: Float, bold: Boolean): Float {
            val p = if (bold) medium else plain
            p.textSize = 100f
            return p.measureText(text) * size / 100f
        }

        fun plan(kind: Kind, w: Float, h: Float): List<Spot> =
            WidgetPlan(face, w, h, context.resources.configuration.fontScale, Build.VERSION.SDK_INT >= 31, ::measure).of(kind)

        fun views(kind: Kind, sizes: List<SizeF>): RemoteViews {
            if (Build.VERSION.SDK_INT >= 31) {
                val known = sizes.distinct().take(4)
                val spare = SPARE.take(if (known.isEmpty()) SPARE.size else 6).map { (w, h) -> SizeF(w.toFloat(), h.toFloat()) }
                return RemoteViews((known + spare).distinct().associateWith { draw(kind, it.width, it.height) })
            }
            val upright = sizes.firstOrNull() ?: SizeF(190f, 170f)
            val across = sizes.lastOrNull() ?: upright
            return RemoteViews(draw(kind, across.width, across.height), draw(kind, upright.width, upright.height))
        }

        /** Ein Widget in genau dieser Größe in dp. */
        fun draw(kind: Kind, w: Float, h: Float): RemoteViews {
            val v = RemoteViews(context.packageName, R.layout.w_stage)
            v.setInt(R.id.w_root, "setBackgroundResource", if (face.plum) R.drawable.w_card_pflaume else R.drawable.w_card)
            // Ein Tipp auf den Vorrat öffnet gleich die Liste
            v.setOnClickPendingIntent(R.id.w_root, if (kind == Kind.MILK) Live.open(context, "milk", face.text("child")) else open)
            v.setContentDescription(R.id.w_root, listOf(if (kind == Kind.MILK) context.getString(R.string.w_milk_name) else face.title, if (kind == Kind.MILK) face.stock else face.lines.first()).filter { it.isNotEmpty() }.joinToString(", "))
            if (Build.VERSION.SDK_INT >= 31) {
                // Etwas größer als geplant: Dann steht alles mittig
                v.setViewLayoutWidth(R.id.w_stage, w, COMPLEX_UNIT_DIP)
                v.setViewLayoutHeight(R.id.w_stage, h, COMPLEX_UNIT_DIP)
            }
            v.removeAllViews(R.id.w_stage)
            plan(kind, w, h).forEachIndexed { i, spot ->
                val child = element(spot, w, h)
                // Mit fester Nummer verwendet Android die Ansicht weiter. Der Tagesverlauf bleibt so an seiner Stelle stehen.
                if (Build.VERSION.SDK_INT >= 31) v.addStableView(R.id.w_stage, child, i) else v.addView(R.id.w_stage, child)
            }
            return v
        }

        private fun element(s: Spot, w: Float, h: Float): RemoteViews {
            val v = when (val p = s.part) {
                is Part.Text -> RemoteViews(context.packageName, textLayout(p)).apply {
                    setTextViewText(R.id.e, p.text)
                    // Ab Android 12 folgt die Farbe dem Nachtmodus von selbst
                    if (p.ink == Ink.SOFT || p.ink == Ink.HOT) {
                        val color = if (p.ink == Ink.HOT) R.color.window else R.color.muted
                        if (Build.VERSION.SDK_INT >= 31) setColor(R.id.e, "setTextColor", color) else setTextColor(R.id.e, context.getColor(color))
                    }
                }
                is Part.Clock -> RemoteViews(context.packageName, when (p.align) { Align.START -> R.layout.w_e_clock_start; Align.CENTER -> R.layout.w_e_clock_center; else -> R.layout.w_e_clock_end }).apply {
                    setChronometer(R.id.e, SystemClock.elapsedRealtime() - (face.now - p.base), null, p.ticking)
                }
                is Part.Since -> RemoteViews(context.packageName, if (p.align == Align.START) R.layout.w_e_since_start else if (p.align == Align.CENTER) R.layout.w_e_since_center else R.layout.w_e_since_end).apply {
                    setString(R.id.e, "setTimeZone", zone(p.at))
                }
                is Part.Button -> RemoteViews(context.packageName, R.layout.w_e_button).apply {
                    image(this, R.id.e_dot, dot(p.key), glyph(p.icon), p.dot.w * 0.22f)
                    place(this, R.id.e_dot, R.id.e, Box(p.dot.x - s.box.x, p.dot.y - s.box.y, p.dot.w, p.dot.h), s.box.w, s.box.h)
                    setContentDescription(R.id.e, if (p.command != "UNDO" && p.key == "solid") context.getString(R.string.w_say_food, face.food)
                        else if (p.command != "UNDO" && face.places.isNotEmpty() && p.key in Face.OUTS) context.getString(R.string.w_say_food, context.getString(if (p.key == "wet") R.string.w_wet else R.string.w_dirty)) else context.getString(say(if (p.command == "UNDO") "undo" else p.key)))
                    setOnClickPendingIntent(R.id.e, if (face.ready) tap(context, p.command) else open)
                }
                is Part.Pill -> RemoteViews(context.packageName, R.layout.w_e_pill).apply {
                    setTextViewText(R.id.e, p.text)
                    setInt(R.id.e, "setBackgroundResource", when (p.usual) { "breast" -> R.drawable.w_pill_breast; "solid" -> R.drawable.w_pill_solid; "wet" -> R.drawable.w_pill_wet; "dirty" -> R.drawable.w_pill_dirty; else -> R.drawable.w_pill })
                    setOnClickPendingIntent(R.id.e, tap(context, p.command))
                }
                is Part.Dot -> RemoteViews(context.packageName, R.layout.w_e_image).apply { image(this, R.id.e, dot(p.key), glyph(p.key), s.box.w * 0.2f) }
                is Part.Icon -> RemoteViews(context.packageName, R.layout.w_e_image).apply { image(this, R.id.e, 0, tag(p.key), 0f) }
                is Part.Fill -> RemoteViews(context.packageName, R.layout.w_e_image).apply { image(this, R.id.e, fill(p.key), android.R.color.transparent, 0f) }
                is Part.Ring -> art { it.ring(face, p.hours) }
                is Part.Bar -> art { it.bar(face, s.box.w, s.box.h) }
                is Part.Log -> RemoteViews(context.packageName, R.layout.w_e_list).apply { if (Build.VERSION.SDK_INT >= 31) fill(this, p) }
            }
            place(v, R.id.e, R.id.e_box, s.box, w, h)
            return v
        }

        private fun textLayout(p: Part.Text) = if (p.ink == Ink.STRONG) {
            when (p.align) { Align.START -> R.layout.w_e_strong_start; Align.CENTER -> R.layout.w_e_strong_center; else -> R.layout.w_e_strong_end }
        } else if (p.ink == Ink.PLAIN) {
            R.layout.w_e_plain_start
        } else {
            when (p.align) { Align.START -> R.layout.w_e_soft_start; Align.CENTER -> R.layout.w_e_soft_center; else -> R.layout.w_e_soft_end }
        }

        /** Beide Bilder liegen übereinander, sichtbar ist eines davon, siehe values-night. So passt das Widget auch sofort, wenn das Handy umschaltet. */
        private fun art(paint: (WidgetArt) -> android.graphics.Bitmap) = RemoteViews(context.packageName, R.layout.w_e_art).apply {
            setImageViewBitmap(R.id.e_day, paint(day))
            setImageViewBitmap(R.id.e_night, paint(dusk))
        }

        private fun image(v: RemoteViews, id: Int, back: Int, front: Int, inset: Float) {
            v.setInt(id, "setBackgroundResource", back)
            v.setImageViewResource(id, front)
            (inset * density).toInt().let { v.setViewPadding(id, it, it, it, it) }
        }

        /** Feste Plätze kennt Android erst ab Version 12. Davor macht der Rand des umgebenden Rahmens dasselbe. */
        private fun place(v: RemoteViews, id: Int, frame: Int, b: Box, w: Float, h: Float) {
            if (Build.VERSION.SDK_INT >= 31) {
                v.setViewLayoutMargin(id, RemoteViews.MARGIN_START, b.x, COMPLEX_UNIT_DIP)
                v.setViewLayoutMargin(id, RemoteViews.MARGIN_TOP, b.y, COMPLEX_UNIT_DIP)
                v.setViewLayoutWidth(id, b.w, COMPLEX_UNIT_DIP)
                v.setViewLayoutHeight(id, b.h, COMPLEX_UNIT_DIP)
            } else {
                fun px(dp: Float) = (dp * density).toInt().coerceAtLeast(0)
                v.setViewPadding(frame, px(b.x), px(b.y), px(w - b.right), px(h - b.bottom))
            }
        }

        @TargetApi(31)
        private fun fill(v: RemoteViews, log: Part.Log) {
            val items = RemoteViews.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(2)
            log.rows.forEachIndexed { i, r -> items.addItem(r.toString().hashCode().toLong() * 64 + i, row(r, log.short, log.tight)) }
            v.setRemoteAdapter(R.id.e, items.build())
            v.setPendingIntentTemplate(R.id.e, open)
        }

        fun row(r: JSONObject, short: Boolean, tight: Boolean): RemoteViews {
            val head = r.optString("head")
            if (head.isNotEmpty()) return RemoteViews(context.packageName, R.layout.w_log_head).apply { setTextViewText(R.id.e, head) }
            return RemoteViews(context.packageName, if (tight) R.layout.w_log_row_tight else R.layout.w_log_row).apply {
                image(this, R.id.e_dot, dot(r.optString("tone")), glyph(r.optString("tone")), 5f)
                setTextViewText(R.id.e, r.optString(if (short) "short" else "text"))
                setTextViewText(R.id.e_when, r.optString("when").let { if (short) it.removePrefix("bis ") else it })
                setOnClickFillInIntent(R.id.e_box, Intent())
            }
        }

        /**
         * Eine Uhr in der Zeitzone, in der es zum Zeitpunkt `at` Mitternacht war, zeigt die Zeit seitdem. Android stellt sie jede Minute
         * selbst weiter, ohne dass schlummr läuft. Gilt für weniger als einen Tag.
         */
        private fun zone(at: Long): String = ((1440 - at / 60_000 % 1440) % 1440).let { "GMT+%02d:%02d".format(Locale.ROOT, it / 60, it % 60) }

        private fun fill(key: String) = when (key) {
            "sleep" -> if (face.plum) R.drawable.w_fill_sleep_pflaume else R.drawable.w_fill_sleep
            "breast" -> R.drawable.w_fill_breast
            "bottle" -> R.drawable.w_fill_bottle
            "solid" -> R.drawable.w_fill_solid
            "wet" -> R.drawable.w_fill_wet
            "potty" -> R.drawable.w_fill_potty
            "soft" -> if (face.plum) R.drawable.w_fill_soft_pflaume else R.drawable.w_fill_soft
            else -> R.drawable.w_fill_track
        }

        private fun glyph(key: String) = when (key) {
            "sleep" -> R.drawable.w_sleep
            "wake" -> R.drawable.w_wake
            "breast" -> R.drawable.w_breast
            "bottle" -> R.drawable.w_bottle
            "solid" -> R.drawable.w_solid
            "wet" -> R.drawable.w_wet
            "dirty" -> R.drawable.w_dirty
            "swap" -> R.drawable.w_swap
            "done", "save" -> R.drawable.w_check
            "close" -> R.drawable.w_close
            "less" -> R.drawable.w_minus
            "more" -> R.drawable.w_plus
            "both" -> R.drawable.w_dirty
            "pump" -> R.drawable.w_milk
            else -> R.drawable.w_undo
        }

        private fun dot(key: String) = when (key) {
            "sleep", "wake" -> if (face.plum) R.drawable.w_dot_sleep_pflaume else R.drawable.w_dot_sleep
            "breast", "done" -> R.drawable.w_dot_breast
            "bottle", "save" -> R.drawable.w_dot_bottle
            "solid" -> R.drawable.w_dot_solid
            "wet" -> R.drawable.w_dot_wet
            "dirty", "both" -> R.drawable.w_dot_dirty
            "pump" -> R.drawable.w_dot_pump
            else -> R.drawable.w_dot_plain
        }

        private fun tag(key: String) = when (key) {
            "breast" -> R.drawable.w_tag_breast
            "bottle" -> R.drawable.w_tag_bottle
            "solid" -> R.drawable.w_tag_solid
            "wet" -> R.drawable.w_tag_wet
            "potty" -> R.drawable.w_tag_potty
            else -> R.drawable.w_tag_dirty
        }

        private fun say(key: String) = when (key) {
            "sleep" -> R.string.w_say_sleep
            "wake" -> R.string.w_say_wake
            "breast" -> R.string.w_say_breast
            "bottle" -> R.string.w_say_bottle
            "wet" -> R.string.w_say_wet
            "dirty" -> R.string.w_say_dirty
            "swap" -> R.string.w_say_swap
            "done" -> R.string.w_say_done
            "close" -> R.string.w_close
            "less" -> R.string.w_less
            "more" -> R.string.w_more
            "save" -> R.string.w_save
            else -> R.string.w_say_undo
        }
    }
}
