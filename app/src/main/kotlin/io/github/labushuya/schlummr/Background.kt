package io.github.labushuya.schlummr

import android.annotation.SuppressLint
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Arbeiten bei geschlossener App. Gerechnet wird mit derselben Logik wie in der Oberfläche: Gibt es etwas zu tun,
 * läuft js/background.js kurz in einer unsichtbaren WebView. Ob es etwas gibt, klärt vorher eine kleine Anfrage.
 */
object Background {
    const val JOB_SYNC = 1
    const val JOB_NOW = 2
    const val JOB_BACKUP = 3

    /** Kürzer erlaubt Android wiederkehrende Aufgaben nicht. */
    private const val QUARTER = 15 * 60_000L
    private const val HALF_DAY = 12 * 60 * 60_000L

    /** Nach jeder Änderung der Einstellungen, nach Neustart und Update. */
    fun plan(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java)
        toggle(scheduler, JOB_SYNC, syncing(context) && Db.get(context).getKv("syncBackground") != "false") {
            job(context, JOB_SYNC).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(QUARTER).setPersisted(true)
        }
        toggle(scheduler, JOB_BACKUP, AutoBackup.enabled(context)) { job(context, JOB_BACKUP).setPeriodic(HALF_DAY).setPersisted(true) }
    }

    fun syncing(context: Context): Boolean = Db.get(context).text("syncUrl").isNotEmpty()

    /** Gleich nach einem Tipp in Widget oder Benachrichtigung: neu rechnen und abgleichen. */
    fun now(context: Context) {
        val b = job(context, JOB_NOW)
        if (Build.VERSION.SDK_INT >= 31) b.setExpedited(true) else b.setOverrideDeadline(0)
        try {
            context.getSystemService(JobScheduler::class.java).schedule(b.build())
        } catch (e: RuntimeException) {
            Log.w("schlummr", "Aufgabe $JOB_NOW nicht geplant", e)
        }
    }

    private fun job(context: Context, id: Int) = JobInfo.Builder(id, ComponentName(context, BackgroundJob::class.java))

    private fun toggle(scheduler: JobScheduler, id: Int, wanted: Boolean, build: () -> JobInfo.Builder) {
        if (!wanted) return scheduler.cancel(id)
        try {
            if (scheduler.getPendingJob(id) == null) scheduler.schedule(build().build())
        } catch (e: RuntimeException) {
            // Manche Geräte lehnen Hintergrundaufgaben ab. Die App selbst muss trotzdem laufen.
            Log.w("schlummr", "Aufgabe $id nicht geplant", e)
        }
    }

    /** Hat der Server etwas Neues oder liegt hier etwas zum Senden? */
    fun hasNews(context: Context): Boolean {
        val db = Db.get(context)
        if ((db.getKv("dirty") ?: "[]") != "[]") return true
        // Ob dieser Server verschlüsselt antwortet, klärt die Oberfläche. Bis dahin fragt nur sie.
        if (db.getKv("syncSealed") != "true") return true
        val cursor = db.getKv("syncCursor")?.toLongOrNull() ?: 0L
        val device = JSONObject().put("id", db.text("deviceId")).put("name", db.text("deviceName")).put("app", BuildConfig.VERSION_NAME)
        val body = JSONObject().put("op", "sync").put("v", 2).put("cursor", cursor).put("changes", JSONArray()).put("bases", JSONObject()).put("device", device)
        return try {
            val (status, text) = Http.sealed(db.text("syncUrl").trimEnd('/') + "/sealed", db.text("syncToken"), body.toString())
            // Neuer Schlüssel nach dem Aussperren eines Handys: darum kümmert sich die Oberfläche
            if (status == 401) return db.text("syncTokenNext").isNotEmpty()
            if (status != 200) return false
            val answer = JSONObject(text)
            if (answer.has("error")) return false
            db.setKv("syncedAt", System.currentTimeMillis().toString())
            answer.getJSONArray("changes").length() > 0 || answer.getLong("cursor") != cursor || answer.optString("server") != db.text("syncServer")
        } catch (_: Exception) {
            false
        }
    }
}

class BackgroundJob : JobService() {
    private val main = Handler(Looper.getMainLooper())

    override fun onStartJob(params: JobParameters): Boolean {
        val app = applicationContext
        val finish = Runnable { jobFinished(params, false) }
        when {
            params.jobId == Background.JOB_BACKUP -> thread {
                AutoBackup.runIfDue(app)
                main.post(finish)
            }
            // Die App lebt noch im Hintergrund: Sie rechnet selbst, hier nur kurz wach halten.
            MainActivity.wake() -> main.postDelayed(finish, 10_000)
            else -> thread {
                val needed = params.jobId == Background.JOB_NOW || Background.hasNews(app)
                main.post { if (needed) Headless.start(app) { finish.run() } else finish.run() }
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        main.removeCallbacksAndMessages(null)
        Headless.stop()
        return params.jobId != Background.JOB_SYNC
    }
}

/** Unsichtbare WebView für js/background.js. Nur auf dem Hauptthread benutzen. */
@SuppressLint("StaticFieldLeak")
object Headless {
    private const val LIMIT = 45_000L
    private val main = Handler(Looper.getMainLooper())
    private val timeout = Runnable {
        Log.w("schlummr", "Hintergrundlauf abgebrochen: zu langsam")
        stop()
    }
    private var web: WebView? = null
    private var bridge: HeadlessBridge? = null
    private var done: (() -> Unit)? = null

    @SuppressLint("SetJavaScriptEnabled")
    fun start(context: Context, onDone: () -> Unit) {
        stop()
        done = onDone
        try {
            val w = WebView(context.applicationContext)
            val b = HeadlessBridge(context.applicationContext, w) { main.post { finish() } }
            web = w
            bridge = b
            AssetClient.harden(w)
            w.webViewClient = object : AssetClient(context.applicationContext) {
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    Log.w("schlummr", "Hintergrundlauf abgebrochen: Anzeigeprozess beendet")
                    stop()
                    return true
                }
            }
            w.addJavascriptInterface(b, "SchlummrNative")
            w.loadUrl("https://${AssetClient.HOST}/background.html")
            main.postDelayed(timeout, LIMIT)
        } catch (_: Exception) {
            // WebView wird gerade aktualisiert: beim nächsten Mal wieder.
            stop()
        }
    }

    /** js/background.js hat alles erledigt. */
    private fun finish() {
        Log.i("schlummr", "Hintergrundlauf fertig")
        stop()
    }

    /** Fertig, zu langsam, oder die App wird geöffnet und übernimmt. */
    fun stop() {
        main.removeCallbacks(timeout)
        bridge?.close()
        bridge = null
        web?.destroy()
        web = null
        val d = done
        done = null
        d?.invoke()
    }
}
