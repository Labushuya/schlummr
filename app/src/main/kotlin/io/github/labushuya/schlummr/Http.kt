package io.github.labushuya.schlummr

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/** Anfragen an den eigenen Abgleich-Server. */
object Http {
    private const val MAX_BYTES = 40 * 1024 * 1024

    /** Unter der Adresse antwortet jemand, der den Zugangsschlüssel nicht kennt. */
    class Foreign : IOException("foreign")

    /** Verschlüsselte Anfrage: Der Zugangsschlüssel verlässt das Handy nicht. Status und Antworttext. */
    fun sealed(url: String, token: String, body: String): Pair<Int, String> {
        val data = Seal(token, "c2s").seal(Seal.NONE, body.toByteArray())
        val (status, answer) = send(url, "application/octet-stream", null, data)
        if (status != 200) return status to ""
        return status to String(Seal(token, "s2c").open(data.copyOfRange(0, 16), answer) ?: throw Foreign())
    }

    /** Unverschlüsselt, nur für Server vor 0.5.0. */
    fun plain(url: String, token: String, body: String): Pair<Int, String> {
        val (status, answer) = send(url, "application/json; charset=utf-8", token, body.toByteArray())
        return status to String(answer)
    }

    private fun send(url: String, type: String, token: String?, body: ByteArray): Pair<Int, ByteArray> {
        val target = URL(url)
        if (target.protocol != "http" && target.protocol != "https") throw IOException("protocol")
        val con = (target.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 6_000
            readTimeout = 20_000
            doOutput = true
            useCaches = false
            // Einer Umleitung folgen hieße, den Schlüssel womöglich woanders abzugeben.
            instanceFollowRedirects = false
            setFixedLengthStreamingMode(body.size)
            setRequestProperty("Content-Type", type)
            // Android hielte die Verbindung fünf Minuten vor, der Server beendet sie nach zwanzig Sekunden. Geht das im schlafenden
            // WLAN unter, liefe die nächste Anfrage ins Leere. Also jedes Mal eine neue.
            setRequestProperty("Connection", "close")
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
        }
        try {
            con.outputStream.use { it.write(body) }
            val status = con.responseCode
            return status to if (status == 200) con.inputStream.use { readBytes(it) } else ByteArray(0)
        } finally {
            con.disconnect()
        }
    }

    private fun readBytes(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            out.write(buffer, 0, n)
            if (out.size() > MAX_BYTES) throw IOException("too large")
        }
        return out.toByteArray()
    }

    fun readLimited(input: InputStream): String = String(readBytes(input))
}
