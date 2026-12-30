package io.github.labushuya.schlummr

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

class SealTest {
    private val token = "pruefwert-kein-echter-schluessel"

    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(2 * it, 2 * it + 2).toInt(16).toByte() }

    /** Dieselben Prüfwerte öffnen auch der Server und js/seal.js. */
    @Test
    fun `Oeffnet, was der Server verschluesselt hat`() {
        val all = JSONObject(File("../web-tests/seal.json").readText())
        val cases = all.getJSONArray("cases")
        assertEquals(2, cases.length())
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val open = Seal(all.getString("token"), c.getString("way")).open(hex(c.getString("about")), hex(c.getString("sealed")))
            assertEquals(c.getString("plain"), String(assertNotNullAnd(open)))
        }
    }

    private fun assertNotNullAnd(v: ByteArray?): ByteArray {
        assertNotNull(v)
        return v!!
    }

    @Test
    fun `Hin und zurueck, auch lang und leer`() {
        for (size in listOf(0, 1, 63, 64, 65, 16 * 1024, 32 * 1024, 200_000)) {
            val plain = ByteArray(size) { (it * 31 % 251).toByte() }
            assertArrayEquals(plain, Seal(token, "c2s").open(Seal.NONE, Seal(token, "c2s").seal(Seal.NONE, plain)))
        }
    }

    @Test
    fun `Falscher Schluessel, falsche Richtung, falscher Bezug und veraenderte Daten fallen auf`() {
        val data = Seal(token, "s2c").seal(Seal.NONE, "geheim".toByteArray())
        assertNull(Seal("ein-anderer-schluessel", "s2c").open(Seal.NONE, data))
        assertNull(Seal(token, "c2s").open(Seal.NONE, data))
        assertNull(Seal(token, "s2c").open(ByteArray(16) { 1 }, data))
        for (at in listOf(0, 20, data.size - 1)) assertNull(Seal(token, "s2c").open(Seal.NONE, data.copyOf().also { it[at] = (it[at] + 1).toByte() }))
        assertNull(Seal(token, "s2c").open(Seal.NONE, ByteArray(10)))
    }

    @Test
    fun `Derselbe Text sieht jedes Mal anders aus`() {
        val s = Seal(token, "c2s")
        assertNotEqualsBytes(s.seal(Seal.NONE, ByteArray(8)), s.seal(Seal.NONE, ByteArray(8)))
    }

    private fun assertNotEqualsBytes(a: ByteArray, b: ByteArray) = assertEquals(false, a.contentEquals(b))
}
