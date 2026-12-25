package io.github.labushuya.schlummr

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/** Anfragen an den eigenen Abgleich-Server. */
object Http {
    private const val MAX_BYTES = 40 * 1024 * 1024

    /** Status und Antworttext. */
    fun post(url: String, token: String, body: String): Pair<Int, String> {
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
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("Authorization", "Bearer $token")
        }
        try {
            con.outputStream.use { it.write(body.toByteArray()) }
            val status = con.responseCode
            return status to if (status == 200) con.inputStream.use { readLimited(it) } else ""
        } finally {
            con.disconnect()
        }
    }

    fun readLimited(input: InputStream): String {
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
}
