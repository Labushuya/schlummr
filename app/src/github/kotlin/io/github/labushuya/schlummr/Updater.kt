package io.github.labushuya.schlummr

import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Updates aus den GitHub-Releases. Installiert wird nur, was alle Prüfungen besteht:
 * Herkunft (GitHub, HTTPS), SHA-256 aus dem Release, Paketname, höhere Version und derselbe Signaturschlüssel.
 */
object Updater {
    const val SUPPORTED = true
    private const val MAX_BYTES = 100L * 1024 * 1024

    class Failed(reason: String) : Exception(reason)

    private class Release(val version: String, val notes: String, val size: Long, val url: String, val digest: String?, val digestUrl: String?)

    @Volatile
    private var latest: Release? = null

    /** Neuestes Release mit passender APK, sonst null. Vergleicht nicht, das macht die Oberfläche. */
    fun check(): JSONObject? {
        val r = fetch() ?: return null
        latest = r
        return JSONObject().put("version", r.version).put("notes", r.notes).put("size", r.size)
    }

    private fun fetch(): Release? {
        val json = JSONObject(open(BuildConfig.UPDATE_API).use { it.bufferedReader().readText() })
        val version = json.getString("tag_name").removePrefix("v")
        if (!Regex("""\d+\.\d+\.\d+""").matches(version)) return null
        val assets = json.getJSONArray("assets")
        var apk: JSONObject? = null
        var sums: String? = null
        for (i in 0 until assets.length()) {
            val a = assets.getJSONObject(i)
            when (a.getString("name")) {
                "schlummr-v$version.apk" -> apk = a
                "schlummr-v$version.apk.sha256" -> sums = a.getString("browser_download_url")
            }
        }
        val a = apk ?: return null
        val digest = a.optString("digest").takeIf { it.startsWith("sha256:") }?.removePrefix("sha256:")
        return Release(version, json.optString("body"), a.getLong("size"), a.getString("browser_download_url"), digest, sums)
    }

    fun allowed(context: Context): Boolean = context.packageManager.canRequestPackageInstalls()

    fun openSettings(context: Context) {
        try {
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        } catch (_: ActivityNotFoundException) {
            // Kein passender Einstellungsdialog vorhanden.
        }
    }

    /** Laden, prüfen, an Android übergeben. Läuft im Hintergrund. */
    fun install(context: Context, progress: (Int) -> Unit) {
        val r = latest ?: fetch() ?: throw Failed("offline")
        if (r.size !in 1..MAX_BYTES) throw Failed("checksum")
        if (context.cacheDir.usableSpace < r.size * 3) throw Failed("storage")
        val expected = r.digest ?: r.digestUrl?.let { u -> open(u).use { it.bufferedReader().readText().trim().substringBefore(' ') } } ?: throw Failed("checksum")
        val file = File(context.cacheDir, "update.apk")
        try {
            if (!download(r, file, progress).equals(expected, ignoreCase = true)) throw Failed("checksum")
            verify(context, file)
            commit(context, file)
        } finally {
            file.delete()
        }
    }

    private fun download(r: Release, file: File, progress: (Int) -> Unit): String {
        val sha = MessageDigest.getInstance("SHA-256")
        var done = 0L
        var shown = -1
        open(r.url).use { input ->
            file.outputStream().use { out ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    done += n
                    if (done > MAX_BYTES) throw Failed("checksum")
                    sha.update(buffer, 0, n)
                    out.write(buffer, 0, n)
                    val percent = (done * 100 / r.size).toInt().coerceAtMost(100)
                    if (percent != shown) {
                        shown = percent
                        progress(percent)
                    }
                }
            }
        }
        return sha.digest().joinToString("") { "%02x".format(it) }
    }

    @Suppress("DEPRECATION")
    private fun verify(context: Context, file: File) {
        val flag = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val pm = context.packageManager
        val new = pm.getPackageArchiveInfo(file.path, flag) ?: throw Failed("checksum")
        val old = pm.getPackageInfo(context.packageName, flag)
        if (new.packageName != context.packageName || code(new) <= code(old)) throw Failed("checksum")
        // Android prüft das beim Installieren noch einmal; hier gibt es dafür eine verständliche Meldung.
        if (signers(new).intersect(signers(old)).isEmpty()) throw Failed("signature")
    }

    @Suppress("DEPRECATION")
    private fun code(p: PackageInfo): Long = if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else p.versionCode.toLong()

    @Suppress("DEPRECATION")
    private fun signers(p: PackageInfo): Set<String> {
        val all = if (Build.VERSION.SDK_INT >= 28) {
            p.signingInfo?.let { if (it.hasMultipleSigners()) it.apkContentsSigners else it.signingCertificateHistory }
        } else {
            p.signatures
        }
        return all?.mapNotNull { it?.toCharsString() }?.toSet().orEmpty()
    }

    private fun commit(context: Context, file: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        params.setSize(file.length())
        params.setInstallReason(PackageManager.INSTALL_REASON_USER)
        // Android fragt vor jedem Update nach. Stille Updates stuft Play Protect als schädlich ein.
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("schlummr.apk", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            // Android ergänzt den Intent um das Ergebnis, daher muss er veränderbar sein. Er geht nur an den eigenen Empfänger.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val intent = Intent(context, InstallReceiver::class.java).setPackage(context.packageName)
            session.commit(PendingIntent.getBroadcast(context, id, intent, flags).intentSender)
        }
    }

    /** Folgt Umleitungen nur innerhalb von GitHub. */
    private fun open(address: String): java.io.InputStream {
        var url = URL(address)
        repeat(5) {
            if (!trusted(url)) throw IOException("host")
            val con = url.openConnection() as HttpURLConnection
            con.connectTimeout = 10_000
            con.readTimeout = 30_000
            con.instanceFollowRedirects = false
            con.setRequestProperty("User-Agent", "schlummr/${BuildConfig.VERSION_NAME}")
            con.setRequestProperty("Accept", if (url.host == "api.github.com") "application/vnd.github+json" else "*/*")
            when (con.responseCode) {
                200 -> return con.inputStream
                301, 302, 303, 307, 308 -> {
                    url = URL(url, con.getHeaderField("Location") ?: throw IOException("redirect"))
                    con.disconnect()
                }
                else -> {
                    con.disconnect()
                    throw IOException("status")
                }
            }
        }
        throw IOException("redirect")
    }

    private fun trusted(url: URL): Boolean {
        val host = url.host.lowercase()
        if (url.protocol == "https" && (host == "api.github.com" || host == "github.com" || host.endsWith(".githubusercontent.com"))) return true
        // Gerätetest in der CI: Debug-Builds dürfen einen nachgebildeten Server fragen.
        return BuildConfig.DEBUG && host == URL(BuildConfig.UPDATE_API).host
    }
}

/** Antwort von Android: Rückfrage anzeigen oder Fehler melden. Nach Erfolg startet Android die App neu. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = if (Build.VERSION.SDK_INT >= 33) {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                } else {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT)
                }
                if (confirm != null) context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            PackageInstaller.STATUS_FAILURE_ABORTED -> fail("aborted")
            PackageInstaller.STATUS_FAILURE_STORAGE -> fail("storage")
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> fail("signature")
            else -> fail("failed")
        }
    }

    private fun fail(reason: String) = MainActivity.runJs("window.__schlummr.onUpdateFailed(${JSONObject.quote(reason)})")
}
