package app.vesti.car

import android.content.ComponentName
import android.content.Intent
import androidx.car.app.CarAppService
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.model.Action
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.LongMessageTemplate
import androidx.car.app.model.MessageTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import androidx.car.app.validation.HostValidator
import androidx.car.app.versioning.CarAppApiLevels
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.MediaItem
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.vesti.VestiApp
import app.vesti.data.News
import app.vesti.play.VestiService
import kotlinx.coroutines.launch

/**
 * Android Auto reading screens (template app): Pregled dana and Najnovije as lists, a story's full text while
 * parked (Android Auto hides long text while the car moves), and "Slušaj" to hear it through the media app.
 */
class VestiCarService : CarAppService() {
    // Sideloaded personal app: accept any Android Auto host.
    override fun createHostValidator(): HostValidator = HostValidator.ALLOW_ALL_HOSTS_VALIDATOR

    override fun onCreateSession(): Session = object : Session() {
        override fun onCreateScreen(intent: Intent): Screen = HomeScreen(carContext)
    }
}

/** Starts playback of a media id in our media app (Jutarnja doza or a story read aloud). One controller, reused. */
private var controller: com.google.common.util.concurrent.ListenableFuture<MediaController>? = null

internal fun play(ctx: CarContext, mediaId: String, toast: String) {
    val app = ctx.applicationContext
    val future = controller ?: MediaController.Builder(app, SessionToken(app, ComponentName(app, VestiService::class.java))).buildAsync().also { controller = it }
    future.addListener({
        runCatching {
            val c = future.get()
            check(c.isConnected) { "veza sa plejerom je prekinuta, pokušaj ponovo" }
            c.setMediaItem(MediaItem.Builder().setMediaId(mediaId).build())
            c.prepare()
            c.play()
        }.onFailure {
            controller = null
            CarToast.makeText(ctx, "Ne mogu da pustim: ${it.message}", CarToast.LENGTH_LONG).show()
        }
    }, ContextCompat.getMainExecutor(app))
    CarToast.makeText(ctx, toast, CarToast.LENGTH_SHORT).show()
}

class HomeScreen(ctx: CarContext) : Screen(ctx) {
    override fun onGetTemplate(): Template {
        val repo = VestiApp.instance.repo
        val list = ItemList.Builder()
        if (!repo.loggedIn) {
            return MessageTemplate.Builder("Otvori aplikaciju Vesti na telefonu i unesi lozinku.").setTitle("Vesti").setHeaderAction(Action.APP_ICON).build()
        }
        list.addItem(Row.Builder().setTitle("Pregled dana").addText("20 najvažnijih vesti").setBrowsable(true)
            .setOnClickListener { screenManager.push(StoriesScreen(carContext, StoriesScreen.Kind.BRIEF)) }.build())
        list.addItem(Row.Builder().setTitle("Najnovije").addText("Po vremenu objave").setBrowsable(true)
            .setOnClickListener { screenManager.push(StoriesScreen(carContext, StoriesScreen.Kind.LATEST)) }.build())
        val d = repo.localDoza()
        list.addItem(Row.Builder().setTitle("Pusti Jutarnju dozu").addText(if (d?.audio != null) "${d.minutes} min · nastavlja gde si stao" else "Još nije spremna")
            .setOnClickListener { play(carContext, "doza:all", "Jutarnja doza") }.build())
        return ListTemplate.Builder().setSingleList(list.build()).setTitle("Vesti").setHeaderAction(Action.APP_ICON).build()
    }
}

class StoriesScreen(ctx: CarContext, private val kind: Kind) : Screen(ctx) {
    enum class Kind(val title: String) { BRIEF("Pregled dana"), LATEST("Najnovije") }

    private var stories: List<News.Story>? = null
    private var error: String? = null

    init {
        lifecycleScope.launch { load(false) }
    }

    private suspend fun load(force: Boolean) {
        try {
            val n = VestiApp.instance.repo.news(force)
            stories = if (kind == Kind.BRIEF) n.briefStories() else n.latest(30)
            error = null
        } catch (e: Exception) {
            error = "Nema veze sa serverom"
        }
        invalidate()
    }

    override fun onGetTemplate(): Template {
        val b = ListTemplate.Builder().setTitle(kind.title).setHeaderAction(Action.BACK)
        val s = stories
        if (s == null && error == null) return b.setLoading(true).build()
        val list = ItemList.Builder().setNoItemsMessage(error ?: "Nema vesti")
        s.orEmpty().forEachIndexed { i, story ->
            list.addItem(Row.Builder().setTitle(story.title).addText(story.line).setBrowsable(true)
                .setOnClickListener { screenManager.push(ArticleScreen(carContext, s!!, i)) }.build())
        }
        return b.setSingleList(list.build()).build()
    }
}

class ArticleScreen(ctx: CarContext, private val stories: List<News.Story>, private val index: Int) : Screen(ctx) {
    private val story = stories[index]
    private var text: String? = null

    init {
        lifecycleScope.launch {
            text = try {
                val a = VestiApp.instance.repo.article(story.itemId)
                listOfNotNull(story.line, a?.byline?.takeIf { it.isNotBlank() }).joinToString(" · ") + "\n\n" +
                    (a?.paragraphs?.takeIf { it.isNotEmpty() }?.joinToString("\n\n") ?: story.summary)
            } catch (e: Exception) {
                story.line + "\n\n" + story.summary + "\n\n(Ceo tekst trenutno nije dostupan.)"
            }
            invalidate()
        }
    }

    override fun onGetTemplate(): Template {
        val listen = Action.Builder().setTitle("Slušaj").setOnClickListener {
            play(carContext, "article:${story.itemId}", "Čitam: ${story.title.take(40)}")
        }.build()
        val next = stories.getOrNull(index + 1)?.let {
            Action.Builder().setTitle("Sledeća").setOnClickListener {
                screenManager.pop()
                screenManager.push(ArticleScreen(carContext, stories, index + 1))
            }.build()
        }
        val body = text ?: "Učitavam…"
        return if (carContext.carAppApiLevel >= CarAppApiLevels.LEVEL_2) {
            // Shown only while parked; while driving Android Auto shows a notice instead of the text.
            LongMessageTemplate.Builder(body).setTitle(story.title.take(120)).setHeaderAction(Action.BACK)
                .addAction(listen).apply { if (next != null) addAction(next) }.build()
        } else {
            MessageTemplate.Builder(body.take(1000)).setTitle(story.title.take(120)).setHeaderAction(Action.BACK)
                .addAction(listen).apply { if (next != null) addAction(next) }.build()
        }
    }
}
