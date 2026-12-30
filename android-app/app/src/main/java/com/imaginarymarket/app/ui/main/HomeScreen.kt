package com.imaginarymarket.app.ui.main

import android.os.SystemClock
import android.widget.Toast
import androidx.activity.OnBackPressedDispatcher
import androidx.activity.OnBackPressedDispatcherOwner
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Transition
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.updateTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.imaginarymarket.app.MarketApp
import com.imaginarymarket.app.ui.SessionState
import com.imaginarymarket.app.ui.SessionViewModel
import com.imaginarymarket.app.ui.chats.ChatsViewModel
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.Canvas
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.SkeletonRows
import com.imaginarymarket.app.ui.theme.SkeletonWallet
import com.imaginarymarket.app.ui.theme.ambient
import com.imaginarymarket.app.update.AccountInbox
import com.imaginarymarket.app.update.AppUpdate
import com.imaginarymarket.app.update.NotificationsPage
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first

private const val APPEAR = 220
private const val LINGER = 220
private const val QUIET = 1_200L
private const val WALLET_SHADE = 0.34f

private class LayerOwner(override val lifecycle: Lifecycle, onRoot: () -> Unit) : OnBackPressedDispatcherOwner {
    override val onBackPressedDispatcher = OnBackPressedDispatcher(Runnable { onRoot() })
}

private class ChatsOwner : LifecycleOwner {
    val registry = LifecycleRegistry(this)
    override val lifecycle: Lifecycle get() = registry
}

@Composable
private fun rememberBack(): LayerOwner {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    return remember(lifecycle) { LayerOwner(lifecycle) { Route.show(Section.Shop) } }
}

@Composable
private fun Transition<Section>.shownAlpha(isShown: (Section) -> Boolean) = animateFloat(
    transitionSpec = { if (isShown(targetState)) tween(APPEAR, easing = FastOutSlowInEasing) else snap(LINGER) },
    label = "layer",
) { if (isShown(it)) 1f else 0f }

@Composable
private fun Transition<Section>.shownLift(isShown: (Section) -> Boolean) = animateFloat(
    transitionSpec = { spring(dampingRatio = 0.88f, stiffness = 420f) },
    label = "layerLift",
) { if (isShown(it)) 0f else 1f }

@Composable
private fun Layer(
    transition: Transition<Section>,
    section: Section,
    order: Float = if (transition.targetState == section) 1f else 0f,
    over: Boolean = false,
    prime: Boolean = false,
    keepPlaced: Boolean = false,
    content: @Composable () -> Unit,
) {
    val alpha = transition.shownAlpha { it == section }
    val lift = transition.shownLift { it == section }
    val active = over || transition.targetState == section
    Box(
        Modifier
            .fillMaxSize()
            .zIndex(order)
            .graphicsLayer {
                this.alpha = if (over) 1f else if (prime) maxOf(alpha.value, 0.01f) else alpha.value
                if (!over && alpha.value > 0f && lift.value > 0f) {
                    translationY = lift.value * 18f
                    val s = 1f - lift.value * 0.015f
                    scaleX = s
                    scaleY = s
                }
            }
            .layout { measurable, constraints ->
                val placed = measurable.measure(constraints)
                layout(placed.width, placed.height) {
                    if (over || prime || keepPlaced || alpha.value > 0f) placed.placeRelative(0, 0)
                }
            }
            .then(
                if (active) Modifier else Modifier.clearAndSetSemantics {}.pointerInput(Unit) {
                    awaitPointerEventScope {
                        while (true) awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() }
                    }
                },
            ),
    ) { content() }
}

@Composable
fun HomeScreen(session: SessionViewModel = viewModel()) {
    val context = LocalContext.current
    val activity = LocalActivity.current
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val parent = LocalLifecycleOwner.current
    val state by session.state.collectAsStateWithLifecycle()
    val signedIn = (state as? SessionState.LoggedIn)?.user
    val user = signedIn?.let {
        if (it.username == Shop.profileHandle && Shop.profileName.isNotBlank()) {
            it.copy(displayName = Shop.profileName, photo = Shop.profilePhoto)
        } else it
    }
    val inbox = remember(user?.id) { AccountInbox((context.applicationContext as MarketApp).api) }
    LaunchedEffect(inbox, parent, AppUpdate.pageOpen) {
        if (user != null) parent.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                inbox.refresh()
                delay(30_000)
            }
        }
    }
    LaunchedEffect(inbox.unread) { Shop.showInboxCount(inbox.unread) }
    val section = Route.section
    val transition = updateTransition(section, label = "section")
    val chatsBack = rememberBack()
    val walletBack = rememberBack()
    val headerHeight = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + HeaderBarHeight

    var chatsWanted by remember { mutableStateOf(false) }
    LaunchedEffect(section, Shop.painted, Shop.failed) {
        if (section == Section.Chats || Shop.painted || Shop.failed) chatsWanted = true
    }
    val chats: ChatsViewModel? = if (user != null && chatsWanted) viewModel(key = "chats-${user.id}") else null
    val unread = chats?.unread ?: 0
    LaunchedEffect(unread) { Shop.showUnread(unread) }

    LaunchedEffect(state is SessionState.LoggedOut, section) {
        if (state is SessionState.LoggedOut && section != Section.Shop) Shop.signIn(Route.asked)
    }
    LaunchedEffect(session.notice) {
        val text = session.notice ?: return@LaunchedEffect
        Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
        session.notice = null
    }
    LaunchedEffect(section) {
        AppUpdate.pageOpen = false
        focus.clearFocus()
        keyboard?.hide()
    }
    val offline = section == Section.Shop && Shop.failed
    SideEffect {
        Appearance.shopShown = section == Section.Shop
        Appearance.shopOffline = offline
    }

    val retry = {
        if (Shop.failed) Shop.retry()
        session.restore()
    }

    Reconnect(Shop.failed || state is SessionState.Offline) {
        if (Shop.failed) Shop.tryAgain()
        if (state is SessionState.Offline) session.restore(quiet = true)
    }

    BackHandler {
        when {
            Shop.supportOver -> Shop.back(Shop::closeSupport)
            section == Section.Chats -> chatsBack.onBackPressedDispatcher.onBackPressed()
            section == Section.Wallet -> walletBack.onBackPressedDispatcher.onBackPressed()
            else -> Shop.back { activity?.moveTaskToBack(true) }
        }
    }

    val chatsOwner = remember(parent) { ChatsOwner() }
    DisposableEffect(parent, section, Shop.supportOver) {
        fun sync() {
            val now = parent.lifecycle.currentState
            chatsOwner.registry.currentState = if (section == Section.Chats && !Shop.supportOver) now else minOf(now, Lifecycle.State.STARTED)
        }
        val observer = LifecycleEventObserver { _, _ -> sync() }
        parent.lifecycle.addObserver(observer)
        sync()
        onDispose { parent.lifecycle.removeObserver(observer) }
    }
    DisposableEffect(chatsOwner) { onDispose { chatsOwner.registry.currentState = Lifecycle.State.DESTROYED } }

    val lastTouch = remember { longArrayOf(0L) }
    suspend fun awaitQuiet() {
        while (true) {
            val wait = QUIET - (SystemClock.uptimeMillis() - lastTouch[0])
            if (wait <= 0 && !transition.isRunning) return
            delay(maxOf(wait, 200L))
        }
    }

    Box(
        Modifier.fillMaxSize().background(Canvas).clipToBounds().pointerInput(Unit) {
            awaitPointerEventScope {
                while (true) {
                    awaitPointerEvent(PointerEventPass.Initial)
                    lastTouch[0] = SystemClock.uptimeMillis()
                }
            }
        },
    ) {
        Layer(transition, Section.Shop, order = if (section == Section.Shop || Shop.supportOver) 3f else 0f, over = Shop.supportOver) {
            ShopLayer(shown = section == Section.Shop || Shop.supportOver)
        }
        Layer(transition, Section.Chats) {
            if (user != null && chats != null) {
                CompositionLocalProvider(LocalLifecycleOwner provides chatsOwner, LocalOnBackPressedDispatcherOwner provides chatsBack) {
                    key(user.id) { ChatsHome(user, chats, session) }
                }
            } else {
                Waiting(state, retry)
            }
        }
        if (user == null) {
            Layer(transition, Section.Wallet) { Waiting(state, retry) }
        } else key(user.id) {
            var created by remember { mutableStateOf(false) }
            var ready by remember { mutableStateOf(false) }
            var primed by remember { mutableStateOf(false) }
            var view by remember { mutableStateOf("") }
            LaunchedEffect(section) {
                if (section != Section.Wallet || created) return@LaunchedEffect
                snapshotFlow { transition.currentState == Section.Wallet && !transition.isRunning }.first { it }
                created = true
            }
            LaunchedEffect(Unit) {
                snapshotFlow { Shop.painted || Shop.failed }.first { it }
                delay(QUIET)
                awaitQuiet()
                created = true
            }
            LaunchedEffect(ready) {
                if (!ready) return@LaunchedEffect
                repeat(3) { withFrameNanos {} }
                primed = true
            }
            Layer(transition, Section.Wallet, prime = created && !primed, keepPlaced = created) {
                val shown = transition.currentState == Section.Wallet || transition.targetState == Section.Wallet
                val loader by animateFloatAsState(if (ready) 0f else 1f, tween(220), label = "walletLoader")
                Box(Modifier.fillMaxSize().ambient()) {
                    if (created) {
                        CompositionLocalProvider(LocalOnBackPressedDispatcherOwner provides walletBack) {
                            WalletOverview(
                                active = section == Section.Wallet,
                                topInset = headerHeight.value,
                                visible = shown,
                                savedView = view,
                                onViewChange = { view = it },
                                onReady = { ready = true },
                                onClose = { Route.show(Section.Shop) },
                            )
                        }
                    }
                    if (loader > 0f) {
                        Box(Modifier.fillMaxSize().graphicsLayer { alpha = loader }.ambient().padding(top = headerHeight)) {
                            if (shown) SkeletonWallet()
                        }
                    }
                }
            }
        }

        Box(Modifier.zIndex(5f).padding(top = headerHeight)) { key(user?.id) { NotificationsPage(inbox) } }

        val native by transition.shownAlpha { it != Section.Shop }
        val inChat = section == Section.Chats && chats?.room != null
        val walletOver = section == Section.Wallet && SupportSpot.walletOver
        val shade by animateFloatAsState(if (walletOver) WALLET_SHADE else 0f, tween(APPEAR), label = "shade")
        AnimatedVisibility(
            visible = !inChat,
            enter = fadeIn(tween(180)),
            exit = fadeOut(tween(120)),
            modifier = Modifier.zIndex(if (offline) 4f else 2f),
        ) {
            if (offline || native > 0f) SiteHeader(section, unread, inbox.unread, shade, Modifier.graphicsLayer { alpha = if (offline) 1f else native })
        }
        val covered = walletOver || (section == Section.Chats && (SupportSpot.covered || keyboardUp()))
        val support by animateFloatAsState(if (covered) 0f else 1f, tween(140), label = "support")
        if (native > 0f && support > 0f) {
            SupportButton(Modifier.zIndex(2f).align(Alignment.BottomEnd).graphicsLayer { alpha = native * support })
        }
    }
}

@Composable
private fun ChatsHome(user: com.imaginarymarket.app.data.User, chats: ChatsViewModel, session: SessionViewModel) {
    MainScreen(user, chats, onLogout = session::logout)
}

@Composable
private fun Waiting(state: SessionState, onRetry: () -> Unit) {
    if (state is SessionState.Offline) {
        Box(Modifier.fillMaxSize().ambient().systemBarsPadding()) { CannotOpen(false, Canvas, Ink, InkMuted, Chroma, onRetry) }
        return
    }
    val top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + HeaderBarHeight
    Box(Modifier.fillMaxSize().ambient().padding(top = top + 8.dp)) { SkeletonRows() }
}
