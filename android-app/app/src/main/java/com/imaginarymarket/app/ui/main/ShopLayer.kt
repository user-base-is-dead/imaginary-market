package com.imaginarymarket.app.ui.main

import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient.FileChooserParams
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsBottomHeight
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import com.imaginarymarket.app.MarketApp
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.Canvas
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.GlassBar
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.LoadingSpinner
import com.imaginarymarket.app.ui.theme.SkeletonShop
import com.imaginarymarket.app.ui.theme.ambient
import com.imaginarymarket.app.ui.theme.glossPrimary
import com.imaginarymarket.app.ui.theme.pressClickable
import kotlinx.coroutines.delay

private const val LOADING_AFTER = 500L

private class Picking {
    private var chosen: ValueCallback<Array<Uri>>? = null

    fun begin(next: ValueCallback<Array<Uri>>) {
        chosen?.onReceiveValue(null)
        chosen = next
    }

    fun end(files: List<Uri>) {
        chosen?.onReceiveValue(files.toTypedArray().takeIf { it.isNotEmpty() })
        chosen = null
    }
}

private val FileChooserParams.onlyImages: Boolean
    get() = acceptTypes.any { it.isNotBlank() } && acceptTypes.all { it.isBlank() || it.trim().startsWith("image/") }

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ShopLayer(shown: Boolean) {
    val app = LocalContext.current.applicationContext as MarketApp
    val picking = remember { Picking() }
    val pickOne = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { picking.end(listOfNotNull(it)) }
    val pickMany = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { picking.end(it) }
    val pickFile = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        picking.end(FileChooserParams.parseResult(result.resultCode, result.data).orEmpty().toList())
    }
    val pick: (ValueCallback<Array<Uri>>, FileChooserParams) -> Unit = { chosen, params ->
        picking.begin(chosen)
        val image = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
        runCatching {
            when {
                !params.onlyImages -> pickFile.launch(params.createIntent())
                params.mode == FileChooserParams.MODE_OPEN_MULTIPLE -> pickMany.launch(image)
                else -> pickOne.launch(image)
            }
        }.onFailure { picking.end(emptyList()) }
    }

    DisposableEffect(shown, Shop.generation) {
        if (shown) Shop.wake() else Shop.hide()
        onDispose {}
    }
    LaunchedEffect(Appearance.theme, Appearance.dark, Appearance.style) { Shop.showTheme() }
    LifecycleStartEffect(shown, Shop.generation) {
        if (shown) Shop.wake()
        onStopOrDispose { Shop.sleep() }
    }

    var loadingShown by remember { mutableStateOf(!Shop.painted) }
    LaunchedEffect(Shop.pending) {
        // A page that comes right away needs no sign of it.
        if (Shop.pending && Shop.painted) delay(LOADING_AFTER)
        loadingShown = Shop.pending
    }

    val paper = if (Shop.supportOver) Modifier else Modifier.ambient()
    val bar = if (Shop.supportOver) Color.Transparent else GlassBar
    val sides = WindowInsets.navigationBars.union(WindowInsets.displayCutout).only(WindowInsetsSides.Horizontal)
    val foot = WindowInsets.navigationBars.union(WindowInsets.imeAnimationTarget)
    Column(Modifier.fillMaxSize().then(paper)) {
        Box(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).background(bar))
        Box(Modifier.weight(1f).windowInsetsPadding(sides)) {
            key(Shop.generation) {
                AndroidView(
                    factory = { Shop.create(it, app.session.agent, pick) },
                    onRelease = { Shop.release(it) },
                    modifier = Modifier.fillMaxSize(),
                )
            }
            androidx.compose.animation.AnimatedVisibility(
                visible = loadingShown && !Shop.failed,
                enter = fadeIn(tween(160)),
                exit = fadeOut(tween(220)),
            ) {
                Box(Modifier.fillMaxSize().ambient().clipToBounds()) { SkeletonShop() }
            }
            androidx.compose.animation.AnimatedVisibility(
                visible = Shop.failed,
                enter = fadeIn(tween(200)),
                exit = fadeOut(tween(160)),
            ) {
                CannotOpen(Shop.retrying, Canvas, Ink, InkMuted, Chroma, Shop::retry)
            }
        }
        Box(Modifier.fillMaxWidth().windowInsetsBottomHeight(foot))
    }
}

@Composable
internal fun CannotOpen(busy: Boolean, paper: Color, title: Color, text: Color, accent: Color, onRetry: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = Modifier.fillMaxSize().background(paper).padding(horizontal = 32.dp),
    ) {
        Text("Cannot open Imaginary Market", color = title, fontSize = 19.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Text(
            text = "Check your internet connection and try again.",
            color = text,
            fontSize = 14.sp,
            lineHeight = 21.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 8.dp, bottom = 20.dp),
        )
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .height(46.dp)
                .glossPrimary(RoundedCornerShape(12.dp))
                .pressClickable(enabled = !busy, onClick = onRetry)
                .padding(horizontal = 24.dp),
        ) {
            if (busy) LoadingSpinner(onAccent = true, strokeWidth = 2.5.dp, modifier = Modifier.size(20.dp))
            else Text("Try again", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}
