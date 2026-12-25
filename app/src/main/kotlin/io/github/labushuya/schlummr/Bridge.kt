package io.github.labushuya.schlummr

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** `SchlummrNative` in der Oberfläche. Gegenstück: assets/web/js/native.js */
class Bridge(private val activity: MainActivity) {
    private val db = Db.get(activity)
    private val io = Executors.newSingleThreadExecutor()
    private var file: Pending? = null

    private class Pending(val id: Int, val text: String?)

    fun close() = io.shutdown()

    // ---- Daten
    @JavascriptInterface
    fun load(): String = db.dump()

    @JavascriptInterface
    fun put(records: String) = db.put(JSONArray(records))

    @JavascriptInterface
    fun setKv(key: String, json: String) = db.setKv(key, json)

    @JavascriptInterface
    fun setLive(json: String) = Live.apply(activity.applicationContext, JSONObject(json))

    // ---- Oberfläche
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
    fun version(): String = BuildConfig.VERSION_NAME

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
    fun checkUpdate(id: Int) = io.execute {
        try {
            resolve(id, Updater.check()?.toString() ?: "null")
        } catch (e: Exception) {
            reject(id, "offline")
        }
    }

    @JavascriptInterface
    fun installUpdate(id: Int) = io.execute {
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
        if (uri == null) return resolve(p.id, if (request == REQUEST_EXPORT) "false" else "null")
        io.execute {
            try {
                if (request == REQUEST_EXPORT) {
                    val out = activity.contentResolver.openOutputStream(uri, "wt") ?: throw IOException("no stream")
                    out.use { it.write(p.text.orEmpty().toByteArray()) }
                    resolve(p.id, "true")
                } else {
                    val input = activity.contentResolver.openInputStream(uri) ?: throw IOException("no stream")
                    resolve(p.id, JSONObject.quote(input.use { readLimited(it) }))
                }
            } catch (e: Exception) {
                reject(p.id, e.javaClass.simpleName)
            }
        }
    }

    // ---- Abgleich mit dem eigenen Server
    @JavascriptInterface
    fun post(id: Int, url: String, token: String, body: String) = io.execute {
        var con: HttpURLConnection? = null
        try {
            val target = URL(url)
            if (target.protocol != "http" && target.protocol != "https") throw IOException("protocol")
            con = (target.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 6_000
                readTimeout = 20_000
                doOutput = true
                useCaches = false
                // Einer Umleitung folgen hieße, den Schlüssel womöglich woanders abzugeben.
                instanceFollowRedirects = false
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Authorization", "Bearer $token")
            }
            con.outputStream.use { it.write(body.toByteArray()) }
            val status = con.responseCode
            val text = if (status == 200) con.inputStream.use { readLimited(it) } else ""
            resolve(id, JSONObject().put("status", status).put("body", text).toString())
        } catch (e: Exception) {
            reject(id, e.javaClass.simpleName)
        } finally {
            con?.disconnect()
        }
    }

    private fun readLimited(input: java.io.InputStream): String {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            out.write(buffer, 0, n)
            if (out.size() > MAX_BYTES) throw IOException("too large")
        }
        return out.toString("UTF-8")
    }

    /** @param json fertiger JSON-Wert */
    private fun resolve(id: Int, json: String) = activity.js("window.__schlummr.resolve($id,$json)")

    private fun reject(id: Int, message: String) = activity.js("window.__schlummr.reject($id,${JSONObject.quote(message)})")

    private companion object {
        const val REQUEST_EXPORT = 11
        const val REQUEST_IMPORT = 12
        const val MAX_BYTES = 40 * 1024 * 1024
    }
}
