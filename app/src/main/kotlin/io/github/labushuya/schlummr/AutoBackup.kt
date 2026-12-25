package io.github.labushuya.schlummr

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import org.json.JSONObject
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Einmal am Tag eine Sicherung in den Ordner, den ihr dafür ausgewählt habt. Lässt sich in der App wieder einlesen. */
object AutoBackup {
    private const val KEEP = 14
    private const val ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    private val OWN = Regex("""schlummr-auto-\d{4}-\d\d-\d\d\.json""")

    fun enabled(context: Context): Boolean = Db.get(context).text("backupDir").isNotEmpty()

    fun state(context: Context): JSONObject {
        val db = Db.get(context)
        return JSONObject().put("on", enabled(context)).put("name", db.text("backupName")).put("at", db.getKv("backupAt")?.toLongOrNull() ?: 0L).put("error", db.getKv("backupError") == "true")
    }

    fun choose(context: Context, dir: Uri) {
        off(context)
        context.contentResolver.takePersistableUriPermission(dir, ACCESS)
        val db = Db.get(context)
        db.setKv("backupDir", JSONObject.quote(dir.toString()))
        db.setKv("backupName", JSONObject.quote(DocumentsContract.getTreeDocumentId(dir).substringAfterLast(':').substringAfterLast('/')))
        run(context)
    }

    fun off(context: Context) {
        val db = Db.get(context)
        val old = db.text("backupDir")
        if (old.isNotEmpty()) quietly { context.contentResolver.releasePersistableUriPermission(Uri.parse(old), ACCESS) }
        for ((k, v) in listOf("backupDir" to "\"\"", "backupName" to "\"\"", "backupAt" to "0", "backupError" to "false")) db.setKv(k, v)
    }

    fun runIfDue(context: Context) {
        val last = Db.get(context).getKv("backupAt")?.toLongOrNull() ?: 0L
        if (enabled(context) && day(last) != day(System.currentTimeMillis())) run(context)
    }

    /** Schreibt die Sicherung von heute und räumt alte weg. */
    @Synchronized
    fun run(context: Context): Boolean {
        val db = Db.get(context)
        val now = System.currentTimeMillis()
        val ok = try {
            write(context, Uri.parse(db.text("backupDir")), "schlummr-auto-${day(now)}.json", db.backup(now))
            true
        } catch (_: Exception) {
            // Ordner gelöscht, Speicherkarte weg oder Zugriff entzogen: Die Oberfläche weist darauf hin.
            false
        }
        db.setKv("backupError", (!ok).toString())
        if (ok) db.setKv("backupAt", now.toString())
        return ok
    }

    private fun write(context: Context, tree: Uri, name: String, text: String) {
        val resolver = context.contentResolver
        val dir = DocumentsContract.getTreeDocumentId(tree)
        val files = sortedMapOf<String, String>()
        val columns = arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_DOCUMENT_ID)
        resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, dir), columns, null, null, null)?.use { c ->
            while (c.moveToNext()) if (OWN.matches(c.getString(0) ?: "")) files[c.getString(0)] = c.getString(1)
        }
        val target = files[name]?.let { DocumentsContract.buildDocumentUriUsingTree(tree, it) }
            ?: DocumentsContract.createDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, dir), "application/json", name)
            ?: throw IOException("create")
        (resolver.openOutputStream(target, "wt") ?: throw IOException("open")).use { it.write(text.toByteArray()) }
        // Der Name beginnt mit dem Datum, also stehen die ältesten vorn.
        for ((_, id) in files.entries.filter { it.key != name }.dropLast(KEEP - 1)) {
            quietly { DocumentsContract.deleteDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, id)) }
        }
    }

    /** Aufräumen darf scheitern, etwa weil der Ordner schon weg ist. */
    private inline fun quietly(work: () -> Unit) {
        try {
            work()
        } catch (_: Exception) {
            // egal
        }
    }

    private fun day(t: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date(t))
}
