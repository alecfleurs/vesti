package app.vesti.ui

import android.Manifest
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.media3.common.MediaItem
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.vesti.BuildConfig
import app.vesti.VestiApp
import app.vesti.data.Repo
import app.vesti.play.VestiService
import kotlinx.coroutines.launch

private val Accent = Color(0xFFE5484D)
private val Ground = Color(0xFF111214)
private val Card = Color(0xFF1B1C20)
private val Muted = Color(0xFF9A9CA3)

/** Phone side of the car app: sign in once, see whether today's Jutarnja doza is on the phone. */
class MainActivity : ComponentActivity() {
    private val notifPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(primary = Accent, background = Ground, surface = Ground)) {
                Surface(Modifier.fillMaxSize(), color = Ground) { Screen() }
            }
        }
    }

    private fun playDoza() {
        val token = SessionToken(this, ComponentName(this, VestiService::class.java))
        val f = MediaController.Builder(this, token).buildAsync()
        f.addListener({
            runCatching {
                val c = f.get()
                c.setMediaItem(MediaItem.Builder().setMediaId("doza:all").build())
                c.prepare()
                c.play()
            }
        }, ContextCompat.getMainExecutor(this))
    }

    @Composable
    private fun Screen() {
        val repo = VestiApp.instance.repo
        var loggedIn by remember { mutableStateOf(repo.loggedIn) }
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Vesti Auto", fontSize = 34.sp, fontWeight = FontWeight.Bold, color = Color.White)
            Text("Dodatak aplikaciji Vesti za Android Auto: Jutarnja doza u vožnji, vesti za čitanje kad stojiš. Vesti na telefonu čitaš u aplikaciji Vesti.", color = Muted, fontSize = 15.sp)
            if (!loggedIn) Login { loggedIn = true } else Home(onLogout = { repo.logout(); loggedIn = false })
            Spacer(Modifier.height(8.dp))
            Text("Verzija ${BuildConfig.VERSION_NAME} · Ideja: Aleksandar Cvetković. Napravili zajedno on i Claude (Anthropic).", color = Muted, fontSize = 12.sp)
        }
    }

    @Composable
    private fun Login(done: () -> Unit) {
        val repo = VestiApp.instance.repo
        val scope = rememberCoroutineScope()
        var input by remember { mutableStateOf("") }
        var busy by remember { mutableStateOf(false) }
        var error by remember { mutableStateOf<String?>(null) }
        Panel {
            Text("Prijava", fontWeight = FontWeight.SemiBold, color = Color.White, fontSize = 18.sp)
            Text("Unesi istu lozinku kao u aplikaciji Vesti, ili nalepi link za deljenje (sa #k=).", color = Muted, fontSize = 14.sp)
            OutlinedTextField(
                value = input, onValueChange = { input = it; error = null }, singleLine = true,
                label = { Text("Lozinka ili link") },
                visualTransformation = if (input.contains("http")) androidx.compose.ui.text.input.VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth(),
            )
            error?.let { Text(it, color = Accent, fontSize = 14.sp) }
            Button(
                enabled = !busy && input.isNotBlank(),
                onClick = {
                    busy = true
                    scope.launch {
                        val e = repo.login(input)
                        busy = false
                        if (e == null) {
                            done()
                            launch { runCatching { repo.syncDoza() } }
                        } else error = e
                    }
                },
            ) { Text(if (busy) "Proveravam… (desetak sekundi)" else "Prijavi se") }
        }
    }

    @Composable
    private fun Home(onLogout: () -> Unit) {
        val repo = VestiApp.instance.repo
        val scope = rememberCoroutineScope()
        var doza by remember { mutableStateOf(repo.localDoza()) }
        var status by remember { mutableStateOf("") }
        var newsLine by remember { mutableStateOf("") }
        suspend fun refresh() {
            status = "Proveravam…"
            status = try {
                doza = repo.syncDoza()
                val n = repo.news(force = true)
                newsLine = "Vesti ažurirane ${app.vesti.data.Text.ago(n.generated)} · Pregled dana: ${n.briefStories().size}"
                ""
            } catch (e: Exception) {
                "Nema veze: ${e.message}"
            }
        }
        LaunchedEffect(Unit) { refresh() }

        Panel {
            Text("Jutarnja doza", fontWeight = FontWeight.SemiBold, color = Color.White, fontSize = 18.sp)
            val d = doza
            Text(
                when {
                    d?.audio != null -> "${dateLabel(d)} · ${d.minutes} min · ${d.segments.size} delova · na telefonu"
                    d != null -> "${dateLabel(d)} · bez zvuka"
                    else -> "Još nije preuzeta. Stiže svako jutro oko 6:35 i sama se preuzima."
                },
                color = Muted, fontSize = 14.sp,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(enabled = d?.audio != null, onClick = { playDoza() }) { Text("Pusti") }
                OutlinedButton(onClick = { scope.launch { refresh() } }) { Text("Proveri sada") }
            }
            if (status.isNotEmpty()) Text(status, color = Muted, fontSize = 13.sp)
            if (newsLine.isNotEmpty()) Text(newsLine, color = Muted, fontSize = 13.sp)
        }

        Panel {
            Text("U kolima", fontWeight = FontWeight.SemiBold, color = Color.White, fontSize = 18.sp)
            Text(
                "• Vesti Auto (mediji): Jutarnja doza po delovima, Pregled dana i Najnovije čitane glasom telefona. Volan: sledeći/prethodni deo.\n" +
                    "• Vesti za čitanje: liste vesti i ceo tekst kad kola stoje, dugme Slušaj.\n" +
                    "Ako ih ne vidiš: Android Auto podešavanja → dodirni Verziju 10 puta → ⋮ → Developer settings → Unknown sources.",
                color = Muted, fontSize = 14.sp, lineHeight = 20.sp,
            )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(onClick = { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Repo.BASE))) }) { Text("Otvori Vesti") }
            TextButton(onClick = onLogout, colors = ButtonDefaults.textButtonColors(contentColor = Muted)) { Text("Odjavi se") }
        }
    }

    private fun dateLabel(d: Repo.Doza) = d.date.split("-").let { if (it.size == 3) "${it[2].trimStart('0')}. ${it[1].trimStart('0')}. ${it[0]}." else d.date }

    @Composable
    private fun Panel(content: @Composable () -> Unit) {
        Column(
            Modifier.fillMaxWidth().background(Card, RoundedCornerShape(18.dp)).padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) { content() }
    }
}
