package io.github.labushuya.schlummr

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationManager
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.DocumentsContract
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * `SchlummrNative` in der Oberfläche. Gegenstück: assets/web/js/native.js
 * Dieser Teil steht auch js/background.js ohne sichtbare App zur Verfügung.
 */
abstract class DataBridge(protected val app: Context) {
    protected val db = Db.get(app)
    protected val io: ExecutorService = Executors.newSingleThreadExecutor()

    protected abstract fun js(code: String)

    @JavascriptInterface
    fun load(): String = db.dump()

    @JavascriptInterface
    fun put(records: String) = db.put(JSONArray(records))

    @JavascriptInterface
    fun setKv(key: String, json: String) = db.setKv(key, json)

    @JavascriptInterface
    fun setLive(json: String) = Live.apply(app, JSONObject(json))

    @JavascriptInterface
    fun version(): String = BuildConfig.VERSION_NAME

    /** Abgleich mit dem eigenen Server. */
    @JavascriptInterface
    fun post(id: Int, url: String, token: String, body: String, sealed: Boolean) = background {
        try {
            val (status, text) = if (sealed) Http.sealed(url, token, body) else Http.plain(url, token, body)
            resolve(id, JSONObject().put("status", status).put("body", text).toString())
        } catch (_: Http.Foreign) {
            reject(id, "foreign")
        } catch (e: Exception) {
            reject(id, e.javaClass.simpleName)
        }
    }

    fun close() = io.shutdown()

    protected fun background(work: () -> Unit) {
        if (!io.isShutdown) io.execute(work)
    }

    /** @param json fertiger JSON-Wert */
    protected fun resolve(id: Int, json: String) = js("window.__schlummr.resolve($id,$json)")

    protected fun reject(id: Int, message: String) = js("window.__schlummr.reject($id,${JSONObject.quote(message)})")
}

/** Für js/background.js in der unsichtbaren WebView. */
class HeadlessBridge(app: Context, private val web: WebView, private val finished: () -> Unit) : DataBridge(app) {
    private val main = Handler(Looper.getMainLooper())

    // Nicht web.post: Das liefe erst, wenn die WebView in einem Fenster hängt, also nie.
    override fun js(code: String) {
        main.post { if (!io.isShutdown) web.evaluateJavascript(code, null) }
    }

    @JavascriptInterface
    fun done() = finished()
}

/** Alles, was die sichtbare Oberfläche zusätzlich braucht. */
class Bridge(private val activity: MainActivity) : DataBridge(activity.applicationContext) {
    private var file: Pending? = null

    private class Pending(val id: Int, val text: String?)

    override fun js(code: String) = activity.js(code)

    // ---- Oberfläche
    @JavascriptInterface
    fun textZoom(): Int = AssetClient.textZoom(activity.resources.configuration)

    @JavascriptInterface
    fun ready() = activity.runOnUiThread { activity.onUiReady() }

    @JavascriptInterface
    fun systemDark(): Boolean = activity.isDark()

    @JavascriptInterface
    fun setBars(dark: Boolean, color: String) {
        val c = try {
            Color.parseColor(color)
        } catch (_: IllegalArgumentException) {
            return
        }
        activity.runOnUiThread { activity.setBars(dark, c) }
    }

    @JavascriptInterface
    fun haptic() = activity.runOnUiThread {
        activity.window.decorView.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
    }

    @JavascriptInterface
    fun copy(text: String) = activity.runOnUiThread {
        activity.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("schlummr", text))
    }

    @JavascriptInterface
    fun openUrl(url: String) {
        val uri = MainActivity.https(url) ?: return
        start(Intent(Intent.ACTION_VIEW, uri))
    }

    // ---- Rechte
    @JavascriptInterface
    fun notificationsAllowed(): Boolean = activity.getSystemService(NotificationManager::class.java).areNotificationsEnabled()

    @JavascriptInterface
    fun requestNotifications() = activity.runOnUiThread {
        if (notificationsAllowed()) return@runOnUiThread
        val asked = db.getKv("askedNotifications") != null
        val dialogPossible = Build.VERSION.SDK_INT >= 33 &&
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            (!asked || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))
        if (dialogPossible) {
            db.setKv("askedNotifications", "true")
            activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        } else {
            start(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName))
        }
    }

    @JavascriptInterface
    fun exactAlarmsAllowed(): Boolean =
        Build.VERSION.SDK_INT < 31 || activity.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    @JavascriptInterface
    fun openExactAlarmSettings() {
        if (Build.VERSION.SDK_INT >= 31) {
            start(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${activity.packageName}")))
        }
    }

    /** Darf die App ohne Einschränkung im Hintergrund arbeiten? */
    @JavascriptInterface
    fun batteryFree(): Boolean = activity.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(activity.packageName)

    @JavascriptInterface
    fun openBatterySettings() = start(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))

    // ---- Widgets
    @JavascriptInterface
    fun canPinWidget(): Boolean = activity.getSystemService(AppWidgetManager::class.java)?.isRequestPinAppWidgetSupported == true

    /** @param which Name aus Widgets.Kind */
    @JavascriptInterface
    fun pinWidget(which: String) = activity.runOnUiThread {
        val kind = Widgets.kind(which) ?: return@runOnUiThread
        val preview = Bundle().apply { putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, Widgets.preview(app, kind)) }
        activity.getSystemService(AppWidgetManager::class.java)?.requestPinAppWidget(ComponentName(activity, kind.provider), preview, null)
    }

    // ---- Hintergrund und automatische Sicherung
    @JavascriptInterface
    fun plan() = Background.plan(app)

    @JavascriptInterface
    fun backupState(): String = AutoBackup.state(app).toString()

    @JavascriptInterface
    fun chooseBackupFolder(id: Int) = pick(
        Pending(id, null),
        REQUEST_FOLDER,
        Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents")),
    )

    @JavascriptInterface
    fun backupNow(id: Int) = background { resolve(id, AutoBackup.run(app).toString()) }

    @JavascriptInterface
    fun backupOff() {
        AutoBackup.off(app)
        Background.plan(app)
    }

    private fun start(intent: Intent) = activity.runOnUiThread {
        try {
            activity.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            // Kein passendes Programm vorhanden.
        }
    }

    // ---- Updates
    @JavascriptInterface
    fun updatesSupported(): Boolean = Updater.SUPPORTED

    @JavascriptInterface
    fun installAllowed(): Boolean = Updater.allowed(activity)

    @JavascriptInterface
    fun openInstallSettings() = activity.runOnUiThread { Updater.openSettings(activity) }

    @JavascriptInterface
    fun checkUpdate(id: Int) = background {
        try {
            resolve(id, Updater.check()?.toString() ?: "null")
        } catch (e: Exception) {
            reject(id, "offline")
        }
    }

    @JavascriptInterface
    fun installUpdate(id: Int) = background {
        try {
            Updater.install(activity.applicationContext) { activity.js("window.__schlummr.onUpdateProgress($it)") }
            resolve(id, "true")
        } catch (e: Updater.Failed) {
            reject(id, e.message ?: "failed")
        } catch (e: IOException) {
            reject(id, "offline")
        } catch (e: Exception) {
            reject(id, "failed")
        }
    }

    // ---- Drucken
    @JavascriptInterface
    fun print(id: Int, title: String, html: String) = activity.runOnUiThread {
        Printer.print(activity, title, html) { error -> if (error == null) resolve(id, "true") else reject(id, error) }
    }

    // ---- Dateien über die Dateiauswahl des Systems, daher ohne Speicherrechte
    @JavascriptInterface
    fun exportFile(id: Int, name: String, mime: String, text: String) = pick(
        Pending(id, text),
        REQUEST_EXPORT,
        Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name),
    )

    @JavascriptInterface
    fun importFile(id: Int) = pick(
        Pending(id, null),
        REQUEST_IMPORT,
        Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),
    )

    private fun pick(pending: Pending, request: Int, intent: Intent) = activity.runOnUiThread {
        file = pending
        try {
            @Suppress("DEPRECATION")
            activity.startActivityForResult(intent, request)
        } catch (_: ActivityNotFoundException) {
            file = null
            reject(pending.id, "no-app")
        }
    }

    fun onFileResult(request: Int, uri: Uri?) {
        val p = file ?: return
        file = null
        if (uri == null) return resolve(p.id, if (request == REQUEST_IMPORT) "null" else "false")
        background {
            try {
                if (request == REQUEST_FOLDER) {
                    AutoBackup.choose(app, uri)
                    Background.plan(app)
                    resolve(p.id, "true")
                } else if (request == REQUEST_EXPORT) {
                    val out = activity.contentResolver.openOutputStream(uri, "wt") ?: throw IOException("no stream")
                    out.use { it.write(p.text.orEmpty().toByteArray()) }
                    resolve(p.id, "true")
                } else {
                    val input = activity.contentResolver.openInputStream(uri) ?: throw IOException("no stream")
                    resolve(p.id, JSONObject.quote(input.use { Http.readLimited(it) }))
                }
            } catch (e: Exception) {
                reject(p.id, e.javaClass.simpleName)
            }
        }
    }

    private companion object {
        const val REQUEST_EXPORT = 11
        const val REQUEST_IMPORT = 12
        const val REQUEST_FOLDER = 13
    }
}
