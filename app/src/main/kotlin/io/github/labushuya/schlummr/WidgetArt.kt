package io.github.labushuya.schlummr

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import org.json.JSONArray
import java.util.Calendar
import kotlin.math.cos
import kotlin.math.sin

/**
 * Kreis und Band für die Widgets, in hellen oder dunklen Farben. Geometrie wie in js/dial.js: 15 Stunden zurück, 9 voraus, Mittag oben.
 */
class WidgetArt(context: Context, night: Boolean, plum: Boolean) {
    private val colors: Context = context.createConfigurationContext(
        Configuration(context.resources.configuration).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or (if (night) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
        },
    )
    private val sleep = colors.getColor(if (plum) R.color.tone_sleep_pflaume else R.color.tone_sleep)
    private val ink = colors.getColor(R.color.ink)
    private val muted = colors.getColor(R.color.muted)
    private val track = colors.getColor(R.color.track)
    private val trackNight = colors.getColor(R.color.track_night)
    private val window = colors.getColor(R.color.window)
    private val card = colors.getColor(if (plum) R.color.card_bottom_pflaume else R.color.card_bottom)
    private val rings = HashMap<Boolean, Bitmap>()
    private val bars = HashMap<Pair<Int, Int>, Bitmap>()

    private fun tone(key: String) = colors.getColor(
        when (key) {
            "breast" -> R.color.tone_breast
            "bottle" -> R.color.tone_bottle
            "solid" -> R.color.tone_solid
            "wet" -> R.color.tone_wet
            else -> R.color.tone_dirty
        },
    )

    private fun fill(color: Int, alpha: Float = 1f) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color
        this.alpha = (Color.alpha(color) * alpha).toInt()
    }

    private fun stroke(color: Int, width: Float, alpha: Float = 1f) = fill(color, alpha).apply {
        style = Paint.Style.STROKE
        strokeWidth = width
    }

    private class Span(val a: Long, val b: Long, val night: Boolean)

    private class Day(face: Face) {
        val now = face.now
        val from = now - BACK
        val to = now + AHEAD
        val night = pairs(face.state?.optJSONArray("night")).let { if (it.size == 2) it[0] to it[1] else 0L to 0L }
        val slept = spans(face.state?.optJSONArray("slept")).mapNotNull { clip(it.a, if (it.b > 0) it.b else now, from, now, it.night) }

        /** Noch nicht eingetroffen: Was schon vorbei sein sollte, ist keine Aussicht mehr. */
        val plan = spans(face.state?.optJSONArray("plan")).mapNotNull { clip(if (it.a > 0) it.a else now, if (it.b > 0) it.b else to, now, to, it.night) }.filter { it.b - it.a > 10 * MIN }
        val window = pairs(face.state?.optJSONArray("window")).takeIf { it.size == 2 && it[1] > now && it[0] < to }?.let { clip(it[0], it[1], now, to, false) }
        val marks = face.state?.optJSONArray("marks")?.let { a -> (0 until a.length()).map { a.getJSONArray(it) }.map { it.getLong(0) to it.getString(1) } }.orEmpty().filter { it.first in from..now }

        private fun clip(a: Long, b: Long, lo: Long, hi: Long, night: Boolean) = Span(maxOf(a, lo), minOf(b, hi), night).takeIf { it.b > it.a }
        private fun pairs(a: JSONArray?) = a?.let { (0 until it.length()).map { i -> it.getLong(i) } }.orEmpty()
        private fun spans(a: JSONArray?) = a?.let { (0 until it.length()).map { i -> it.getJSONArray(i) } }.orEmpty().map { Span(it.getLong(0), it.getLong(1), it.getInt(2) == 1) }
    }

    /** @param hours mit Uhrzeiten am inneren Rand, nur lesbar, wenn das Widget groß ist */
    fun ring(face: Face, hours: Boolean): Bitmap = rings.getOrPut(hours) {
        val d = Day(face)
        val out = Bitmap.createBitmap(RING, RING, Bitmap.Config.ARGB_8888)
        val c = Canvas(out)
        val m = RING / 2f
        val r = RING * 0.4f
        val w = RING * 0.088f
        val box = RectF(m - r, m - r, m + r, m + r)
        fun arc(a: Long, b: Long, p: Paint) = c.drawArc(box, angle(a), ((b - a) / DAY * 360f).toFloat().coerceIn(1.5f, 359.9f), false, p)
        c.drawCircle(m, m, r, stroke(track, w))
        if (d.night.second > d.night.first) arc(d.night.first, d.night.second, stroke(trackNight, w))
        d.window?.let { arc(it.a, it.b, stroke(window, w * 1.2f, 0.95f)) }
        for (s in d.plan) arc(s.a, s.b, stroke(sleep, w * 0.72f, 0.42f))
        for (s in d.slept) arc(s.a, s.b, stroke(sleep, w))
        fun at(t: Long, radius: Float): Pair<Float, Float> = Math.toRadians(angle(t).toDouble()).let { a -> (m + radius * cos(a)).toFloat() to (m + radius * sin(a)).toFloat() }
        for ((t, tone) in d.marks) {
            val (x, y) = at(t, RING * 0.4755f)
            mark(c, x, y, RING * 0.0225f, tone)
        }
        val (x1, y1) = at(d.now, r - w * 0.72f)
        val (x2, y2) = at(d.now, r + w * 0.72f)
        c.drawLine(x1, y1, x2, y2, stroke(card, RING * 0.03f).apply { strokeCap = Paint.Cap.ROUND })
        c.drawLine(x1, y1, x2, y2, stroke(ink, RING * 0.015f).apply { strokeCap = Paint.Cap.ROUND })
        if (hours) {
            val p = fill(muted).apply { textSize = RING * 0.045f; textAlign = Paint.Align.CENTER; typeface = Typeface.DEFAULT }
            for (h in intArrayOf(0, 6, 12, 18)) {
                val a = Math.toRadians((h - 18) * 15.0)
                c.drawText("$h", (m + RING * 0.318f * cos(a)).toFloat(), (m + RING * 0.318f * sin(a)).toFloat() + p.textSize * 0.36f, p)
            }
        }
        out
    }

    /** Derselbe Tag als Band. @param width und height in dp */
    fun bar(face: Face, width: Float, height: Float): Bitmap = bars.getOrPut(width.toInt() to height.toInt()) {
        val d = Day(face)
        // Breite Bänder etwas gröber, damit die Bilder aller Größen zusammen klein bleiben
        val k = minOf(3f, 1000f / width)
        val w = width * k
        val out = Bitmap.createBitmap(w.toInt().coerceAtLeast(1), (height * k).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        val c = Canvas(out)
        val top = 4 * k
        val bottom = (height - 15) * k
        fun x(t: Long) = (t - d.from).toFloat() / (d.to - d.from) * w
        val band = RectF(0f, top, w, bottom)
        c.save()
        c.clipPath(Path().apply { addRoundRect(band, 7 * k, 7 * k, Path.Direction.CW) })
        c.drawRect(band, fill(track))
        // Die vergangene und die kommende Nacht
        for (shift in longArrayOf(-DAY.toLong(), 0L)) c.drawRect(x(d.night.first + shift), top, x(d.night.second + shift), bottom, fill(trackNight))
        for (s in d.plan) c.drawRect(x(s.a), top, x(s.b), bottom, fill(sleep, 0.42f))
        for (s in d.slept) c.drawRoundRect(RectF(x(s.a), top, maxOf(x(s.b), x(s.a) + 2 * k), bottom), 4 * k, 4 * k, fill(sleep))
        d.window?.let { c.drawRoundRect(RectF(x(it.a), top, x(it.b), bottom), 4 * k, 4 * k, fill(window, 0.95f)) }
        c.restore()
        for ((t, tone) in d.marks) {
            val cx = x(t).coerceIn(5 * k, w - 5 * k)
            c.drawCircle(cx, (top + bottom) / 2, 5.2f * k, fill(card))
            mark(c, cx, (top + bottom) / 2, 4 * k, tone)
        }
        val n = x(d.now)
        c.drawRoundRect(RectF(n - 2.5f * k, top - 4 * k, n + 2.5f * k, bottom + 3 * k), 2.5f * k, 2.5f * k, fill(card))
        c.drawRoundRect(RectF(n - 1.3f * k, top - 3 * k, n + 1.3f * k, bottom + 2 * k), 1.3f * k, 1.3f * k, fill(ink))
        // Uhrzeiten darunter
        val p = fill(muted).apply { textSize = 10.5f * k; textAlign = Paint.Align.CENTER }
        val hour = Calendar.getInstance().apply { timeInMillis = d.from; set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
        while (hour.timeInMillis < d.to) {
            hour.add(Calendar.HOUR_OF_DAY, 1)
            val h = hour.get(Calendar.HOUR_OF_DAY)
            val cx = x(hour.timeInMillis)
            if (h % 6 == 0 && cx > 8 * k && cx < w - 8 * k) c.drawText("$h", cx, (height - 1.5f) * k, p)
        }
        out
    }

    private fun mark(c: Canvas, x: Float, y: Float, r: Float, tone: String) {
        c.drawCircle(x, y, r, fill(tone(if (tone == "both") "dirty" else tone)))
        if (tone == "both") c.drawArc(RectF(x - r, y - r, x + r, y + r), 90f, 180f, true, fill(tone("wet")))
    }

    companion object {
        private const val MIN = 60_000L
        private const val DAY = 24 * 60 * 60_000.0
        private const val BACK = 15 * 60 * MIN
        private const val AHEAD = 9 * 60 * MIN

        /** Kantenlänge in Pixeln. Android begrenzt die Bilder aller Fassungen eines Widgets zusammen. */
        private const val RING = 480

        /** Winkel wie ihn Canvas erwartet: 0 Grad ist rechts, im Uhrzeigersinn. Rechts liegt 18 Uhr. */
        private fun angle(t: Long): Float {
            val c = Calendar.getInstance().apply { timeInMillis = t }
            return (c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE) - 1080) / 4f
        }
    }
}
