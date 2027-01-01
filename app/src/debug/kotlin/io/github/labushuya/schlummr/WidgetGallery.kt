package io.github.labushuya.schlummr

import android.annotation.TargetApi
import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Bundle
import android.util.Log
import android.util.SizeF
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.TimeZone

/**
 * Zeichnet jedes Widget in vielen Größen, Zuständen und Schriftgrößen und sucht abgeschnittene Texte und zu kleine Tasten.
 * Die Zustände baut web-tests/widgets.mjs mit erfundenen Daten. Aufruf und Auswertung: tools/geraetetest.py
 *
 * Mit dem Zusatz „klick“ zeigt sie statt dessen den Überblick mit den Daten der App und drückt die Taste mit dieser Ansage.
 */
class WidgetGallery : Activity() {
    private val faults = ArrayList<String>()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        intent.getStringExtra("klick")?.let { return press(it) }
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Berlin"))
        val cases = JSONArray(File(filesDir, "widgets.json").readText()).objects()
        val out = File(filesDir, "widgets").apply { deleteRecursively(); mkdirs() }
        // RemoteViews erzeugen echte Ansichten, das geht nur auf dem Hauptthread. Bild für Bild, damit Android die App nicht für hängend hält.
        val work = iterator {
            for (kind in Widgets.Kind.entries) {
                for (scale in listOf(1f, 1.3f)) for (night in listOf(true, false)) sheet(kind, cases, night, scale, File(out, "${kind.key}-${if (night) "dunkel" else "hell"}-${(scale * 100).toInt()}.webp"))
                val sample = cases.find { it.optString("preview").split(' ').contains(kind.key) } ?: cases[0]
                for (night in listOf(true, false)) {
                    val (w, h) = PREVIEW.getValue(kind)
                    val b = picture(kind, sample, night, 1f, w, h, 3f)
                    File(out, "vorschau-${kind.key}-${if (night) "dunkel" else "hell"}.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
                    yield(Unit)
                }
            }
        }
        val next = object : Runnable {
            override fun run() {
                if (work.hasNext()) {
                    work.next()
                    window.decorView.post(this)
                    return
                }
                for (f in faults.distinct()) Log.w(TAG, "FEHLER $f")
                Log.i(TAG, "FERTIG ${faults.distinct().size} Fehler")
                finish()
            }
        }
        window.decorView.post(next)
    }

    private fun press(what: String) {
        val kind = Widgets.Kind.TODAY
        val host = FrameLayout(this)
        host.addView(Widgets.draw(Widgets.Face(this), Widgets.best(Widgets.fits(kind), SizeF(360f, 400f), 1f), 360f).apply(this, host))
        setContentView(host)
        fun find(v: View): View? = if (v.visibility != View.VISIBLE) null else v.takeIf { it.contentDescription?.toString() == what || (it as? TextView)?.text?.toString() == what }
            ?: (v as? ViewGroup)?.let { g -> (0 until g.childCount).firstNotNullOfOrNull { find(g.getChildAt(it)) } }
        host.post {
            val done = find(host)?.performClick() == true
            Log.i(TAG, if (done) "GEDRÜCKT $what" else "FEHLER Taste „$what“ gibt es nicht")
            host.postDelayed({ finish() }, 300)
        }
    }

    @TargetApi(29)
    private fun themed(night: Boolean, scale: Float, density: Float): Context = createConfigurationContext(
        Configuration(resources.configuration).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or (if (night) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
            fontScale = scale
            densityDpi = (160 * density).toInt()
        },
    ).apply { setTheme(android.R.style.Theme_DeviceDefault_DayNight) }

    private fun picture(kind: Widgets.Kind, case: JSONObject, night: Boolean, scale: Float, w: Int, h: Int, density: Float): Bitmap {
        val context = themed(night, scale, density)
        val face = Widgets.Face(context, case.getLong("now"), case.optJSONObject("state"), case.optJSONObject("panel"), case.optString("undo").ifEmpty { null })
        val fit = Widgets.best(Widgets.fits(kind), SizeF(w.toFloat(), h.toFloat()), scale)
        val host = FrameLayout(context)
        val view = Widgets.draw(face, fit, w.toFloat()).apply(context, host)
        host.addView(view)
        fun px(dp: Int) = (dp * density).toInt()
        host.measure(View.MeasureSpec.makeMeasureSpec(px(w), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(px(h), View.MeasureSpec.EXACTLY))
        host.layout(0, 0, px(w), px(h))
        inspect(host, "${kind.key} ${w}x$h Schrift $scale ${case.getString("name")}", density)
        return Bitmap.createBitmap(px(w), px(h), Bitmap.Config.ARGB_8888).also { host.draw(Canvas(it)) }
    }

    private fun inspect(v: View, where: String, density: Float) {
        if (v.visibility != View.VISIBLE) return
        val id = if (v.id > 0) runCatching { resources.getResourceEntryName(v.id) }.getOrDefault("") else ""
        val parent = v.parent as? View
        if (parent != null && (v.left < 0 || v.top < 0 || v.right > parent.width || v.bottom > parent.height)) faults += "$where: $id ragt heraus (${v.left},${v.top},${v.right},${v.bottom}) in ${parent.width}x${parent.height}"
        if (v is TextView && v.text.isNotBlank()) {
            val l = v.layout
            if (l == null) faults += "$where: $id ohne Platz"
            else if ((0 until l.lineCount).any { l.getEllipsisCount(it) > 0 }) faults += "$where: $id abgeschnitten „${v.text}“"
            else if (l.getLineWidth(0) > v.width + 2 || l.height > v.height + 3 * density) faults += "$where: $id zu klein für „${v.text}“"
        }
        if (v.hasOnClickListeners() && (v.width < 44 * density || v.height < 44 * density)) faults += "$where: $id nur ${(v.width / density).toInt()}x${(v.height / density).toInt()} dp zum Tippen"
        if (v is ViewGroup) for (i in 0 until v.childCount) inspect(v.getChildAt(i), where, density)
    }

    /** Ein Bogen mit allen Größen in jedem Zustand. */
    private suspend fun SequenceScope<Unit>.sheet(kind: Widgets.Kind, cases: List<JSONObject>, night: Boolean, scale: Float, file: File) {
        val d = 1.5f
        val gap = 12
        val sizes = SIZES.getValue(kind)
        val out = Bitmap.createBitmap(((sizes.sumOf { it.first } + gap * (sizes.size + 1)) * d).toInt(), ((cases.size * (sizes.maxOf { it.second } + gap) + gap) * d).toInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(out)
        c.drawColor(if (night) Color.rgb(70, 82, 96) else Color.rgb(140, 160, 180))
        var y = gap * d
        for (case in cases) {
            var x = gap * d
            for ((w, h) in sizes) {
                c.drawBitmap(picture(kind, case, night, scale, w, h, d), x, y, Paint(Paint.FILTER_BITMAP_FLAG))
                yield(Unit)
                x += (w + gap) * d
            }
            y += (sizes.maxOf { it.second } + gap) * d
        }
        @Suppress("DEPRECATION")
        file.outputStream().use { out.compress(Bitmap.CompressFormat.WEBP, 72, it) }
    }

    private companion object {
        const val TAG = "schlummr-widgets"
        val PREVIEW = mapOf(Widgets.Kind.SLEEP to (176 to 184), Widgets.Kind.TODAY to (360 to 218), Widgets.Kind.RING to (216 to 216), Widgets.Kind.QUICK to (360 to 96))

        /** Übliche Felder auf Handys mit vier oder fünf Spalten, schmal bis ausgeklappt. */
        val SIZES = mapOf(
            Widgets.Kind.SLEEP to listOf(130 to 56, 180 to 64, 350 to 64, 130 to 102, 155 to 150, 176 to 185, 260 to 185, 360 to 240),
            Widgets.Kind.TODAY to listOf(210 to 112, 250 to 185, 276 to 142, 350 to 112, 350 to 185, 350 to 230, 360 to 280, 360 to 400),
            Widgets.Kind.RING to listOf(130 to 130, 176 to 185, 250 to 130, 250 to 250, 260 to 285, 350 to 185, 350 to 360),
            Widgets.Kind.QUICK to listOf(210 to 56, 250 to 84, 300 to 56, 350 to 84, 360 to 104, 360 to 185),
        )
    }
}
