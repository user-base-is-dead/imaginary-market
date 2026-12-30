package com.imaginarymarket.app.ui.chats

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.rememberScrollableState
import androidx.compose.foundation.gestures.scrollable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.data.Chat
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Card
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.SoftShadow
import com.imaginarymarket.app.ui.theme.SurfaceStrong

@Composable
fun RequestsScreen(
    model: ChatsViewModel,
    bottomSpace: PaddingValues,
    restrictedActions: (Chat) -> List<ChatAction>,
    onBack: () -> Unit,
    onOpenChat: (Chat) -> Unit,
) {
    var showRestricted by rememberSaveable { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize().scrollable(rememberScrollableState { 0f }, Orientation.Vertical)) {
        ScreenTitle("New & Restricted", model, onBack)
        RequestTabs(showRestricted) { showRestricted = it }
        AnimatedContent(
            targetState = showRestricted,
            transitionSpec = {
                val direction = if (targetState) 1 else -1
                (slideInHorizontally(tween(280)) { it / 4 * direction } + fadeIn(tween(280))) togetherWith
                    (slideOutHorizontally(tween(280)) { -it / 4 * direction } + fadeOut(tween(180)))
            },
            label = "requests",
            modifier = Modifier.fillMaxSize(),
        ) { restricted ->
            if (restricted) {
                ChatList(model.restricted, "No restricted chats", bottomSpace, restrictedActions, withDate = true, emptyHint = "Chats you restrict show up here. They can still message you, but you won't be notified.", emptyIcon = R.drawable.ic_restrict, onOpenChat = onOpenChat)
            } else {
                ChatList(model.requests, "No message requests", bottomSpace, withDate = true, emptyHint = "When someone new messages you, it shows up here first.", emptyIcon = R.drawable.ic_requests, onOpenChat = onOpenChat)
            }
        }
    }
}

@Composable
private fun RequestTabs(showRestricted: Boolean, onChange: (Boolean) -> Unit) {
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 6.dp)
            .height(36.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(SurfaceStrong.copy(alpha = 0.7f))
            .border(1.dp, BubbleBorder, RoundedCornerShape(10.dp))
            .padding(3.dp),
    ) {
        val tabWidth = maxWidth / 2
        val indicatorX by animateDpAsState(
            targetValue = if (showRestricted) tabWidth else 0.dp,
            animationSpec = spring(dampingRatio = 0.85f, stiffness = 520f),
            label = "tab",
        )
        Box(
            modifier = Modifier
                .offset(x = indicatorX)
                .width(tabWidth)
                .fillMaxHeight()
                .shadow(1.dp, RoundedCornerShape(7.dp), ambientColor = SoftShadow, spotColor = SoftShadow)
                .clip(RoundedCornerShape(7.dp))
                .background(if (Appearance.dark) SurfaceStrong else Card)
                .border(1.dp, BubbleBorder, RoundedCornerShape(7.dp)),
        )
        Row(modifier = Modifier.fillMaxSize()) {
            listOf(false to "Message Requests", true to "Restricted").forEach { (restricted, label) ->
                val selected = restricted == showRestricted
                val mix by androidx.compose.animation.core.animateFloatAsState(if (selected) 1f else 0f, tween(220), label = "tabText")
                val color = androidx.compose.ui.graphics.lerp(InkMuted, Ink, mix)
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(7.dp))
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) { onChange(restricted) },
                ) {
                    Text(
                        text = label,
                        color = color,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}
