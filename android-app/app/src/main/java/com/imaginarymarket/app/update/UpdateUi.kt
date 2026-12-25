package com.imaginarymarket.app.update

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.imaginarymarket.app.BuildConfig
import com.imaginarymarket.app.MarketApp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.ui.main.PageFoot
import com.imaginarymarket.app.ui.settings.FormPage
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Canvas
import com.imaginarymarket.app.ui.theme.Card
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.Danger
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.Inter
import com.imaginarymarket.app.ui.theme.LoadingSpinner
import com.imaginarymarket.app.ui.theme.introOrder
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.ui.theme.rememberIntro
import com.imaginarymarket.app.ui.theme.riseIn
import java.text.DateFormat
import java.util.Date

@Composable
internal fun UpdateButton(label: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val http = (context.applicationContext as MarketApp).http
    val busy = AppUpdate.download == DownloadState.Downloading || AppUpdate.download == DownloadState.Installing
    val textMeasurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val buttonWidth = remember(label, textMeasurer, density) {
        val pixels = listOf(label, "100%", "Install", "Try again").maxOf { textMeasurer.measure(it, style = TextStyle(fontFamily = Inter, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)).size.width }
        with(density) { pixels.toDp() } + 36.dp
    }
    val filled by androidx.compose.animation.core.animateFloatAsState(
        targetValue = if (busy) AppUpdate.progress else 0f,
        animationSpec = androidx.compose.animation.core.tween(300),
        label = "download",
    )
    val shine = if (busy) androidx.compose.animation.core.rememberInfiniteTransition(label = "sweep").animateFloat(
        initialValue = -0.4f,
        targetValue = 1.4f,
        animationSpec = androidx.compose.animation.core.infiniteRepeatable(androidx.compose.animation.core.tween(1400)),
        label = "shine",
    ) else null
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .widthIn(min = buttonWidth)
            .height(44.dp)
            .clip(CircleShape)
            .background(if (busy) Chroma.copy(alpha = 0.45f) else Chroma)
            .drawBehind {
                if (shine == null) return@drawBehind
                drawRect(Chroma, size = androidx.compose.ui.geometry.Size(size.width * filled, size.height))
                val band = size.width * 0.4f
                val x = size.width * shine.value
                drawRect(
                    brush = androidx.compose.ui.graphics.Brush.horizontalGradient(
                        listOf(Color.Transparent, Color.White.copy(alpha = 0.22f), Color.Transparent),
                        startX = x - band,
                        endX = x + band,
                    ),
                )
            }
            .pressClickable(enabled = !busy) { AppUpdate.updateNow(context, http) }
            .padding(horizontal = 18.dp, vertical = 10.dp),
    ) {
        Text(
            text = when (AppUpdate.download) {
                DownloadState.Downloading -> "${(AppUpdate.progress * 100).toInt()}%"
                DownloadState.Installing -> "Installing…"
                DownloadState.Ready -> "Install"
                DownloadState.Failed -> "Try again"
                DownloadState.Idle -> label
            },
            color = Color.White,
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            softWrap = false,
        )
    }
}

@Composable
fun UpdateRequiredScreen() {
    BackHandler {}
    SideEffect { Appearance.shopShown = false }
    FullScreenUpdate(AppUpdate.latest, onLater = null)
}

@Composable
fun UpdateAnnouncement() {
    val release = AppUpdate.latest
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
    var shownCode by rememberSaveable { mutableStateOf(0) }
    LaunchedEffect(release?.code, lifecycle) {
        if (release != null && AppUpdate.available && lifecycle == Lifecycle.State.RESUMED && AppUpdate.showAnnouncement(release.code)) {
            shownCode = release.code
        }
    }
    if (release == null || !AppUpdate.available || release.code != shownCode) return
    val later = { shownCode = 0 }
    Dialog(
        onDismissRequest = later,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false, dismissOnClickOutside = false),
    ) {
        val view = LocalView.current
        val dark = Appearance.dark
        SideEffect {
            val window = (view.parent as? DialogWindowProvider)?.window ?: return@SideEffect
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = !dark
                isAppearanceLightNavigationBars = !dark
            }
        }
        FullScreenUpdate(release, onLater = later)
    }
}

@Composable
private fun FullScreenUpdate(release: Release?, onLater: (() -> Unit)?) {
    val required = onLater == null
    LazyColumn(
        modifier = Modifier.fillMaxSize().background(Canvas).statusBarsPadding().navigationBarsPadding(),
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        item {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Image(painterResource(R.drawable.logo), contentDescription = null, modifier = Modifier.size(64.dp).clip(RoundedCornerShape(22)))
                Text(if (required) "Update required" else "Software update", color = Ink, fontSize = 28.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                if (required) Text("This version of Imaginary Market is no longer supported. Update to keep using it.", color = InkMuted, fontSize = 15.sp, textAlign = TextAlign.Center)
            }
        }
        if (release != null && release.notes.isNotBlank()) item { ReleaseDetails(release) }
        item {
            val label = when {
                release == null -> "Get the latest version"
                release.notes.isBlank() -> "Update to ${release.name}"
                else -> "Update now"
            }
            UpdateActions(label)
            if (onLater != null) TextButton(onClick = onLater, modifier = Modifier.fillMaxWidth()) { Text("Later", color = Ink) }
        }
    }
}

@Composable
fun UpdatesPage(active: Boolean, onBack: () -> Unit, onHistory: () -> Unit) {
    val context = LocalContext.current
    val http = (context.applicationContext as MarketApp).http
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
    val visible = active && lifecycle == Lifecycle.State.RESUMED
    val unread = AppUpdate.unreadUpdateCount
    LaunchedEffect(visible, unread) {
        if (visible && unread > 0) AppUpdate.markUpdatesSeen()
    }
    LaunchedEffect(visible) {
        if (visible) AppUpdate.refresh(http)
    }
    FormPage("Updates", onBack) {
        Text("Installed version ${BuildConfig.VERSION_NAME}", color = InkMuted, fontSize = 14.sp)
        val release = AppUpdate.latest
        if (release != null && AppUpdate.available) {
            if (release.notes.isNotBlank()) ReleaseDetails(release)
            UpdateActions(if (release.notes.isBlank()) "Update to ${release.name}" else "Update now")
        } else {
            when (AppUpdate.lastCheckSucceeded) {
                true -> Text("You're up to date", color = Ink, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                null -> Text("Checking for updates…", color = InkMuted, fontSize = 15.sp)
                false -> {
                    Text("Couldn't check for updates.", color = InkMuted, fontSize = 15.sp)
                    TextButton(onClick = { AppUpdate.refresh(http) }) { Text("Try again", color = Chroma) }
                }
            }
        }
        OutlinedButton(onClick = onHistory, modifier = Modifier.fillMaxWidth()) { Text("Update History", color = Chroma) }
    }
}

@Composable
private fun UpdateActions(label: String) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (AppUpdate.problem.isNotEmpty()) Text(AppUpdate.problem, color = Danger, fontSize = 14.sp)
        UpdateButton(label, Modifier.fillMaxWidth())
    }
}

@Composable
fun UpdateHistoryPage(onBack: () -> Unit) {
    BackHandler(onBack = onBack)
    val context = LocalContext.current
    val http = (context.applicationContext as MarketApp).http
    var history by remember { mutableStateOf<List<Release>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var attempt by remember { mutableStateOf(0) }
    LaunchedEffect(http, attempt) {
        loading = true
        history = AppUpdate.loadHistory(http)
        loading = false
    }
    Column(Modifier.fillMaxSize().navigationBarsPadding()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.padding(start = 8.dp, top = 10.dp, end = 16.dp, bottom = 8.dp),
        ) {
            Box(contentAlignment = Alignment.Center, modifier = Modifier.size(38.dp).clip(CircleShape).pressClickable(onClick = onBack)) {
                Icon(painterResource(R.drawable.ic_back), "Back", tint = Ink, modifier = Modifier.size(22.dp))
            }
            Text("Update History", color = Ink, fontSize = 20.5.sp, letterSpacing = (-0.02).em, fontWeight = FontWeight.Bold)
        }
        val releases = history
        val intro = rememberIntro(releases)
        when {
            loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingSpinner() }
            releases == null -> Column(Modifier.padding(16.dp)) {
                Text("Couldn't load update history.", color = InkMuted)
                TextButton(onClick = { attempt++ }) { Text("Try again", color = Chroma) }
            }
            releases.isEmpty() -> Text("No releases yet", color = InkMuted, modifier = Modifier.padding(16.dp))
            else -> LazyColumn(
                contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 4.dp, bottom = PageFoot),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                itemsIndexed(releases, key = { _, it -> it.code }) { index, release -> Box(Modifier.riseIn(index.introOrder(intro))) { ReleaseDetails(release) } }
            }
        }
    }
}

@Composable
private fun ReleaseDetails(release: Release) {
    val shape = RoundedCornerShape(18.dp)
    Column(
        modifier = Modifier.fillMaxWidth().clip(shape).background(Card).border(1.dp, BubbleBorder, shape).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Imaginary Market ${release.name}", color = Ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            if (release.code == BuildConfig.VERSION_CODE) Text("Installed", color = Chroma, fontSize = 13.sp)
        }
        if (release.at > 0) {
            val date = remember(release.at) { DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(release.at)) }
            Text(date, color = InkMuted, fontSize = 13.sp)
        }
        if (release.notes.isNotBlank()) Text(release.notes, color = Ink, fontSize = 15.sp, lineHeight = 22.sp)
    }
}

@Composable
internal fun UpdateCount(count: Int, modifier: Modifier = Modifier) {
    if (count <= 0) return
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier.heightIn(min = 16.dp).widthIn(min = 16.dp).clip(CircleShape)
            .background(Danger).padding(horizontal = 4.dp),
    ) {
        Text(count.toString(), color = Color.White, fontSize = 10.sp, lineHeight = 12.sp, fontWeight = FontWeight.Bold)
    }
}
