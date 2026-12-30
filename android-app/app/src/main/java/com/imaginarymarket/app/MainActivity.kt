package com.imaginarymarket.app

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.WindowManager
import com.imaginarymarket.app.security.AppIntegrity
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import com.imaginarymarket.app.alerts.AppState
import com.imaginarymarket.app.alerts.EXTRA_CHAT_ID
import com.imaginarymarket.app.alerts.EXTRA_OPEN_PATH
import com.imaginarymarket.app.ui.main.HomeScreen
import com.imaginarymarket.app.ui.main.PageSizes
import com.imaginarymarket.app.ui.main.Route
import com.imaginarymarket.app.ui.main.Section
import com.imaginarymarket.app.ui.main.Shop
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.DragOnlyOverscroll
import com.imaginarymarket.app.ui.theme.MarketTheme
import com.imaginarymarket.app.ui.theme.Canvas
import com.imaginarymarket.app.ui.theme.canvasOf
import com.imaginarymarket.app.update.AppUpdate
import com.imaginarymarket.app.update.UpdateAnnouncement
import com.imaginarymarket.app.update.UpdateRequiredScreen
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** After this the shape of the page takes over from the logo, so that a slow connection looks like loading. */
private const val LOGO_LIMIT = 1_800L

class MainActivity : ComponentActivity() {
    // Cancel the first touch before either WebView or Compose receives a pinch.
    // Ignore the rest of that gesture so lifting one finger cannot trigger a tap.
    private var ignoringPinch = false

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) ignoringPinch = false
        if (ignoringPinch) return true
        if (event.pointerCount == 1) return super.dispatchTouchEvent(event)

        ignoringPinch = true
        val cancel = MotionEvent.obtainNoHistory(event)
        try {
            cancel.action = MotionEvent.ACTION_CANCEL
            super.dispatchTouchEvent(cancel)
        } finally {
            cancel.recycle()
        }
        return true
    }

    override fun onStart() {
        super.onStart()
        AppState.visible = true
        lifecycleScope.launch { AppUpdate.check((application as MarketApp).http) }
    }

    override fun onStop() {
        AppState.visible = false
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        routeFrom(intent)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        Route.save(outState)
    }

    private fun routeFrom(intent: Intent?) {
        // Any app can start this one: only a path keeps it on our own site.
        intent?.getStringExtra(EXTRA_OPEN_PATH)?.takeIf { it.startsWith("/") && !it.startsWith("//") }?.let { Shop.open(it); return }
        intent?.getStringExtra(EXTRA_CHAT_ID)?.let(Route::openChat)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!AppIntegrity.verifyOrExit(this)) return
        if (!BuildConfig.DEBUG && BuildConfig.BUILD_TYPE == "release") {
            window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        }
        window.decorView.filterTouchesWhenObscured = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) splashScreen.setOnExitAnimationListener { it.remove() }
        AppUpdate.attach(this)
        Shop.load(this)
        if (savedInstanceState != null) Route.restore(savedInstanceState) else routeFrom(intent)
        window.setBackgroundDrawable(ColorDrawable(canvasOf(Appearance.dark).toArgb()))
        val clearBar = if (Appearance.dark) SystemBarStyle.dark(Color.TRANSPARENT) else SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = clearBar, navigationBarStyle = clearBar)
        setContent {
            MarketTheme {
                DragOnlyOverscroll {
                    Box(modifier = Modifier.fillMaxSize()) {
                        if (AppUpdate.required) {
                            UpdateRequiredScreen()
                        } else {
                            HomeScreen()
                            UpdateAnnouncement()
                            LaunchLogo()
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LaunchLogo() {
    val fade = remember { Animatable(if (Shop.painted) 0f else 1f) }
    LaunchedEffect(Unit) {
        withTimeoutOrNull(LOGO_LIMIT) {
            snapshotFlow { Shop.painted || Shop.failed || Route.section != Section.Shop }.first { it }
        }
        fade.animateTo(0f, tween(220))
    }
    if (fade.value == 0f) return
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .graphicsLayer { alpha = fade.value }
            .background(Canvas),
    ) {
        PageSizes { Image(painterResource(R.drawable.splash), null, Modifier.requiredSize(288.dp)) }
    }
}
