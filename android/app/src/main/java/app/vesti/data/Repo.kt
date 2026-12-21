package app.vesti.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Reads the encrypted site (same files the web app uses) and keeps what the car needs on the phone. */
class Repo(private val ctx: Context) {
    companion object {
        const val BASE = "https://alecfleurs.github.io/vesti/"
        private const val INDEX_TTL = 3 * 60_000L
    }

    private val prefs = ctx.getSharedPreferences("vesti", Context.MODE_PRIVATE)
    private val dozaDir = File(ctx.filesDir, "doza").apply { mkdirs() }
    private val artDir = File(ctx.cacheDir, "articles").apply { mkdirs() }
    private val lock = Mutex()

    var password: String?
        get() = prefs.getString("password", null)
        private set(v) = prefs.edit().putString("password", v).apply()

    val loggedIn get() = password != null

    @Volatile private var key: Pair<String, ByteArray>? = null
    @Volatile private var news: News? = null
    @Volatile private var newsAt = 0L

    // ---------- network ----------
    private fun fetch(path: String, fresh: Boolean = true): ByteArray {
        val url = URL(BASE + path + if (fresh) "?t=${System.currentTimeMillis() / 60_000}" else "")
        val c = url.openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 60_000
        c.setRequestProperty("Cache-Control", "no-cache")
        try {
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode} ($path)")
            return c.inputStream.use { it.readBytes() }
        } finally {
            c.disconnect()
        }
    }

    data class Meta(val salt: String, val iter: Int, val generated: Long, val bulletin: BulletinInfo?)
    data class BulletinInfo(val id: String, val date: String, val minutes: Int, val audio: Boolean)

    suspend fun meta(): Meta = withContext(Dispatchers.IO) {
        val j = JSONObject(String(fetch("data/meta.json"), Charsets.UTF_8))
        val b = j.optJSONObject("bulletin")
        Meta(
            j.getString("salt"), j.optInt("iter", 250000), j.optLong("generated"),
            if (b != null && b.optString("id").isNotEmpty()) BulletinInfo(b.getString("id"), b.optString("date"), b.optInt("minutes"), b.optBoolean("audio")) else null,
        )
    }

    private fun keyFor(meta: Meta, pw: String = password ?: throw IOException("Nisi prijavljen")): ByteArray {
        key?.let { (salt, k) -> if (salt == meta.salt) return k }
        val k = Crypto.deriveKey(pw, meta.salt, meta.iter)
        key = meta.salt to k
        return k
    }

    /** Checks the password against the real index; saves it only if it opens. */
    suspend fun login(input: String): String? = withContext(Dispatchers.IO) {
        val pw = input.trim().let { s -> Regex("#k=([^&\\s]+)").find(s)?.groupValues?.get(1)?.let { java.net.URLDecoder.decode(it, "UTF-8") } ?: s }
        if (pw.isEmpty()) return@withContext "Unesi lozinku ili link"
        try {
            val meta = meta()
            key = null
            val k = keyFor(meta, pw)
            val json = Crypto.decryptJson(k, fetch("data/index.bin"))
            password = pw
            news = News.parse(JSONObject(json))
            newsAt = System.currentTimeMillis()
            null
        } catch (e: javax.crypto.AEADBadTagException) {
            key = null
            "Pogrešna lozinka"
        } catch (e: Exception) {
            key = null
            "Nema veze sa serverom (${e.message})"
        }
    }

    fun logout() {
        prefs.edit().clear().apply()
        key = null
        news = null
        dozaDir.listFiles()?.forEach { it.delete() }
    }

    // ---------- news ----------
    suspend fun news(force: Boolean = false): News = lock.withLock {
        withContext(Dispatchers.IO) {
            val cached = news
            if (!force && cached != null && System.currentTimeMillis() - newsAt < INDEX_TTL) return@withContext cached
            val file = File(ctx.filesDir, "index.bin")
            try {
                val meta = meta()
                val bin = fetch("data/index.bin")
                val n = News.parse(JSONObject(Crypto.decryptJson(keyFor(meta), bin)))
                file.writeBytes(bin)
                prefs.edit().putString("indexSalt", meta.salt).putInt("indexIter", meta.iter).apply()
                news = n
                newsAt = System.currentTimeMillis()
                n
            } catch (e: Exception) {
                // Offline (garage, tunnel): last downloaded index.
                cached ?: run {
                    val salt = prefs.getString("indexSalt", null) ?: throw e
                    val k = keyFor(Meta(salt, prefs.getInt("indexIter", 250000), 0, null))
                    News.parse(JSONObject(Crypto.decryptJson(k, file.readBytes()))).also { news = it }
                }
            }
        }
    }

    fun cachedNews(): News? = news

    data class Article(val title: String, val byline: String, val paragraphs: List<String>)

    suspend fun article(itemId: String): Article? = withContext(Dispatchers.IO) {
        val n = news() // also makes sure the key is ready
        val item = n.items[itemId] ?: return@withContext null
        val title = Text.lat(item.t)
        if (!item.x) return@withContext Article(title, "", listOf(Text.lat(item.l)).filter { it.isNotBlank() })
        val file = File(artDir, "$itemId.bin")
        val bin = if (file.exists()) file.readBytes() else fetch("data/a/$itemId.bin", fresh = false).also { file.writeBytes(it) }
        val salt = prefs.getString("indexSalt", null) ?: return@withContext null
        val j = JSONObject(Crypto.decryptJson(keyFor(Meta(salt, prefs.getInt("indexIter", 250000), 0, null)), bin))
        Article(title, Text.lat(j.optString("byline")), Text.paragraphs(j.optString("html")).map { Text.lat(it) })
    }

    // ---------- Jutarnja doza ----------
    data class Segment(val label: String, val startMs: Long)
    data class Doza(val id: String, val date: String, val minutes: Int, val audio: File?, val segments: List<Segment>)

    /** The latest downloaded bulletin, without touching the network. */
    fun localDoza(): Doza? {
        val id = prefs.getString("dozaId", null) ?: return null
        val script = File(dozaDir, "$id.json")
        if (!script.exists()) return null
        val j = JSONObject(script.readText())
        val segs = j.optJSONArray("segments")
        val list = (0 until (segs?.length() ?: 0)).map { i ->
            val s = segs!!.getJSONObject(i)
            // start is a share of the whole audio (the server's MP3 is constant bitrate).
            Segment(Text.lat(s.optString("label").ifBlank { "Deo ${i + 1}" }), (s.optDouble("start", 0.0) * durationMs(id)).toLong())
        }
        val mp3 = File(dozaDir, "$id.mp3")
        return Doza(id, j.optString("date"), prefs.getInt("dozaMinutes", 0), mp3.takeIf { it.exists() }, list)
    }

    private fun durationMs(id: String): Long {
        prefs.getLong("dozaDur:$id", 0).takeIf { it > 0 }?.let { return it }
        val mp3 = File(dozaDir, "$id.mp3")
        if (!mp3.exists()) return 0
        val ms = try {
            android.media.MediaMetadataRetriever().run {
                setDataSource(mp3.path)
                val d = extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
                release()
                d
            }
        } catch (e: Exception) { null } ?: (mp3.length() / 6) // 48 kbit/s
        prefs.edit().putLong("dozaDur:$id", ms).apply()
        return ms
    }

    /** Downloads today's bulletin if the site has a newer one. Returns the local one either way. */
    suspend fun syncDoza(): Doza? = lock.withLock {
        withContext(Dispatchers.IO) {
            if (!loggedIn) return@withContext null
            val meta = meta()
            val b = meta.bulletin ?: return@withContext localDoza()
            val have = localDoza()
            if (have != null && have.id == b.id && (have.audio != null || !b.audio)) return@withContext have
            val k = keyFor(meta)
            val script = Crypto.decryptJson(k, fetch("data/bulletin/${b.id}.bin", fresh = false))
            if (b.audio) File(dozaDir, "${b.id}.mp3.part").let { part ->
                part.writeBytes(Crypto.decrypt(k, fetch("data/bulletin/${b.id}.audio.bin", fresh = false)))
                part.renameTo(File(dozaDir, "${b.id}.mp3"))
            }
            File(dozaDir, "${b.id}.json").writeText(script)
            prefs.edit().putString("dozaId", b.id).putInt("dozaMinutes", b.minutes).apply()
            dozaDir.listFiles()?.filter { !it.name.startsWith(b.id + ".") }?.forEach { it.delete() }
            localDoza()
        }
    }

    // Where the listener stopped (doza id, segment, position), to resume in the car.
    fun savePosition(id: String, index: Int, posMs: Long) =
        prefs.edit().putString("posId", id).putInt("posIndex", index).putLong("posMs", posMs).apply()

    fun position(id: String): Pair<Int, Long>? =
        if (prefs.getString("posId", null) == id) prefs.getInt("posIndex", 0) to prefs.getLong("posMs", 0) else null
}
