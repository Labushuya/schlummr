package io.github.labushuya.schlummr

import android.content.Context
import org.json.JSONObject

/** Play-Store-Variante: Updates kommen vom Store, die App bringt dafür nichts mit. */
object Updater {
    const val SUPPORTED = false

    class Failed(reason: String) : Exception(reason)

    fun check(): JSONObject? = null

    fun allowed(@Suppress("UNUSED_PARAMETER") context: Context): Boolean = false

    fun openSettings(@Suppress("UNUSED_PARAMETER") context: Context) = Unit

    fun install(@Suppress("UNUSED_PARAMETER") context: Context, @Suppress("UNUSED_PARAMETER") progress: (Int) -> Unit): Unit = throw Failed("failed")
}
