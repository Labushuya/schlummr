package io.github.labushuya.schlummr

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.lang.ref.WeakReference
import kotlin.math.roundToInt

/** Zeigt die Oberfläche aus assets/web. Inhalte von außen werden nie geladen. */
class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var bridge: Bridge
    private var uiReady = false
    private var pendingShortcut: String? = null
    private var insets = "0,0,0,0"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = WeakReference(this)

        root = FrameLayout(this)
        web = WebView(this)
        bridge = Bridge(this)
        web.setBackgroundColor(getColor(R.color.background))
        root.setBackgroundColor(getColor(R.color.background))
        web.overScrollMode = View.OVER_SCROLL_NEVER
        web.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportZoom(false)
        }
        web.webChromeClient = WebChromeClient()
        web.webViewClient = AssetClient()
        web.addJavascriptInterface(bridge, "SchlummrNative")
        root.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        setContentView(root)
        setUpInsets()

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        }
        if (savedInstanceState == null) takeShortcut(intent)
        web.loadUrl("https://$HOST/index.html")
    }

    /** Ab Android 11 zeichnet die App bis an den Rand; die Oberfläche bekommt die Abstände als CSS-Werte. */
    private fun setUpInsets() {
        if (Build.VERSION.SDK_INT < 30) return
        window.setDecorFitsSystemWindows(false)
        window.isNavigationBarContrastEnforced = false
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        root.setOnApplyWindowInsetsListener { _, all ->
            val bars = all.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val keyboard = all.getInsets(WindowInsets.Type.ime()).bottom
            val typing = keyboard > bars.bottom
            root.setPadding(0, 0, 0, if (typing) keyboard else 0)
            val d = resources.displayMetrics.density
            insets = listOf(bars.top, if (typing) 0 else bars.bottom, bars.left, bars.right).joinToString(",") { (it / d).roundToInt().toString() }
            if (uiReady) js("window.__schlummr.onInsets($insets)")
            WindowInsets.CONSUMED
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        takeShortcut(intent)
        deliverShortcut()
    }

    private fun takeShortcut(intent: Intent?) {
        if (intent?.action != ACTION_SHORTCUT) return
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        pendingShortcut = intent.getStringExtra("what")?.takeIf { it in SHORTCUTS }
    }

    private fun deliverShortcut() {
        val what = pendingShortcut ?: return
        if (!uiReady) return
        pendingShortcut = null
        js("window.__schlummr.onShortcut(${JSONObject.quote(what)})")
    }

    /** Die Oberfläche steht. */
    fun onUiReady() {
        uiReady = true
        js("window.__schlummr.onInsets($insets)")
        deliverShortcut()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        // Rechte könnten sich in den Einstellungen geändert haben.
        Live.refresh(this)
        Live.clearUpdated(this)
        if (uiReady) js("window.__schlummr.onResume()")
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        if (current?.get() === this) current = null
        bridge.close()
        root.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (uiReady) js("window.__schlummr.onSystemDark(${isDark(newConfig)})")
    }

    fun isDark(config: Configuration = resources.configuration): Boolean =
        config.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    // Ab Android 13 übernimmt der OnBackInvokedCallback aus onCreate, hier geht es nur um ältere Versionen.
    @SuppressLint("GestureBackNavigation")
    @Deprecated("Nur für Android 12 und älter")
    override fun onBackPressed() = back()

    private fun back() {
        if (!uiReady) {
            moveTaskToBack(true)
            return
        }
        web.evaluateJavascript("window.__schlummr.onBack()") { handled -> if (handled != "true") moveTaskToBack(true) }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        bridge.onFileResult(requestCode, if (resultCode == RESULT_OK) data?.data else null)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) Live.refresh(this)
        if (uiReady) js("window.__schlummr.onResume()")
    }

    /** Farbe der Systemleisten an die Darstellung anpassen. */
    fun setBars(dark: Boolean, color: Int) {
        root.setBackgroundColor(color)
        web.setBackgroundColor(color)
        window.decorView.setBackgroundColor(color)
        if (Build.VERSION.SDK_INT >= 30) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = if (dark) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            @Suppress("DEPRECATION")
            window.statusBarColor = color
            @Suppress("DEPRECATION")
            window.navigationBarColor = color
        }
    }

    fun js(code: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(code, null) }

    /** Liefert ausschließlich Dateien aus assets/web; alles andere ist gesperrt. */
    private inner class AssetClient : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val url = request.url
            val path = url.path.orEmpty().trimStart('/').ifEmpty { "index.html" }
            if (url.host == HOST && !path.contains("..")) {
                try {
                    val mime = MIME[path.substringAfterLast('.')] ?: "application/octet-stream"
                    val text = mime.startsWith("text/")
                    return WebResourceResponse(mime, if (text) "utf-8" else null, assets.open("web/$path"))
                } catch (_: IOException) {
                    // gibt es nicht
                }
            }
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = request.url.host != HOST

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            uiReady = false
        }

        // Android räumt den Anzeigeprozess bei Speichermangel weg: Oberfläche neu aufbauen, Daten liegen in der Datenbank.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            uiReady = false
            recreate()
            return true
        }
    }

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ACTION_SHORTCUT = "io.github.labushuya.schlummr.SHORTCUT"
        private val SHORTCUTS = setOf("sleep", "feed", "diaper")
        private val MIME = mapOf(
            "html" to "text/html",
            "js" to "text/javascript",
            "css" to "text/css",
            "txt" to "text/plain",
            "woff2" to "font/woff2",
            "svg" to "image/svg+xml",
        )
        private var current: WeakReference<MainActivity>? = null

        /** Änderungen aus Benachrichtigungen an die offene Oberfläche geben. */
        fun notifyRecords(records: JSONArray) {
            val a = current?.get() ?: return
            if (a.uiReady) a.js("window.__schlummr.onRecords($records)")
        }

        fun runJs(code: String) {
            val a = current?.get() ?: return
            if (a.uiReady) a.js(code)
        }

        fun https(url: String): Uri? = Uri.parse(url).takeIf { it.scheme == "https" }
    }
}
