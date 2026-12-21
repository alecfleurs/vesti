package app.vesti.play

import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import app.vesti.R
import app.vesti.VestiApp
import app.vesti.data.News
import app.vesti.data.Repo
import app.vesti.data.Text
import app.vesti.ui.MainActivity
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Android Auto media app: three tabs.
 *  - Jutarnja doza: the morning bulletin as a track list (one track per story), resumes where you stopped.
 *  - Pregled dana / Najnovije: stories read aloud by the phone's voice (headline and summary).
 * Media ids: doza:all, doza:<i>, brief:all, story:<clusterId>, article:<itemId> (full text, from the reading screen).
 */
class VestiService : MediaLibraryService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var player: ExoPlayer
    private lateinit var session: MediaLibrarySession
    private val repo: Repo get() = VestiApp.instance.repo
    private val speaker: Speaker get() = VestiApp.instance.speaker
    private var tail: Job? = null

    override fun onCreate() {
        super.onCreate()
        player = ExoPlayer.Builder(this)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setSeekBackIncrementMs(15_000)
            .setSeekForwardIncrementMs(15_000)
            .build()
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) { if (!isPlaying) savePosition() }
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) { savePosition() }
        })
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        session = MediaLibrarySession.Builder(this, player, Callback()).setSessionActivity(open).build()
        scope.launch { runCatching { repo.syncDoza() } }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady || player.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        savePosition()
        scope.cancel()
        session.release()
        player.release()
        super.onDestroy()
    }

    private fun savePosition() {
        val id = player.currentMediaItem?.mediaId ?: return
        if (!id.startsWith("doza:")) return
        val dozaId = player.currentMediaItem?.mediaMetadata?.extras?.getString("doza") ?: return
        repo.savePosition(dozaId, player.currentMediaItemIndex, player.currentPosition)
    }

    // ---------- browse tree ----------
    private fun folder(id: String, title: String, art: Int) = MediaItem.Builder().setMediaId(id).setMediaMetadata(
        MediaMetadata.Builder().setTitle(title).setIsBrowsable(true).setIsPlayable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
            .setArtworkData(Art.png(this, art), MediaMetadata.PICTURE_TYPE_FRONT_COVER)
            .setExtras(Bundle().apply { putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", 1) })
            .build(),
    ).build()

    private fun playable(id: String, title: String, subtitle: String, art: Int, uri: Uri? = null, extras: Bundle? = null) = MediaItem.Builder()
        .setMediaId(id)
        .apply { if (uri != null) setUri(uri) }
        .setMediaMetadata(
            MediaMetadata.Builder().setTitle(title).setArtist(subtitle).setSubtitle(subtitle)
                .setIsBrowsable(false).setIsPlayable(true)
                .setMediaType(MediaMetadata.MEDIA_TYPE_NEWS)
                .setArtworkData(Art.png(this, art), MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                .apply { if (extras != null) setExtras(extras) }
                .build(),
        ).build()

    private fun note(title: String, subtitle: String, art: Int) = MediaItem.Builder().setMediaId("none").setMediaMetadata(
        MediaMetadata.Builder().setTitle(title).setSubtitle(subtitle).setArtist(subtitle).setIsBrowsable(false).setIsPlayable(false)
            .setArtworkData(Art.png(this, art), MediaMetadata.PICTURE_TYPE_FRONT_COVER).build(),
    ).build()

    private fun dozaDate(d: Repo.Doza) = d.date.split("-").let { if (it.size == 3) "${it[2].trimStart('0')}. ${it[1].trimStart('0')}." else d.date }

    private suspend fun children(parent: String): List<MediaItem> = when (parent) {
        ROOT -> listOf(folder("doza", "Jutarnja doza", R.drawable.art_doza), folder("brief", "Pregled dana", R.drawable.art_news), folder("latest", "Najnovije", R.drawable.art_news))
        "doza" -> {
            val d = runCatching { repo.syncDoza() }.getOrNull() ?: repo.localDoza()
            if (d?.audio == null) listOf(note("Jutarnja doza još nije spremna", "Stiže oko 6:35", R.drawable.art_doza))
            else {
                val resume = repo.position(d.id)
                val head = playable("doza:all", if (resume != null && (resume.first > 0 || resume.second > 10_000)) "Nastavi Jutarnju dozu" else "Pusti Jutarnju dozu",
                    "${dozaDate(d)} · ${d.minutes} min", R.drawable.art_doza)
                listOf(head) + d.segments.mapIndexed { i, s -> playable("doza:$i", s.label, "Jutarnja doza · ${dozaDate(d)}", R.drawable.art_doza) }
            }
        }
        "brief" -> {
            val n = repo.news()
            listOf(playable("brief:all", "Pusti ceo Pregled dana", "${n.briefStories().size} vesti · naslov i sažetak", R.drawable.art_news)) +
                n.briefStories().map { playable("story:${it.clusterId}", it.title, it.line, R.drawable.art_news) }
        }
        "latest" -> repo.news().latest(30).map { playable("story:${it.clusterId}", it.title, it.line, R.drawable.art_news) }
        else -> emptyList()
    }

    // ---------- playback: turn ids into tracks ----------
    private data class Queue(val items: List<MediaItem>, val start: Int, val posMs: Long, val rest: List<News.Story> = emptyList())

    private suspend fun dozaQueue(startAt: Int?): Queue? {
        val d = repo.localDoza()?.takeIf { it.audio != null } ?: runCatching { repo.syncDoza() }.getOrNull()?.takeIf { it.audio != null } ?: return null
        val uri = Uri.fromFile(d.audio)
        val items = d.segments.mapIndexed { i, s ->
            val end = d.segments.getOrNull(i + 1)?.startMs ?: C.TIME_END_OF_SOURCE
            MediaItem.Builder().setMediaId("doza:$i").setUri(uri)
                .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(s.startMs).setEndPositionMs(end).build())
                .setMediaMetadata(
                    MediaMetadata.Builder().setTitle(s.label).setArtist("Jutarnja doza · ${dozaDate(d)}").setAlbumTitle("Jutarnja doza")
                        .setTrackNumber(i + 1).setTotalTrackCount(d.segments.size).setIsPlayable(true).setIsBrowsable(false)
                        .setMediaType(MediaMetadata.MEDIA_TYPE_NEWS)
                        .setArtworkData(Art.png(this, R.drawable.art_doza), MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                        .setExtras(Bundle().apply { putString("doza", d.id) })
                        .build(),
                ).build()
        }
        if (items.isEmpty()) return null
        val saved = repo.position(d.id)
        return when {
            startAt != null -> Queue(items, startAt.coerceIn(0, items.lastIndex), 0)
            saved != null -> Queue(items, saved.first.coerceIn(0, items.lastIndex), (saved.second - 3_000).coerceAtLeast(0))
            else -> Queue(items, 0, 0)
        }
    }

    private suspend fun storyTrack(s: News.Story): MediaItem? {
        val text = "${s.title}. ${s.summary}".trim()
        val file = speaker.render("story-${s.clusterId}-${text.hashCode()}", text) ?: return null
        return playable("story:${s.clusterId}", s.title, s.line, R.drawable.art_news, Uri.fromFile(file))
    }

    private suspend fun articleTracks(itemId: String): List<MediaItem> {
        val a = repo.article(itemId) ?: return emptyList()
        val parts = Text.chunks((listOf(a.title) + a.paragraphs).joinToString("\n\n"))
        return parts.mapIndexedNotNull { i, part ->
            val file = speaker.render("article-$itemId-$i-${part.hashCode()}", part) ?: return@mapIndexedNotNull null
            playable("article:$itemId:$i", a.title, if (parts.size > 1) "Članak · deo ${i + 1} od ${parts.size}" else "Članak", R.drawable.art_news, Uri.fromFile(file))
        }
    }

    private suspend fun resolve(req: MediaItem): Queue? {
        var id = req.mediaId
        val query = req.requestMetadata.searchQuery
        if (id.isEmpty() || query != null) {
            val q = Text.lat(query ?: "").lowercase()
            id = if (q.contains("pregled") || q.contains("vest") && !q.contains("doz")) "brief:all" else "doza:all"
        }
        return when {
            id == "doza:all" -> dozaQueue(null)
            id.startsWith("doza:") -> dozaQueue(id.removePrefix("doza:").toIntOrNull())
            id == "brief:all" -> {
                val list = repo.news().briefStories()
                val first = list.firstOrNull()?.let { storyTrack(it) } ?: return null
                Queue(listOf(first), 0, 0, list.drop(1))
            }
            id.startsWith("story:") -> {
                val n = repo.news()
                val s = n.storyOf(id.removePrefix("story:")) ?: return null
                storyTrack(s)?.let { Queue(listOf(it), 0, 0) }
            }
            id.startsWith("article:") -> articleTracks(id.removePrefix("article:").substringBefore(':')).takeIf { it.isNotEmpty() }?.let { Queue(it, 0, 0) }
            else -> null
        }
    }

    /** Renders the rest of Pregled dana while the first stories play, and appends them. */
    private fun appendLater(rest: List<News.Story>) {
        tail?.cancel()
        if (rest.isEmpty()) return
        tail = scope.launch {
            for (s in rest) {
                val t = withContext(Dispatchers.IO) { storyTrack(s) } ?: continue
                player.addMediaItem(t)
            }
        }
    }

    private inner class Callback : MediaLibrarySession.Callback {
        override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> {
            val root = MediaItem.Builder().setMediaId(ROOT).setMediaMetadata(MediaMetadata.Builder().setTitle("Vesti Auto").setIsBrowsable(true).setIsPlayable(false).build()).build()
            return com.google.common.util.concurrent.Futures.immediateFuture(LibraryResult.ofItem(root, params))
        }

        override fun onGetChildren(
            session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = scope.future {
            val list = try {
                withContext(Dispatchers.IO) { children(parentId) }
            } catch (e: Exception) {
                Log.w("Vesti", "children $parentId", e)
                listOf(note(if (repo.loggedIn) "Nema veze sa serverom" else "Otvori Vesti na telefonu i prijavi se", e.message ?: "", R.drawable.art_news))
            }
            LibraryResult.ofItemList(ImmutableList.copyOf(list), params)
        }

        override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> =
            scope.future {
                val item = withContext(Dispatchers.IO) { listOf("doza", "brief", "latest").firstNotNullOfOrNull { p -> runCatching { children(p) }.getOrNull()?.firstOrNull { it.mediaId == mediaId } } }
                if (item != null) LibraryResult.ofItem(item, null) else LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
            }

        override fun onSetMediaItems(
            mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> = scope.future {
            val req = mediaItems.firstOrNull()
            val q = if (req != null && req.localConfiguration == null) withContext(Dispatchers.IO) { resolve(req) } else null
            if (q == null) {
                MediaSession.MediaItemsWithStartPosition(mediaItems.filter { it.localConfiguration != null }, startIndex.coerceAtLeast(0), startPositionMs)
            } else {
                appendLater(q.rest)
                MediaSession.MediaItemsWithStartPosition(q.items, q.start, q.posMs)
            }
        }

        override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
            scope.future {
                val out = mutableListOf<MediaItem>()
                for (m in mediaItems) {
                    if (m.localConfiguration != null) out += m
                    else withContext(Dispatchers.IO) { resolve(m) }?.let { out += it.items }
                }
                out
            }
    }

    companion object {
        const val ROOT = "root"
    }
}
