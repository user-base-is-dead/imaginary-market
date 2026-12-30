package com.imaginarymarket.app.ui.chats

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.rememberScrollableState
import androidx.compose.foundation.gestures.scrollable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.data.Chat
import com.imaginarymarket.app.ui.theme.tintOr
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.DockAccent
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.Inter
import com.imaginarymarket.app.ui.theme.MutedBadge
import com.imaginarymarket.app.ui.theme.Panel
import com.imaginarymarket.app.ui.theme.SkeletonRows
import com.imaginarymarket.app.ui.theme.Surface
import com.imaginarymarket.app.ui.theme.SurfaceStrong
import com.imaginarymarket.app.ui.theme.glossPrimary
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.ui.theme.riseIn
import com.imaginarymarket.app.ui.theme.softSpring
import kotlinx.coroutines.delay

private const val INTRO_FOR = 650L
private const val SNIPPET_LEAD = 24
private val TitleHeight = 50.dp

@Composable
fun ChatsScreen(
    model: ChatsViewModel,
    bottomSpace: PaddingValues,
    actionsFor: (Chat) -> List<ChatAction>,
    onOpenRequests: () -> Unit,
    onOpenChat: (Chat) -> Unit,
    onOpenMessage: (Chat) -> Unit,
) {
    LaunchedEffect(model.wantSearch) {
        if (!model.wantSearch) return@LaunchedEffect
        model.wantSearch = false
        model.openSearch()
    }
    var ordersOnly by rememberSaveable { mutableStateOf(false) }

    AnimatedContent(
        targetState = model.searchOpen,
        transitionSpec = {
            val move = spring(dampingRatio = 1f, stiffness = 520f, visibilityThreshold = IntOffset.VisibilityThreshold)
            if (targetState) {
                (slideInVertically(move) { it / 40 } + fadeIn(tween(220, delayMillis = 60))) togetherWith
                    fadeOut(tween(120))
            } else {
                fadeIn(tween(220, delayMillis = 60)) togetherWith
                    (slideOutVertically(move) { it / 40 } + fadeOut(tween(120)))
            }
        },
        label = "chatSearch",
        modifier = Modifier.fillMaxSize(),
    ) { open ->
        if (open) {
            ChatSearchPage(model, onOpenChat, onOpenMessage)
        } else {
            val listed = if (ordersOnly) model.orders else model.active
            var selectedIds by remember(ordersOnly) { mutableStateOf<Set<String>>(emptySet()) }
            LaunchedEffect(listed) {
                selectedIds = selectedIds.intersect(listed.map { it.id }.toSet())
            }
            Column(modifier = Modifier.fillMaxSize().scrollable(rememberScrollableState { 0f }, Orientation.Vertical)) {
                if (selectedIds.isNotEmpty()) {
                    BackHandler { selectedIds = emptySet() }
                    ChatSelectionBar(
                        chats = listed.filter { it.id in selectedIds },
                        allChats = listed,
                        actionsFor = actionsFor,
                        onClear = { selectedIds = emptySet() },
                        onSelectAll = { selectedIds = listed.map { it.id }.toSet() },
                        modifier = Modifier.fillMaxWidth().height(TitleHeight),
                    )
                } else {
                    Spacer(Modifier.height(8.dp))
                    SearchBar("Search your chats", model::openSearch)
                }
                Folders(model, ordersOnly) { ordersOnly = it }
                RequestsRow(model.requests.size, onOpenRequests)
                SyncFailure(model)
                when {
                    model.syncError.isNotEmpty() && model.active.isEmpty() -> Unit
                    model.loading -> SkeletonRows()
                    model.failed && model.active.isEmpty() -> Centered {
                        Text("Cannot reach the server. Check your connection.", color = InkMuted, fontSize = 14.sp)
                    }
                    else -> ChatList(
                        chats = listed,
                        empty = if (ordersOnly) "No order chats yet" else "No chats yet",
                        emptyHint = if (ordersOnly) "Open an order you bought or sold and press Chat. The talk about it stays here."
                        else "Tap the pencil button below to find people by their username",
                        emptyIcon = if (ordersOnly) R.drawable.ic_order else R.drawable.ic_chats,
                        bottomSpace = bottomSpace,
                        actionsFor = actionsFor,
                        selectedIds = selectedIds,
                        onToggleSelection = { chat ->
                            selectedIds = if (chat.id in selectedIds) selectedIds - chat.id else selectedIds + chat.id
                        },
                        onSelect = { chat -> selectedIds = selectedIds + chat.id },
                        onOpenChat = onOpenChat,
                    )
                }
            }
        }
    }
}

private fun snippet(text: String, needle: String): String {
    val index = text.indexOf(needle, ignoreCase = true)
    return if (index > SNIPPET_LEAD) "…${text.substring(index - SNIPPET_LEAD + 4)}" else text
}

@Composable
fun SearchResults(
    model: ChatsViewModel,
    bottomSpace: PaddingValues,
    onOpenChat: (Chat) -> Unit,
    onOpenMessage: (Chat) -> Unit,
    kind: String? = null,
) {
    val needle = model.searchNeedle
    val fits: (Chat) -> Boolean = { kind == null || (it.kind == kind && !it.isOrder) }
    val chats = model.chatResults.filter(fits)
    val messages = model.messageResults.filter(fits)
    if (chats.isEmpty() && messages.isEmpty()) {
        EmptyState(R.drawable.ic_search, "No results", "Nothing matches “${needle.trim()}”. Try a different name or word.", atTop = true)
        return
    }
    LazyColumn(modifier = Modifier.fillMaxSize().padding(top = 4.dp), contentPadding = bottomSpace) {
        if (chats.isNotEmpty()) item { SectionTitle("Chats") }
        items(chats, key = { "chat-${it.id}" }) { chat ->
            val byName = chat.name.contains(needle, ignoreCase = true)
            ChatRow(
                chat = chat,
                actionsFor = null,
                needle = needle,
                preview = if (byName) chat.lastText else "@${chat.username}",
                onClick = { onOpenChat(chat) },
            )
        }
        if (messages.isNotEmpty()) item { SectionTitle("Messages") }
        items(messages, key = { "message-${it.id}" }) { chat ->
            ChatRow(
                chat = chat,
                actionsFor = null,
                needle = needle,
                preview = snippet(chat.lastText.orEmpty(), needle),
                onClick = { onOpenMessage(chat) },
            )
        }
    }
}

@Composable
fun SyncFailure(model: ChatsViewModel) {
    if (model.syncError.isEmpty()) return
    Column(Modifier.fillMaxWidth().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(model.syncError, color = InkMuted)
        androidx.compose.material3.TextButton(onClick = model::refreshNow) { Text("Retry", color = DockAccent) }
    }
}

@Composable
fun ScreenTitle(title: String, model: ChatsViewModel, onBack: (() -> Unit)? = null) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier
            .fillMaxWidth()
            .height(TitleHeight)
            .padding(start = if (onBack == null) 18.dp else 8.dp, end = 16.dp, top = 10.dp),
    ) {
        if (onBack != null) {
            Box(contentAlignment = Alignment.Center, modifier = Modifier.size(38.dp).clip(CircleShape).pressClickable(onClick = onBack)) {
                Icon(painterResource(R.drawable.ic_back), "Back", tint = Ink, modifier = Modifier.size(22.dp))
            }
        }
        Text(
            text = model.syncLabel.ifEmpty { title },
            color = Ink,
            fontSize = if (onBack == null) 28.sp else 20.5.sp,
            letterSpacing = (-0.02).em,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
        )
    }
}

@Composable
fun ChatList(
    chats: List<Chat>,
    empty: String,
    bottomSpace: PaddingValues,
    actionsFor: ((Chat) -> List<ChatAction>)? = null,
    emptyHint: String? = null,
    emptyIcon: Int = R.drawable.ic_chats,
    withDate: Boolean = false,
    intro: Boolean = true,
    selectedIds: Set<String> = emptySet(),
    onToggleSelection: (Chat) -> Unit = {},
    onSelect: (Chat) -> Unit = {},
    onOpenChat: (Chat) -> Unit,
) {
    var introDone by remember { mutableStateOf(!intro) }
    LaunchedEffect(Unit) {
        delay(INTRO_FOR)
        introDone = true
    }
    if (chats.isEmpty()) {
        EmptyState(emptyIcon, empty, emptyHint)
        return
    }
    LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = bottomSpace) {
        itemsIndexed(chats, key = { _, chat -> chat.id }) { index, chat ->
            ChatRow(
                chat = chat,
                actionsFor = actionsFor,
                selected = chat.id in selectedIds,
                onLongPress = if (actionsFor == null) null else ({ onSelect(chat) }),
                withDate = withDate,
                modifier = Modifier
                    .animateItem(placementSpec = softSpring(IntOffset.VisibilityThreshold))
                    .riseIn(if (introDone) null else index),
                onClick = {
                    if (selectedIds.isNotEmpty()) onToggleSelection(chat) else onOpenChat(chat)
                },
            )
        }
    }
}

@Composable
private fun ChatSelectionBar(
    chats: List<Chat>,
    allChats: List<Chat>,
    actionsFor: (Chat) -> List<ChatAction>,
    onClear: () -> Unit,
    onSelectAll: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val actionSets = chats.map { chat -> actionsFor(chat).filter { !it.danger && it.label != "Copy ID" } }
    val commonLabels = actionSets.firstOrNull().orEmpty().map { it.label }
        .filter { label -> actionSets.all { actions -> actions.any { it.label == label } } }
    val commonActions = commonLabels.map { label ->
        label to chats.map { chat -> actionsFor(chat).first { it.label == label } }
    }
    val visibleActions = commonActions.take(2)

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        modifier = modifier.fillMaxWidth().pointerInput(Unit) {}.padding(horizontal = 12.dp),
    ) {
        androidx.compose.material3.IconButton(onClick = onClear) {
            Icon(painterResource(R.drawable.ic_close), "Clear selection", tint = Ink)
        }
        Text(
            text = "${chats.size} selected",
            color = Ink,
            fontSize = 18.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.weight(1f),
        )
        visibleActions.forEach { (label, actions) ->
            val icon = actions.first().icon
            if (icon != null) {
                androidx.compose.material3.IconButton(onClick = {
                    actions.forEach { it.onClick() }
                    onClear()
                }) {
                    Icon(painterResource(icon), label, tint = icon.tintOr(Ink))
                }
            } else {
                Text(
                    text = label,
                    color = DockAccent,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.pressClickable {
                        actions.forEach { it.onClick() }
                        onClear()
                    }.padding(horizontal = 4.dp, vertical = 8.dp),
                )
            }
        }
        Box {
            androidx.compose.material3.IconButton(onClick = { menuOpen = true }) {
                Icon(painterResource(R.drawable.ic_more), "Selection actions", tint = Ink)
            }
            if (menuOpen) DropdownMenu(
                expanded = true,
                onDismissRequest = { menuOpen = false },
                shape = RoundedCornerShape(16.dp),
                containerColor = Panel,
            ) {
                if (chats.size < allChats.size) {
                    DropdownMenuItem(
                        text = { Text("Select all", color = Ink) },
                        onClick = { menuOpen = false; onSelectAll() },
                    )
                }
                commonActions.drop(2).forEach { (label, actions) ->
                    DropdownMenuItem(
                        text = { Text(label, color = Ink) },
                        onClick = {
                            menuOpen = false
                            actions.forEach { it.onClick() }
                            onClear()
                        },
                    )
                }
                if (chats.size == 1) {
                    actionsFor(chats.first()).filter { it.danger || it.label == "Copy ID" }.forEach { action ->
                        DropdownMenuItem(
                            text = { Text(action.label, color = if (action.danger) com.imaginarymarket.app.ui.theme.Danger else Ink) },
                            onClick = { menuOpen = false; action.onClick(); onClear() },
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun EmptyState(@androidx.annotation.DrawableRes icon: Int, title: String, hint: String? = null, atTop: Boolean = false) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = if (atTop) Arrangement.Top else Arrangement.Center,
        modifier = Modifier.fillMaxSize().padding(horizontal = 40.dp).padding(top = if (atTop) 56.dp else 0.dp, bottom = 60.dp),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .riseIn(0)
                .size(84.dp)
                .drawBehind {
                    // What isn't there yet has a dashed outline, as on the site (components/art/Dashed.tsx).
                    val line = 2.5.dp.toPx()
                    val dash = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx()))
                    drawCircle(Ink.copy(alpha = 0.45f), size.minDimension / 2 - line / 2, style = Stroke(line, pathEffect = dash))
                },
        ) {
            Icon(painterResource(icon), null, tint = icon.tintOr(Chroma), modifier = Modifier.size(38.dp))
        }
        Text(
            text = title,
            color = Ink,
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            modifier = Modifier.riseIn(1).padding(top = 16.dp),
        )
        if (hint != null) {
            Text(
                text = hint,
                color = InkMuted,
                fontSize = 15.sp,
                lineHeight = 21.sp,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                modifier = Modifier.riseIn(2).padding(top = 8.dp),
            )
        }
    }
}

@Composable
fun Centered(content: @Composable () -> Unit) {
    Box(contentAlignment = Alignment.Center, modifier = Modifier.fillMaxSize().padding(24.dp)) {
        content()
    }
}

@Composable
fun SearchBox(value: String, placeholder: String, focus: FocusRequester? = null, onChange: (String) -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .height(38.dp)
            .clip(shape)
            .background(Surface)
            .border(1.dp, BubbleBorder, shape)
            .padding(horizontal = 12.dp),
    ) {
        Icon(
            painter = painterResource(R.drawable.ic_search),
            contentDescription = null,
            tint = InkMuted,
            modifier = Modifier.size(17.dp),
        )
        SearchText(
            value = value,
            placeholder = placeholder,
            onChange = onChange,
            modifier = Modifier
                .weight(1f)
                .then(if (focus != null) Modifier.focusRequester(focus) else Modifier),
        )
    }
}

@Composable
private fun RequestsRow(count: Int, onClick: () -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 8.dp, end = 8.dp, top = 2.dp)
            .clip(RoundedCornerShape(16.dp))
            .pressClickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 8.dp),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(Chroma.copy(alpha = 0.12f))
                .border(1.dp, Chroma.copy(alpha = 0.22f), CircleShape),
        ) {
            Icon(painterResource(R.drawable.ic_requests), null, tint = R.drawable.ic_requests.tintOr(Chroma), modifier = Modifier.size(21.dp))
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text("Message Requests", color = Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            Text(
                text = when (count) {
                    0 -> "New & Restricted chats"
                    1 -> "1 new request"
                    else -> "$count new requests"
                },
                color = InkMuted,
                fontSize = 14.sp,
            )
        }
        if (count > 0) CountBadge(count)
        Icon(painterResource(R.drawable.ic_chevron), null, tint = com.imaginarymarket.app.ui.theme.MutedIcon, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun Folders(model: ChatsViewModel, ordersOnly: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp),
    ) {
        FolderPill("General", model.unreadChats, chosen = !ordersOnly) { onChange(false) }
        FolderPill("Orders", model.unreadOrders, chosen = ordersOnly) { onChange(true) }
    }
}

@Composable
private fun FolderPill(label: String, count: Int, chosen: Boolean, onClick: () -> Unit) {
    val shape = CircleShape
    val styling = if (chosen) {
        Modifier.glossPrimary(shape, elevation = 2.dp)
    } else {
        Modifier.clip(shape).background(SurfaceStrong.copy(alpha = 0.72f)).border(1.dp, BubbleBorder, shape)
    }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .height(30.dp)
            .then(styling)
            .pressClickable(onClick = onClick)
            .padding(horizontal = 12.dp),
    ) {
        Text(label, color = if (chosen) Color.White else InkMuted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        if (count > 0) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .height(18.dp)
                    .defaultMinSize(minWidth = 18.dp)
                    .clip(CircleShape)
                    .background(if (chosen) Color.White else MutedBadge)
                    .padding(horizontal = 4.dp),
            ) {
                Text(formatCount(count), color = if (chosen) Chroma else InkMuted, fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
fun SearchText(
    value: String,
    placeholder: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    fontSize: TextUnit = 16.sp,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
) {
    val style = TextStyle(color = Ink, fontFamily = Inter, fontSize = fontSize, lineHeight = fontSize * 1.3f)
    BasicTextField(
        value = value,
        onValueChange = onChange,
        singleLine = true,
        textStyle = style,
        cursorBrush = SolidColor(Chroma),
        keyboardOptions = keyboardOptions,
        modifier = modifier,
        decorationBox = { field ->
            Box(contentAlignment = Alignment.CenterStart, modifier = Modifier.fillMaxWidth()) {
                if (value.isEmpty()) {
                    Text(
                        text = placeholder,
                        style = style.copy(color = InkMuted),
                        maxLines = 1,
                    )
                }
                field()
            }
        },
    )
}
