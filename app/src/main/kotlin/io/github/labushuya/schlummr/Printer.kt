package io.github.labushuya.schlummr

import android.app.Activity
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/** Druckt den Bericht aus js/report.js über den Druckdialog von Android. Dort geht auch „Als PDF speichern“. */
object Printer {
    /** Bis der Druckdialog fertig ist, darf die WebView nicht weggeräumt werden. */
    private var web: WebView? = null

    /** Nur auf dem Hauptthread. @param done Fehlertext oder null */
    fun print(activity: Activity, title: String, html: String, done: (String?) -> Unit) {
        val page = WebView(activity)
        // Der Bericht ist fertiges HTML: kein JavaScript, kein Netz, keine Dateien
        page.settings.run {
            javaScriptEnabled = false
            blockNetworkLoads = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
        }
        page.webViewClient = object : WebViewClient() {
            private var started = false

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun onPageFinished(view: WebView, url: String?) {
                if (started) return
                started = true
                try {
                    val a4 = PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()
                    activity.getSystemService(PrintManager::class.java).print(title, view.createPrintDocumentAdapter(title), a4)
                    done(null)
                } catch (e: RuntimeException) {
                    done(e.javaClass.simpleName)
                }
            }
        }
        web = page
        page.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    fun close() {
        web?.destroy()
        web = null
    }
}
