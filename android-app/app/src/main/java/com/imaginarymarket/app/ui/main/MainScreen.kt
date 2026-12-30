package com.imaginarymarket.app.ui.main

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.tappableElement
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.imaginarymarket.app.R
import com.imaginarymarket.app.alerts.Push
import com.imaginarymarket.app.data.Chat
import com.imaginarymarket.app.data.Person
import com.imaginarymarket.app.data.User
import com.imaginarymarket.app.data.roomLabel
import com.imaginarymarket.app.ui.chat.ChatScreen
import com.imaginarymarket.app.ui.chat.ForwardOptions
import com.imaginarymarket.app.ui.chats.ChatAction
import com.imaginarymarket.app.ui.chats.ChatsScreen
import com.imaginarymarket.app.ui.chats.ChatsViewModel
import com.imaginarymarket.app.ui.chats.FindKind
import com.imaginarymarket.app.ui.chats.FindUserScreen
import com.imaginarymarket.app.ui.chats.RequestsScreen
import com.imaginarymarket.app.ui.rooms.ChannelPermissionsScreen
import com.imaginarymarket.app.ui.rooms.JoinPrompt
import com.imaginarymarket.app.ui.rooms.PermissionTarget
import com.imaginarymarket.app.ui.rooms.RoomCreateScreen
import com.imaginarymarket.app.ui.rooms.RoomsScreen
import com.imaginarymarket.app.ui.settings.SettingsScreen
import com.imaginarymarket.app.ui.settings.SettingsView
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Canvas
import com.imaginarymarket.app.ui.theme.Danger
import com.imaginarymarket.app.ui.theme.Dock
import com.imaginarymarket.app.ui.theme.DockAccent
import com.imaginarymarket.app.ui.theme.DockPill
import com.imaginarymarket.app.ui.theme.Fab
import com.imaginarymarket.app.ui.theme.GlossTopRim
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.OnInkGloss
import com.imaginarymarket.app.ui.theme.OnFab
import com.imaginarymarket.app.ui.theme.Panel
import com.imaginarymarket.app.ui.theme.RefreshSpinner
import com.imaginarymarket.app.ui.theme.SoftShadow
import com.imaginarymarket.app.ui.theme.bouncySpring
import com.imaginarymarket.app.ui.theme.glassPanel
import com.imaginarymarket.app.ui.theme.glossInk
import com.imaginarymarket.app.ui.theme.pageDp
import com.imaginarymarket.app.ui.theme.pressScale
import com.imaginarymarket.app.ui.theme.softSpring
import com.imaginarymarket.app.ui.theme.swipeBack
import com.imaginarymarket.app.update.AppUpdate
import com.imaginarymarket.app.update.UpdateCount
import kotlinx.coroutines.launch

private enum class Tab(val label: String, @param:DrawableRes val icon: Int) {
    Chats("Chats", R.drawable.ic_chats),
    Groups("Groups", R.drawable.ic_groups),
    Channels("Channels", R.drawable.ic_channels),
    Settings("Settings", R.drawable.ic_settings),
}

private enum class Pane(val order: Int) { Chats(0), Requests(0), Find(0), Create(0), Groups(1), Permissions(1), Channels(2), Settings(3);

    val inner get() = this == Requests || this == Find || this == Create || this == Permissions
}

private val ListFoot = 218.pageDp
private val FindFoot = 156.pageDp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(
    user: User,
    model: ChatsViewModel,
    onLogout: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    var refreshingChat by remember { mutableStateOf(false) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var tab by rememberSaveable { mutableStateOf(Tab.Chats) }
    var requestsOpen by rememberSaveable { mutableStateOf(false) }
    var findKind by rememberSaveable { mutableStateOf<FindKind?>(null) }
    var createKind by rememberSaveable { mutableStateOf<String?>(null) }
    var permissionsFor by remember { mutableStateOf<Pair<Chat, PermissionTarget>?>(null) }
    var settingsView by rememberSaveable { mutableStateOf(SettingsView.Main) }
    val navigationInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val bottomSpace = PaddingValues(bottom = PageFoot + navigationInset)
    val chatsBottomSpace = PaddingValues(bottom = ListFoot + navigationInset)
    val openChat: (Chat) -> Unit = remember(model, user.id) { { model.openChat(it, user) } }
    val copyId: (Chat) -> ChatAction = remember(context) { { chat ->
        ChatAction("Copy ID") {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            clipboard.setPrimaryClip(ClipData.newPlainText("id", chat.peerId))
        }
    } }
    val deleteAction: (Chat) -> ChatAction = remember(model) { { chat ->
        ChatAction("Delete Chat", danger = true) { model.askDelete(chat) }
    } }
    val chatActions: (Chat) -> List<ChatAction> = remember(model) { { chat ->
        buildList {
            val pinned = chat.pinnedAt != null
            if (pinned || model.canPin) add(ChatAction(if (pinned) "Unpin" else "Pin", icon = R.drawable.ic_pin) { model.togglePin(chat) })
            add(ChatAction(if (chat.muted) "Unmute" else "Mute", icon = if (chat.muted) R.drawable.ic_bell else R.drawable.ic_mute) { model.toggleMute(chat) })
            if (!chat.isOrder) {
                add(ChatAction("Restrict", icon = R.drawable.ic_restrict) { model.restrict(chat) })
                add(copyId(chat))
                add(deleteAction(chat))
            }
        }
    } }
    val roomActions: (Chat) -> List<ChatAction> = remember(model) { { chat ->
        buildList {
            val pinned = chat.pinnedAt != null
            if (pinned || model.canPin) add(ChatAction(if (pinned) "Unpin" else "Pin", icon = R.drawable.ic_pin) { model.togglePin(chat) })
            add(ChatAction(if (chat.muted) "Unmute" else "Mute", icon = if (chat.muted) R.drawable.ic_bell else R.drawable.ic_mute) { model.toggleMute(chat) })
            val label = roomLabel(chat.kind)
            if (chat.role == "owner") add(ChatAction("Delete $label", danger = true) { model.askDelete(chat) })
            else add(ChatAction("Leave $label", danger = true) { model.askLeave(chat) })
        }
    } }
    val restrictedActions: (Chat) -> List<ChatAction> = remember(model) { { chat ->
        listOf(ChatAction("Unrestrict") { model.unrestrict(chat) }, copyId(chat), deleteAction(chat))
    } }

    DisposableEffect(lifecycle, model) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START) model.start()
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            model.stop()
        }
    }

    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}

    LaunchedEffect(user.id) {
        Push.register(context)
        com.imaginarymarket.app.alerts.MessageAlerts.scheduleBackgroundSync(context)
        com.imaginarymarket.app.alerts.MessageNotifier(context).sync(needBaseline = true)
    }

    val shown = Route.section == Section.Chats
    LaunchedEffect(shown) {
        if (!shown || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return@LaunchedEffect
        val missing = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        if (missing) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    LaunchedEffect(Route.settings) {
        val asked = Route.settings ?: return@LaunchedEffect
        Route.settings = null
        model.closeChat()
        requestsOpen = false
        findKind = null
        createKind = null
        permissionsFor = null
        settingsView = SettingsView.entries.firstOrNull { it.name == asked } ?: SettingsView.Main
        tab = Tab.Settings
    }
    LaunchedEffect(Route.link, model.loading) {
        val link = Route.link ?: return@LaunchedEffect
        if (model.loading && link !is ChatLink.Join) return@LaunchedEffect
        Route.link = null
        tab = Tab.Chats
        requestsOpen = false
        findKind = null
        createKind = null
        permissionsFor = null
        model.closeSearch()
        model.closeChat()
        when (link) {
            is ChatLink.Join -> model.openKey(link.key, user)
            is ChatLink.Message -> model.openLink(link.chatId, user, link.messageId)
            is ChatLink.Open -> model.openLink(link.chatId, user)
            is ChatLink.Person -> model.startChat(Person("", link.username, link.username), user)
        }
    }

    val covered by animateFloatAsState(
        targetValue = if (model.room != null) 1f else 0f,
        animationSpec = softSpring(),
        label = "covered",
    )
    val permissionsOpen = permissionsFor?.let { (group, _) -> model.groups.any { it.id == group.id && it.status == "active" } } == true
    val pane = when {
        permissionsOpen -> Pane.Permissions
        createKind != null -> Pane.Create
        findKind != null -> Pane.Find
        tab == Tab.Groups -> Pane.Groups
        tab == Tab.Channels -> Pane.Channels
        tab == Tab.Settings -> Pane.Settings
        requestsOpen -> Pane.Requests
        else -> Pane.Chats
    }

    BackHandler(enabled = requestsOpen || tab != Tab.Chats) {
        if (requestsOpen && tab == Tab.Chats) requestsOpen = false else tab = Tab.Chats
    }

    val backdrop = rememberGraphicsLayer()
    var backdropOrigin by remember { mutableStateOf(Offset.Zero) }
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Canvas)
            .graphicsLayer {
                translationX = -size.width * 0.18f * covered
                alpha = 1f - 0.3f * covered
            }
            .then(if (model.room != null) Modifier.clearAndSetSemantics {} else Modifier)
            .statusBarsPadding()
            .padding(top = HeaderBarHeight),
    ) {
        val refreshState = rememberPullToRefreshState()
        PullToRefreshBox(
            isRefreshing = refreshing,
            state = refreshState,
            indicator = { RefreshSpinner(refreshState, refreshing, Modifier.align(Alignment.TopCenter)) },
            onRefresh = {
                if (!refreshing) {
                    refreshing = true
                    scope.launch {
                        try { model.pullRefresh() }
                        finally { refreshing = false }
                    }
                }
            },
            modifier = Modifier.fillMaxSize(),
        ) {
        AnimatedContent(
            targetState = pane,
            modifier = Modifier
                .fillMaxSize()
                .onGloballyPositioned { backdropOrigin = it.positionInRoot() }
                .drawWithContent {
                    backdrop.record {
                        drawRect(Canvas)
                        this@drawWithContent.drawContent()
                    }
                    drawLayer(backdrop)
                },
            transitionSpec = {
                val deeper = targetState.inner
                val shallower = initialState.inner
                val motion = softSpring(IntOffset.VisibilityThreshold)
                when {
                    deeper -> (slideInHorizontally(motion) { it / 3 } + fadeIn()) togetherWith
                        (slideOutHorizontally(motion) { -it / 3 } + fadeOut())
                    shallower -> (slideInHorizontally(motion) { -it / 3 } + fadeIn()) togetherWith
                        (slideOutHorizontally(motion) { it / 3 } + fadeOut())
                    else -> {
                        val forward = initialState.order < targetState.order
                        val side = if (forward) 1 else -1
                        val move = spring(dampingRatio = 0.86f, stiffness = 380f, visibilityThreshold = IntOffset.VisibilityThreshold)
                        val grow = spring<Float>(dampingRatio = 0.86f, stiffness = 380f)
                        (slideInHorizontally(move) { it / 4 * side } + fadeIn(tween(240, delayMillis = 40)) + scaleIn(grow, initialScale = 0.94f)) togetherWith
                            (slideOutHorizontally(move) { -it / 6 * side } + fadeOut(tween(180)) + scaleOut(grow, targetScale = 0.92f))
                    }
                }
            },
            label = "pane",
        ) { shown ->
            when (shown) {
                Pane.Find -> FindUserScreen(
                    kind = findKind ?: FindKind.Users,
                    onSearch = model::searchUsers,
                    onSearchRooms = { query, kind -> model.rooms.find(query, kind) },
                    onBack = { findKind = null },
                    onStartChat = { model.startChat(it, user) },
                    onOpenRoom = { model.openPreview(it, user) },
                    onOpenKey = { model.openKey(it, user) },
                )
                Pane.Create -> RoomCreateScreen(
                    kind = createKind ?: "group",
                    known = model.knownPeople,
                    rooms = model.rooms,
                    onSearch = model::searchUsers,
                    onBack = { createKind = null },
                    onCreated = { chat, result ->
                        createKind = null
                        tab = if (chat.kind == "channel") Tab.Channels else Tab.Groups
                        model.roomCreated(chat, user)
                        if (result.skipped > 0) {
                            Toast.makeText(context, "${result.skipped} could not be added", Toast.LENGTH_SHORT).show()
                        }
                    },
                )
                Pane.Requests -> RequestsScreen(
                    model,
                    bottomSpace,
                    restrictedActions,
                    onBack = { requestsOpen = false },
                    onOpenChat = openChat,
                )
                Pane.Chats -> ChatsScreen(
                    model,
                    chatsBottomSpace,
                    chatActions,
                    onOpenRequests = { requestsOpen = true },
                    onOpenChat = openChat,
                    onOpenMessage = { model.openChat(it, user, focusId = it.lastId) },
                )
                Pane.Groups -> RoomsScreen(
                    title = "Groups",
                    kind = "group",
                    icon = R.drawable.ic_groups,
                    emptyText = "No groups yet",
                    rooms = model.groups,
                    model = model,
                    bottomSpace = chatsBottomSpace,
                    actionsFor = roomActions,
                    onOpenChat = openChat,
                    onOpenMessage = { model.openChat(it, user, focusId = it.lastId) },
                    onOpenChannel = { group, channel -> model.openChannel(group, channel, user) },
                    onOpenInfo = { model.openChat(it, user, showInfo = true) },
                    onPermissions = { group, target -> permissionsFor = group to target },
                    onNewGroup = { createKind = "group" },
                )
                Pane.Permissions -> remember { permissionsFor }?.let { (group, target) ->
                    ChannelPermissionsScreen(
                        group = group,
                        target = target,
                        onClose = { permissionsFor = null },
                        onChanged = { model.manageChannels(group.id) {} },
                    )
                }
                Pane.Channels -> RoomsScreen(
                    title = "Channels",
                    kind = "channel",
                    icon = R.drawable.ic_channels,
                    emptyText = "No channels yet",
                    rooms = model.channels,
                    model = model,
                    bottomSpace = chatsBottomSpace,
                    actionsFor = roomActions,
                    onOpenChat = openChat,
                    onOpenMessage = { model.openChat(it, user, focusId = it.lastId) },
                )
                Pane.Settings -> Box(Modifier.fillMaxSize().swipeBack(settingsView != SettingsView.Main)) {
                    SettingsScreen(
                        user = user,
                        view = settingsView,
                        bottomSpace = bottomSpace,
                        onViewChange = {
                            if (it == SettingsView.Main && Route.settingsFromShop) Route.show(Section.Shop)
                            settingsView = it
                        },
                        onLogout = onLogout,
                    )
                }
            }
        }
        }
        FrostedNavigation(backdrop, { backdropOrigin }, Modifier.align(Alignment.BottomCenter))
        AnimatedVisibility(
            visible = (pane == Pane.Chats && !model.searchOpen) || pane == Pane.Groups || pane == Pane.Channels,
            enter = scaleIn(bouncySpring()) + fadeIn(),
            exit = scaleOut() + fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .navigationBarsPadding()
                .padding(end = 10.pageDp, bottom = FindFoot),
        ) {
            FindButton(tab = tab, onChoose = { findKind = it }, onCreate = { createKind = it })
        }
        AnimatedVisibility(
            visible = findKind == null && createKind == null && !permissionsOpen && !(pane == Pane.Chats && model.searchOpen) && (tab != Tab.Settings || settingsView == SettingsView.Main),
            enter = slideInVertically(softSpring(IntOffset.VisibilityThreshold)) { it } + fadeIn(),
            exit = slideOutVertically(softSpring(IntOffset.VisibilityThreshold)) { it } + fadeOut(),
            modifier = Modifier.align(Alignment.BottomCenter),
        ) {
            Dock(active = tab, onChange = { tab = it }, backdrop = backdrop, backdropOrigin = { backdropOrigin })
        }
    }

    if (model.deleting != null) {
        AlertDialog(
            onDismissRequest = model::cancelDelete,
            title = { Text(model.deleting?.takeIf { it.isRoom }?.let { "Delete ${roomLabel(it.kind).lowercase()}?" } ?: "Delete chat?") },
            text = { Text(if (model.deleting?.isRoom == true) "All messages will be deleted for everyone." else "All messages in this chat will be deleted for everyone.") },
            confirmButton = {
                TextButton(onClick = model::confirmDelete) { Text("Yes", color = Danger) }
            },
            dismissButton = {
                TextButton(onClick = model::cancelDelete) { Text("No", color = Ink) }
            },
        )
    }

    model.leaving?.let { leaving ->
        AlertDialog(
            onDismissRequest = model::cancelLeave,
            title = { Text("Leave ${roomLabel(leaving.kind).lowercase()}?") },
            text = { Text("You will leave ${leaving.name}.") },
            confirmButton = {
                TextButton(onClick = model::confirmLeave) { Text("Yes", color = Danger) }
            },
            dismissButton = {
                TextButton(onClick = model::cancelLeave) { Text("No", color = Ink) }
            },
        )
    }

    LaunchedEffect(model.notice) {
        val text = model.notice ?: return@LaunchedEffect
        Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
        model.notice = null
    }

    model.joining?.let { state ->
        JoinPrompt(state, onJoin = { model.confirmJoin(user) }, onClose = model::closeJoin)
    }

    val room = model.room
    val opened = model.openedChat
    AnimatedVisibility(
        visible = room != null && opened != null,
        enter = slideInHorizontally(softSpring(IntOffset.VisibilityThreshold)) { it },
        exit = slideOutHorizontally(softSpring(IntOffset.VisibilityThreshold)) { it },
        modifier = Modifier.clickable(
            interactionSource = remember { MutableInteractionSource() },
            indication = null,
            onClick = {},
        ),
    ) {
        var shown by remember { mutableStateOf(room to opened) }
        if (room != null && opened != null) shown = room to opened
        val (shownRoom, shownChat) = shown
        if (shownRoom != null && shownChat != null) {
            val refreshState = rememberPullToRefreshState()
            PullToRefreshBox(
                isRefreshing = refreshingChat,
                state = refreshState,
                indicator = { RefreshSpinner(refreshState, refreshingChat, Modifier.align(Alignment.TopCenter).padding(top = com.imaginarymarket.app.ui.chat.HeaderSpace + if (shownRoom.pinned != null) com.imaginarymarket.app.ui.chat.PinnedSpace else 0.dp)) },
                onRefresh = {
                    if (!refreshingChat) {
                        refreshingChat = true
                        scope.launch {
                            try { shownRoom.pullRefresh() }
                            finally { refreshingChat = false }
                        }
                    }
                },
                modifier = Modifier.fillMaxSize().swipeBack(),
            ) {
            ChatScreen(
                room = shownRoom,
                chat = shownChat,
                channelName = if (shownChat.kind == "group" && !shownChat.isOrder) model.openChannelName ?: "general" else null,
                selfName = user.name,
                selfPhoto = user.photo,
                selfMuted = user.muted,
                onBack = model::closeChat,
                onToggleMute = { model.toggleMute(shownChat) },
                onDeleteChat = { model.askDelete(shownChat) },
                userId = user.id,
                rooms = model.rooms,
                roomTick = model.roomTick,
                knownPeople = model.knownPeople,
                onSearchPeople = model::searchUsers,
                onRoomChanged = model::refreshNow,
                onLeave = { model.askLeave(shownChat) },
                presence = model.presence,
                channelPermissions = if (shownChat.kind == "group") {
                    model.channelLists[shownChat.id]?.channels?.firstOrNull { it.id == shownRoom.chatId }?.permissions
                } else {
                    null
                },
                forward = ForwardOptions(
                    chats = model.active.filter { !it.peerDeleted && !it.peerDisabled && !it.closed },
                    groups = model.groups.filter { it.status == "active" && !it.closed },
                    channels = model.channels.filter { it.status == "active" && it.canSend && !it.closed },
                    channelLists = model.channelLists,
                    loadChannels = model::loadChannels,
                ),
            )
            }
        }
    }
}

@Composable
private fun FindButton(tab: Tab, onChoose: (FindKind) -> Unit, onCreate: (String) -> Unit, modifier: Modifier = Modifier) {
    val source = remember { MutableInteractionSource() }
    val menu = remember { androidx.compose.animation.core.MutableTransitionState(false) }
    val turn by animateFloatAsState(if (menu.targetState) 1f else 0f, spring(dampingRatio = 0.7f, stiffness = 500f), label = "findTurn")
    val lift = with(androidx.compose.ui.platform.LocalDensity.current) { 66.dp.roundToPx() }
    val close = { menu.targetState = false }
    val fabShape = RoundedCornerShape(15.dp)
    Box(modifier = modifier) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(52.dp)
                .pressScale(source, pressed = 0.92f)
                .glossInk(fabShape, elevation = 6.dp)
                .clickable(interactionSource = source, indication = null) { menu.targetState = !menu.targetState },
        ) {
            Icon(
                painter = painterResource(R.drawable.ic_edit),
                contentDescription = "Find or create",
                tint = OnInkGloss,
                modifier = Modifier.size(23.dp).graphicsLayer { alpha = 1f - turn; rotationZ = turn * 90f; scaleX = 1f - turn * 0.4f; scaleY = 1f - turn * 0.4f },
            )
            Icon(
                painter = painterResource(R.drawable.ic_close),
                contentDescription = null,
                tint = OnInkGloss,
                modifier = Modifier.size(21.dp).graphicsLayer { alpha = turn; rotationZ = (1f - turn) * -90f; scaleX = 0.6f + turn * 0.4f; scaleY = 0.6f + turn * 0.4f },
            )
        }
        if (menu.currentState || menu.targetState) {
            androidx.compose.ui.window.Popup(
                alignment = Alignment.BottomEnd,
                offset = IntOffset(0, -lift),
                onDismissRequest = close,
                properties = androidx.compose.ui.window.PopupProperties(focusable = true),
            ) {
                AnimatedVisibility(
                    visibleState = menu,
                    enter = fadeIn(tween(120)) + scaleIn(spring(dampingRatio = 0.78f, stiffness = 650f), initialScale = 0.8f, transformOrigin = androidx.compose.ui.graphics.TransformOrigin(1f, 1f)),
                    exit = fadeOut(tween(100)) + scaleOut(tween(120), targetScale = 0.88f, transformOrigin = androidx.compose.ui.graphics.TransformOrigin(1f, 1f)),
                ) {
                    Column(
                        modifier = Modifier
                            .width(232.dp)
                            .glassPanel(RoundedCornerShape(14.dp), elevation = 10.dp)
                            .padding(6.dp),
                    ) {
                        FindMenuLabel("Find")
                        val findKinds = when (tab) {
                            Tab.Groups -> listOf(FindKind.Groups)
                            Tab.Channels -> listOf(FindKind.Channels)
                            else -> listOf(FindKind.Users)
                        }
                        findKinds.forEach { kind ->
                            val icon = when (kind) {
                                FindKind.Users -> R.drawable.ic_setting_username
                                FindKind.Groups -> R.drawable.ic_groups
                                FindKind.Channels -> R.drawable.ic_channels
                            }
                            val label = when (kind) {
                                FindKind.Users -> "Find people"
                                FindKind.Groups -> "Find groups"
                                FindKind.Channels -> "Find channels"
                            }
                            FindMenuRow(icon, label) { close(); onChoose(kind) }
                        }
                        Box(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 4.dp).height(0.6.dp).background(BubbleBorder))
                        FindMenuLabel("Create")
                        if (tab != Tab.Channels) FindMenuRow(R.drawable.ic_groups, "New Group") { close(); onCreate("group") }
                        if (tab != Tab.Groups) FindMenuRow(R.drawable.ic_channels, "New Channel") { close(); onCreate("channel") }
                    }
                }
            }
        }
    }
}

@Composable
private fun FindMenuLabel(text: String) {
    Text(
        text = text,
        color = InkMuted,
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(start = 12.dp, top = 6.dp, bottom = 2.dp),
    )
}

@Composable
private fun FindMenuRow(@DrawableRes icon: Int, label: String, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier
            .fillMaxWidth()
            .pressScale(source, pressed = 0.97f)
            .clip(RoundedCornerShape(10.dp))
            .clickable(interactionSource = source, indication = null, onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 7.dp),
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.size(30.dp)) {
            Icon(painterResource(icon), null, tint = InkMuted, modifier = Modifier.size(21.dp))
        }
        Text(label, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
internal fun hasButtonNavigation(): Boolean =
    WindowInsets.tappableElement.getBottom(androidx.compose.ui.platform.LocalDensity.current) > 0

@Composable
internal fun Modifier.aboveButtons(): Modifier = if (hasButtonNavigation()) navigationBarsPadding() else this

@Composable
internal fun FrostedNavigation(backdrop: GraphicsLayer, backdropOrigin: () -> Offset, modifier: Modifier = Modifier) {
    val inset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    if (inset <= 0.dp || !hasButtonNavigation()) return
    val frosted = rememberGraphicsLayer()
    var origin by remember { mutableStateOf(Offset.Zero) }
    val blur = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    Box(modifier
        .fillMaxWidth()
        .height(inset)
        .clip(RoundedCornerShape(0.dp))
        .onGloballyPositioned { origin = it.positionInRoot() }
        .drawBehind {
            val offset = origin - backdropOrigin()
            if (blur) {
                val radius = 10.dp.toPx()
                frosted.renderEffect = BlurEffect(radius, radius, TileMode.Clamp)
                frosted.record { translate(-offset.x, -offset.y) { drawLayer(backdrop) } }
                drawLayer(frosted)
            }
            drawRect(Dock.copy(alpha = if (blur) 0.86f else 0.96f))
        })
}

private val DockHeight = 46.dp
private val DockIconHeight = 22.dp
private val DockPillInset = 2.dp

@Composable
private fun Dock(active: Tab, onChange: (Tab) -> Unit, backdrop: GraphicsLayer, backdropOrigin: () -> Offset, modifier: Modifier = Modifier) {
    val frosted = rememberGraphicsLayer()
    var dockOrigin by remember { mutableStateOf(Offset.Zero) }
    val blurs = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    val dockShape = RoundedCornerShape(16.dp)
    val pillShape = RoundedCornerShape(11.dp)
    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(start = 14.dp, end = 14.dp, bottom = 10.dp)
            .shadow(4.dp, dockShape, ambientColor = SoftShadow, spotColor = SoftShadow)
            .clip(dockShape)
            .onGloballyPositioned { dockOrigin = it.positionInRoot() }
            .drawBehind {
                val shift = dockOrigin - backdropOrigin()
                val radius = 10.dp.toPx()
                if (blurs) frosted.renderEffect = BlurEffect(radius, radius, TileMode.Clamp)
                frosted.record { translate(-shift.x, -shift.y) { drawLayer(backdrop) } }
                drawLayer(frosted)
            }
            .background(Dock.copy(alpha = if (blurs) 0.86f else 0.96f))
            .border(1.dp, BubbleBorder, dockShape)
            .drawWithContent {
                drawContent()
                val lip = 4.dp.toPx()
                drawRect(Brush.verticalGradient(listOf(GlossTopRim, Color.Transparent), startY = 0f, endY = lip))
            }
            .padding(4.dp),
    ) {
        val itemWidth = maxWidth / Tab.entries.size
        val pillWidth = itemWidth * 0.88f
        val pillX by animateDpAsState(
            targetValue = itemWidth * active.ordinal + (itemWidth - pillWidth) / 2,
            animationSpec = spring(dampingRatio = 0.82f, stiffness = 480f),
            label = "dockPill",
        )
        Box(
            modifier = Modifier
                .offset(x = pillX + DockPillInset, y = DockPillInset)
                .width(pillWidth - DockPillInset * 2)
                .height(DockHeight - DockPillInset * 2)
                .shadow(1.dp, pillShape, ambientColor = SoftShadow, spotColor = SoftShadow)
                .clip(pillShape)
                .background(DockPill)
                .border(1.dp, BubbleBorder, pillShape),
        )
        Row(modifier = Modifier.fillMaxWidth()) {
            Tab.entries.forEach { item ->
                val selected = item == active
                val mix by androidx.compose.animation.core.animateFloatAsState(if (selected) 1f else 0f, tween(220), label = "tint")
                val tint = androidx.compose.ui.graphics.lerp(InkMuted, DockAccent, mix)
                val lift by animateFloatAsState(
                    targetValue = if (selected) 1f else 0f,
                    animationSpec = spring(dampingRatio = 0.6f, stiffness = 420f),
                    label = "lift",
                )
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(0.dp, Alignment.CenterVertically),
                    modifier = Modifier
                        .weight(1f)
                        .height(DockHeight)
                        .clip(pillShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { onChange(item) },
                        ),
                ) {
                    Box(contentAlignment = Alignment.Center, modifier = Modifier.height(DockIconHeight)) {
                        Icon(
                            painter = painterResource(item.icon),
                            contentDescription = null,
                            tint = tint,
                            modifier = Modifier.size(21.dp).graphicsLayer {
                                val scale = 1f + 0.08f * lift
                                scaleX = scale
                                scaleY = scale
                            },
                        )
                        if (item == Tab.Settings) {
                            UpdateCount(AppUpdate.unreadUpdateCount, Modifier.align(Alignment.TopEnd).offset(x = 13.dp, y = (-2).dp))
                        }
                    }
                    Text(
                        text = item.label,
                        color = tint,
                        fontSize = 10.sp,
                        lineHeight = 12.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }
    }
}
