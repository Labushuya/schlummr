package io.github.labushuya.schlummr

import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.zip.DataFormatException
import java.util.zip.Deflater
import java.util.zip.Inflater
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.experimental.xor

/**
 * Verschlüsselung zwischen App und Abgleich-Server. Aufbau und Begründung: sync-server/server.py, Klasse Seal.
 * Reine Funktionen, damit sie sich ohne Gerät testen lassen. Alle drei Fassungen prüft web-tests/seal.json
 */
class Seal(token: String, way: String) {
    private val enc: ByteArray
    private val mac: ByteArray

    init {
        val root = token.toByteArray()
        enc = hmac("HmacSHA256", root, "schlummr/1/$way-enc".toByteArray())
        mac = hmac("HmacSHA256", root, "schlummr/1/$way-mac".toByteArray())
    }

    /** @param about Bezug: bei Antworten der Zufallswert der Anfrage */
    fun seal(about: ByteArray, plain: ByteArray): ByteArray {
        val nonce = ByteArray(16).also { SecureRandom().nextBytes(it) }
        val body = xor(nonce, deflate(plain))
        return nonce + body + hmac("HmacSHA256", mac, about + nonce + body)
    }

    /** Klartext oder null, wenn der Schlüssel nicht passt. */
    fun open(about: ByteArray, data: ByteArray): ByteArray? {
        if (data.size < 48) return null
        val nonce = data.copyOfRange(0, 16)
        val body = data.copyOfRange(16, data.size - 32)
        val tag = data.copyOfRange(data.size - 32, data.size)
        if (!MessageDigest.isEqual(tag, hmac("HmacSHA256", mac, about + nonce + body))) return null
        return inflate(xor(nonce, body))
    }

    private fun xor(nonce: ByteArray, data: ByteArray): ByteArray {
        val out = data.copyOf()
        val gen = Mac.getInstance("HmacSHA512").apply { init(SecretKeySpec(enc, "HmacSHA512")) }
        val count = ByteArray(8)
        var block = 0L
        var at = 0
        while (at < out.size) {
            for (i in 0 until 8) count[i] = (block ushr (56 - 8 * i)).toByte()
            gen.update(nonce)
            val stream = gen.doFinal(count)
            for (i in 0 until minOf(64, out.size - at)) out[at + i] = out[at + i] xor stream[i]
            at += 64
            block++
        }
        return out
    }

    companion object {
        val NONE = ByteArray(16)
        private const val MAX_PLAIN = 64 * 1024 * 1024

        private fun hmac(kind: String, key: ByteArray, data: ByteArray): ByteArray =
            Mac.getInstance(kind).apply { init(SecretKeySpec(key, kind)) }.doFinal(data)

        private fun deflate(data: ByteArray): ByteArray {
            val z = Deflater()
            try {
                z.setInput(data)
                z.finish()
                val out = ByteArrayOutputStream(data.size / 3 + 64)
                val buffer = ByteArray(16 * 1024)
                while (!z.finished()) out.write(buffer, 0, z.deflate(buffer))
                return out.toByteArray()
            } finally {
                z.end()
            }
        }

        private fun inflate(data: ByteArray): ByteArray? {
            val z = Inflater()
            try {
                z.setInput(data)
                val out = ByteArrayOutputStream(data.size * 4)
                val buffer = ByteArray(16 * 1024)
                while (!z.finished()) {
                    val n = z.inflate(buffer)
                    // Endet der Text genau mit dem Puffer, kommt am Schluss noch einmal nichts
                    if (n == 0 && !z.finished()) return null
                    out.write(buffer, 0, n)
                    if (out.size() > MAX_PLAIN) return null
                }
                return out.toByteArray()
            } catch (_: DataFormatException) {
                return null
            } finally {
                z.end()
            }
        }
    }
}
