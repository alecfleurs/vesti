package app.vesti.play

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * The phone's own voice (Google speech services, Serbian), rendered to WAV files so the media player can
 * play stories in the car like any other track (pause, skip, steering wheel buttons).
 */
class Speaker(private val ctx: Context) {
    private val dir = File(ctx.cacheDir, "speech").apply { mkdirs() }
    private val mutex = Mutex()
    private var tts: TextToSpeech? = null
    private val waiting = ConcurrentHashMap<String, CompletableDeferred<Boolean>>()
    var language: String = "?"
        private set

    private suspend fun engine(): TextToSpeech? {
        tts?.let { return it }
        val ready = CompletableDeferred<Int>()
        // Google's engine has a Serbian voice; Samsung's own engine does not. Use Google's when installed.
        val google = "com.google.android.tts"
        val hasGoogle = runCatching { ctx.packageManager.getPackageInfo(google, 0) }.isSuccess
        val t = if (hasGoogle) TextToSpeech(ctx.applicationContext, { ready.complete(it) }, google) else TextToSpeech(ctx.applicationContext) { ready.complete(it) }
        if (withTimeoutOrNull(10_000) { ready.await() } != TextToSpeech.SUCCESS) {
            t.shutdown()
            return null
        }
        // Serbian first; Croatian and Bosnian voices read Serbian Latin well if Serbian is missing.
        val pick = listOf(Locale("sr", "RS"), Locale("sr"), Locale("hr", "HR"), Locale("bs", "BA"))
            .firstOrNull { t.isLanguageAvailable(it) >= TextToSpeech.LANG_AVAILABLE }
        if (pick != null) t.language = pick
        language = (pick?.toLanguageTag() ?: t.voice?.locale?.toLanguageTag() ?: "?") + if (hasGoogle) " (Google)" else ""
        Log.i("Vesti", "speech language $language")
        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) {}
            override fun onDone(id: String) { waiting.remove(id)?.complete(true) }
            @Deprecated("Deprecated in Java")
            override fun onError(id: String) { waiting.remove(id)?.complete(false) }
            override fun onError(id: String, code: Int) { waiting.remove(id)?.complete(false) }
        })
        tts = t
        return t
    }

    /** Renders [text] once; the same text later comes from the cache. */
    suspend fun render(key: String, text: String): File? = mutex.withLock {
        val file = File(dir, key.replace(Regex("[^\\w.-]"), "_") + ".wav")
        if (file.exists() && file.length() > 1000) return file
        val t = engine() ?: return null
        val part = File(dir, file.name + ".part")
        val done = CompletableDeferred<Boolean>()
        waiting[key] = done
        val r = t.synthesizeToFile(text, Bundle(), part, key)
        if (r != TextToSpeech.SUCCESS) {
            waiting.remove(key)
            return null
        }
        val ok = withTimeoutOrNull(120_000) { done.await() } == true
        if (!ok || part.length() < 1000) {
            part.delete()
            return null
        }
        part.renameTo(file)
        trim()
        file
    }

    private fun trim() {
        val files = dir.listFiles()?.sortedBy { it.lastModified() } ?: return
        var total = files.sumOf { it.length() }
        for (f in files) {
            if (total < 150L * 1024 * 1024) break
            total -= f.length()
            f.delete()
        }
    }
}
