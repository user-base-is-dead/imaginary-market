package com.imaginarymarket.app.ui.chats

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.data.Chat
import com.imaginarymarket.app.ui.main.PageFoot
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.Danger
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.Panel
import com.imaginarymarket.app.ui.theme.Surface
import com.imaginarymarket.app.ui.theme.SurfaceStrong
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.ui.theme.riseIn
import com.imaginarymarket.app.ui.theme.softSpring

@Composable
fun SearchBar(placeholder: String, onClick: () -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .height(38.dp)
            .clip(shape)
            .background(Surface)
            .border(1.dp, BubbleBorder, shape)
            .pressClickable(onClick = onClick)
            .padding(horizontal = 12.dp),
    ) {
        Icon(painterResource(R.drawable.ic_search), null, tint = InkMuted, modifier = Modifier.size(17.dp))
        Text(placeholder, color = InkMuted, fontSize = 15.sp)
    }
}

@Composable
fun ChatSearchPage(
    model: ChatsViewModel,
    onOpenChat: (Chat) -> Unit,
    onOpenMessage: (Chat) -> Unit,
) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    BackHandler(onBack = model::closeSearch)
    val open: (Chat) -> Unit = { chat ->
        model.remember(chat)
        onOpenChat(chat)
    }
    val openMessage: (Chat) -> Unit = { chat ->
        model.remember(chat)
        onOpenMessage(chat)
    }
    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.padding(start = 8.dp, end = 16.dp, top = 10.dp, bottom = 8.dp),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(38.dp)
                    .clip(CircleShape)
                    .pressClickable(onClick = model::closeSearch),
            ) {
                Icon(painterResource(R.drawable.ic_back), "Back", tint = Ink, modifier = Modifier.size(22.dp))
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .weight(1f)
                    .height(38.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(Panel)
                    .border(1.2.dp, Chroma.copy(alpha = 0.8f), RoundedCornerShape(10.dp))
                    .padding(start = 12.dp, end = 4.dp),
            ) {
                Icon(painterResource(R.drawable.ic_search), null, tint = Chroma, modifier = Modifier.size(17.dp))
                SearchText(
                    value = model.search,
                    placeholder = "Search chats and messages",
                    onChange = { model.search = it },
                    modifier = Modifier
                        .weight(1f)
                        .focusRequester(focus),
                )
                AnimatedVisibility(
                    visible = model.search.isNotEmpty(),
                    enter = fadeIn() + scaleIn(initialScale = 0.6f),
                    exit = fadeOut() + scaleOut(targetScale = 0.6f),
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .pressClickable { model.search = "" },
                    ) {
                        Icon(painterResource(R.drawable.ic_close), "Clear", tint = InkMuted, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
        AnimatedContent(
            targetState = model.search.isNotBlank(),
            transitionSpec = {
                val move = spring(dampingRatio = 0.9f, stiffness = 500f, visibilityThreshold = IntOffset.VisibilityThreshold)
                (slideInVertically(move) { it / 16 } + fadeIn(tween(200, delayMillis = 30))) togetherWith
                    (slideOutVertically(move) { -it / 24 } + fadeOut(tween(120)))
            },
            label = "searchBody",
            modifier = Modifier.fillMaxSize(),
        ) { typing ->
            if (typing) SearchResults(model, PaddingValues(bottom = 24.dp), open, openMessage) else Recents(model, open)
        }
    }
}

@Composable
private fun Recents(model: ChatsViewModel, onOpen: (Chat) -> Unit) {
    val recents = model.recentChats
    var askClear by remember { mutableStateOf(false) }
    if (askClear) {
        AlertDialog(
            onDismissRequest = { askClear = false },
            title = { Text("Clear recent searches?") },
            text = { Text("All recent searches will be removed from this phone.") },
            confirmButton = {
                TextButton(onClick = {
                    askClear = false
                    model.forgetAll()
                }) { Text("Clear all", color = Danger) }
            },
            dismissButton = {
                TextButton(onClick = { askClear = false }) { Text("Cancel", color = Ink) }
            },
        )
    }
    if (recents.isEmpty()) {
        EmptyState(R.drawable.ic_search, "Search your chats", "Find anyone you've chatted with by username, or look for words in your messages.", atTop = true)
        return
    }
    LazyColumn(modifier = Modifier.fillMaxSize().navigationBarsPadding(), contentPadding = PaddingValues(bottom = PageFoot)) {
        item {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.riseIn(0).fillMaxWidth().padding(start = 20.dp, end = 10.dp, top = 6.dp, bottom = 2.dp),
            ) {
                Text("Recent searches", color = Ink, fontSize = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text(
                    text = "Clear all",
                    color = Chroma,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .pressClickable { askClear = true }
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                )
            }
        }
        itemsIndexed(recents, key = { _, chat -> chat.id }) { index, chat ->
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier
                    .animateItem(placementSpec = softSpring(IntOffset.VisibilityThreshold))
                    .riseIn(index + 1)
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp)
                    .clip(RoundedCornerShape(18.dp))
                    .pressClickable { onOpen(chat) }
                    .padding(start = 8.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
            ) {
                Avatar(chat.name, 48.dp, photo = chat.photo, order = chat.isOrder)
                Text(
                    text = chat.name,
                    color = Ink,
                    fontSize = 16.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .pressClickable { model.forget(chat) },
                ) {
                    Icon(painterResource(R.drawable.ic_close), "Remove ${chat.name}", tint = InkMuted, modifier = Modifier.size(18.dp))
                }
            }
        }
    }
}
