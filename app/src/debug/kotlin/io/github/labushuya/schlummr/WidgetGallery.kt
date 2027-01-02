package io.github.labushuya.schlummr

import android.annotation.TargetApi
import android.app.Activity
import android.appwidget.AppWidgetHostView
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Bundle
import android.os.Parcel
import android.util.Log
import android.util.SizeF
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.TimeZone

/**
 * Zeichnet jedes Widget in vielen Größen, Zuständen und Schriftgrößen und sucht abgeschnittene Texte und zu kleine Tasten.
 * Die Plätze selbst prüft WidgetPlanTest in viel mehr Größen, hier geht es um echte Schrift und echte Ansichten.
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
                for ((scale, night) in listOf(1f to true, 1.3f to false, 2f to true)) sheet(kind, cases, night, scale, File(out, "${kind.key}-${(scale * 100).toInt()}.webp"))
                for (case in cases) {
                    weigh(kind, case)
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
        val host = AppWidgetHostView(this)
        host.addView(Widgets.Brush(this, Widgets.face(this)).draw(Widgets.Kind.TODAY, 360f, 400f).apply(this, host))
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
    private fun themed(night: Boolean, scale: Float): Context = createConfigurationContext(
        Configuration(resources.configuration).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or (if (night) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
            fontScale = scale
            densityDpi = (160 * DENSITY).toInt()
        },
    ).apply { setTheme(android.R.style.Theme_DeviceDefault_DayNight) }

    private fun brush(context: Context, case: JSONObject) =
        Widgets.Brush(context, Face(case.getLong("now"), case.optJSONObject("state"), case.optJSONObject("panel"), case.optString("undo").ifEmpty { null }, context::getString))

    private fun picture(context: Context, brush: Widgets.Brush, kind: Widgets.Kind, w: Int, h: Int, where: String): Bitmap {
        // Listen gibt Android nur in einem echten Widget-Rahmen frei
        val host = AppWidgetHostView(context)
        host.addView(brush.draw(kind, w.toFloat(), h.toFloat()).apply(context, host))
        fun px(dp: Int) = (dp * DENSITY).toInt()
        host.measure(View.MeasureSpec.makeMeasureSpec(px(w), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(px(h), View.MeasureSpec.EXACTLY))
        host.layout(0, 0, px(w), px(h))
        inspect(host, where)
        return Bitmap.createBitmap(px(w), px(h), Bitmap.Config.ARGB_8888).also { host.draw(Canvas(it)) }
    }

    /** Alle Fassungen gehen in einem Stück an Android. Ist es zu groß, bleibt das Widget stehen. */
    private fun weigh(kind: Widgets.Kind, case: JSONObject) {
        val p = Parcel.obtain()
        brush(this, case).views(kind, listOf(SizeF(360f, 700f), SizeF(700f, 360f))).writeToParcel(p, 0)
        if (p.dataSize() > 400_000) faults += "${kind.key} ${case.getString("name")}: ${p.dataSize() / 1000} KB sind zu viel für die Übergabe"
        Log.i(TAG, "GEWICHT ${kind.key} ${case.getString("name")}: ${p.dataSize() / 1000} KB")
        p.recycle()
    }

    private fun inspect(v: View, where: String) {
        if (v.visibility != View.VISIBLE) return
        val id = if (v.id > 0) runCatching { resources.getResourceEntryName(v.id) }.getOrDefault("") else ""
        val parent = v.parent as? View
        // Was in einer Liste unten übersteht, lässt sich hochschieben
        if (v is android.widget.ListView) return if (v.childCount == 0) faults += "$where: Liste leer" else Unit
        if (parent != null && (v.left < -1 || v.top < -1 || v.right > parent.width + 1 || v.bottom > parent.height + 1)) faults += "$where: $id ragt heraus (${v.left},${v.top},${v.right},${v.bottom}) in ${parent.width}x${parent.height}"
        if (v is TextView && v.text.isNotBlank()) {
            val l = v.layout
            if (l == null) faults += "$where: $id ohne Platz"
            else if ((0 until l.lineCount).any { l.getEllipsisCount(it) > 0 }) faults += "$where: $id abgeschnitten „${v.text}“"
            else if (l.getLineWidth(0) > v.width + 2 || l.height > v.height + 3 * DENSITY) faults += "$where: $id zu klein für „${v.text}“"
        }
        if (v.hasOnClickListeners() && (v.width < 38 * DENSITY || v.height < 36 * DENSITY)) faults += "$where: $id nur ${(v.width / DENSITY).toInt()}x${(v.height / DENSITY).toInt()} dp zum Tippen"
        if (v is ViewGroup) for (i in 0 until v.childCount) inspect(v.getChildAt(i), where)
    }

    /** Ein Bogen mit allen Größen in jedem Zustand. */
    private suspend fun SequenceScope<Unit>.sheet(kind: Widgets.Kind, cases: List<JSONObject>, night: Boolean, scale: Float, file: File) {
        val gap = 12
        val sizes = if (kind.button.isEmpty()) SIZES else SINGLE
        val high = sizes.maxOf { it.second } + gap
        val out = Bitmap.createBitmap(((sizes.sumOf { it.first } + gap * (sizes.size + 1)) * DENSITY).toInt(), ((cases.size * high + gap) * DENSITY).toInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(out)
        c.drawColor(if (night) Color.rgb(70, 82, 96) else Color.rgb(140, 160, 180))
        val context = themed(night, scale)
        cases.forEachIndexed { i, case ->
            val brush = brush(context, case)
            var x = gap * DENSITY
            for ((w, h) in sizes) {
                c.drawBitmap(picture(context, brush, kind, w, h, "${kind.key} ${w}x$h Schrift $scale ${case.getString("name")}"), x, (gap + i * high) * DENSITY, Paint(Paint.FILTER_BITMAP_FLAG))
                yield(Unit)
                x += (w + gap) * DENSITY
            }
        }
        @Suppress("DEPRECATION")
        file.outputStream().use { out.compress(Bitmap.CompressFormat.WEBP, 72, it) }
    }

    private companion object {
        const val TAG = "schlummr-widgets"
        const val DENSITY = 1.5f

        /** Querschnitt durch gängige Raster, vom schmalsten Feld bis fast zum ganzen Bildschirm. */
        val SIZES = listOf(67 to 92, 67 to 279, 134 to 92, 155 to 186, 202 to 102, 202 to 279, 269 to 64, 269 to 186, 337 to 92, 337 to 186, 337 to 279, 360 to 400)
        val SINGLE = listOf(56 to 56, 67 to 92, 92 to 102, 134 to 92, 155 to 186)
    }
}
