package io.github.labushuya.schlummr

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/**
 * Ablage der Datensätze als JSON plus ein kleiner Schlüssel-Wert-Speicher.
 * Die Oberfläche hält alles im Speicher; hier geht es nur um Dauerhaftigkeit
 * und darum, dass Benachrichtigungen auch ohne geöffnete App schreiben können.
 */
class Db private constructor(context: Context) : SQLiteOpenHelper(context, "schlummr.db", null, 1) {

    override fun onConfigure(db: SQLiteDatabase) {
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE rec(id TEXT PRIMARY KEY NOT NULL, updated INTEGER NOT NULL, json TEXT NOT NULL)")
        db.execSQL("CREATE TABLE kv(k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    /** {"records":[…],"kv":{…}} */
    @Synchronized
    fun dump(): String {
        val out = StringBuilder("{\"records\":[")
        readableDatabase.rawQuery("SELECT json FROM rec", null).use { c ->
            var first = true
            while (c.moveToNext()) {
                if (!first) out.append(',')
                out.append(c.getString(0))
                first = false
            }
        }
        out.append("],\"kv\":{")
        readableDatabase.rawQuery("SELECT k, v FROM kv", null).use { c ->
            var first = true
            while (c.moveToNext()) {
                if (!first) out.append(',')
                out.append(JSONObject.quote(c.getString(0))).append(':').append(c.getString(1))
                first = false
            }
        }
        return out.append("}}").toString()
    }

    /** Schreibt Datensätze; ein älterer Stand überschreibt nie einen neueren. */
    @Synchronized
    fun put(records: JSONArray) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (i in 0 until records.length()) {
                val r = records.getJSONObject(i)
                val id = r.getString("id")
                val updated = r.getLong("updatedAt")
                val known = db.rawQuery("SELECT updated FROM rec WHERE id=?", arrayOf(id)).use { c ->
                    if (c.moveToFirst()) c.getLong(0) else Long.MIN_VALUE
                }
                if (known > updated) continue
                val v = ContentValues()
                v.put("id", id)
                v.put("updated", updated)
                v.put("json", r.toString())
                db.insertWithOnConflict("rec", null, v, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun get(id: String): JSONObject? =
        readableDatabase.rawQuery("SELECT json FROM rec WHERE id=?", arrayOf(id)).use { c ->
            if (c.moveToFirst()) JSONObject(c.getString(0)) else null
        }

    @Synchronized
    fun setKv(key: String, json: String) {
        val v = ContentValues()
        v.put("k", key)
        v.put("v", json)
        writableDatabase.insertWithOnConflict("kv", null, v, SQLiteDatabase.CONFLICT_REPLACE)
    }

    @Synchronized
    fun getKv(key: String): String? =
        readableDatabase.rawQuery("SELECT v FROM kv WHERE k=?", arrayOf(key)).use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }

    /** Textwert aus dem Schlüssel-Wert-Speicher, sonst leer. */
    fun text(key: String): String = getKv(key)?.let { runCatching { JSONTokener(it).nextValue() as? String }.getOrNull() } ?: ""

    /**
     * Merkt vor, dass dieser Datensatz gesendet werden muss, und welcher Stand vorher gemeinsam war (null: neu).
     * Gegenstück: markDirty in js/store.js
     */
    @Synchronized
    fun markDirty(id: String, before: JSONObject?) {
        if (text("syncUrl").isEmpty()) return
        val list = JSONArray(getKv("dirty") ?: "[]")
        for (i in 0 until list.length()) if (list.getString(i) == id) return
        if (before != null) setKv("base", JSONObject(getKv("base") ?: "{}").put(id, before).toString())
        setKv("dirty", list.put(id).toString())
    }

    /** Alle Datensätze im Format der Sicherung, siehe backup() in js/store.js */
    fun backup(now: Long): String {
        val out = StringBuilder("{\"format\":\"schlummr\",\"version\":1,\"exportedAt\":").append(now).append(",\"settings\":{},\"records\":[")
        readableDatabase.rawQuery("SELECT json FROM rec", null).use { c ->
            while (c.moveToNext()) {
                if (!c.isFirst) out.append(",\n")
                out.append(c.getString(0))
            }
        }
        return out.append("]}").toString()
    }

    companion object {
        @Volatile
        private var instance: Db? = null

        fun get(context: Context): Db = instance ?: synchronized(this) {
            instance ?: Db(context.applicationContext).also { instance = it }
        }
    }
}
