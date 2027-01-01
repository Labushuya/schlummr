package io.github.labushuya.schlummr

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream
import java.io.IOException
import kotlin.math.roundToInt

/** Liefert ausschließlich Dateien aus assets/web; alles andere ist gesperrt. */
open class AssetClient(private val context: Context) : WebViewClient() {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
        val url = request.url
        val path = url.path.orEmpty().trimStart('/').ifEmpty { "index.html" }
        if (url.host == HOST && !path.contains("..")) {
            try {
                val mime = MIME[path.substringAfterLast('.')] ?: "application/octet-stream"
                val text = mime.startsWith("text/")
                return WebResourceResponse(mime, if (text) "utf-8" else null, context.assets.open("web/$path"))
            } catch (_: IOException) {
                // gibt es nicht
            }
        }
        return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = request.url.host != HOST

    companion object {
        const val HOST = "appassets.androidplatform.net"
        private val MIME = mapOf(
            "html" to "text/html",
            "js" to "text/javascript",
            "css" to "text/css",
            "txt" to "text/plain",
            "woff2" to "font/woff2",
            "webp" to "image/webp",
            "svg" to "image/svg+xml",
        )

        /** Schriftgröße aus den Android-Einstellungen in Prozent. Darüber wird die Bedienung unübersichtlich. */
        fun textZoom(config: Configuration): Int = (config.fontScale * 100).roundToInt().coerceIn(85, 160)

        @SuppressLint("SetJavaScriptEnabled")
        fun harden(web: WebView) = web.settings.run {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportZoom(false)
        }
    }
}
