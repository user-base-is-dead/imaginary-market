package com.imaginarymarket.app.ui.chat

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.data.ApiError
import com.imaginarymarket.app.data.Chat
import com.imaginarymarket.app.data.OrderRef
import com.imaginarymarket.app.data.RoomMember
import com.imaginarymarket.app.data.RoomRepository
import com.imaginarymarket.app.ui.chats.Avatar
import com.imaginarymarket.app.ui.main.PageFoot
import com.imaginarymarket.app.ui.main.aboveButtons
import com.imaginarymarket.app.ui.main.Shop
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.Panel
import com.imaginarymarket.app.ui.theme.SurfaceStrong
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.ui.theme.riseIn

@Composable
fun OrderInfoScreen(chat: Chat, userId: String, rooms: RoomRepository, onBack: () -> Unit, onToggleMute: () -> Unit) {
    var order by remember(chat.orderItemId) { mutableStateOf<OrderRef?>(null) }
    var members by remember(chat.id) { mutableStateOf(emptyList<RoomMember>()) }

    BackHandler(onBack = onBack)

    LaunchedEffect(chat.orderItemId) {
        try {
            order = rooms.order(chat.orderItemId)
        } catch (_: ApiError) {
        }
    }
    LaunchedEffect(chat.id) {
        try {
            members = rooms.members(chat.id)
        } catch (_: ApiError) {
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Panel)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = {})
            .statusBarsPadding(),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 16.dp, top = 8.dp, bottom = 4.dp),
        ) {
            Box(contentAlignment = Alignment.Center, modifier = Modifier.size(40.dp).clip(CircleShape).pressClickable(onClick = onBack)) {
                Icon(painterResource(R.drawable.ic_back), "Back", tint = Ink)
            }
            Text("Order Info", color = Ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
        }
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .weight(1f)
                .aboveButtons()
                .verticalScroll(rememberScrollState())
                .navigationBarsPadding()
                .padding(start = 14.dp, end = 14.dp, top = 14.dp, bottom = PageFoot),
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier.riseIn(0).fillMaxWidth().padding(bottom = 8.dp),
            ) {
                Avatar(chat.name, 104.dp, order = true)
                Text(
                    text = chat.name,
                    color = Ink,
                    fontSize = 24.sp,
                    lineHeight = 29.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(top = 10.dp),
                )
                Text(order?.let { "Order ${it.code}" }.orEmpty(), color = InkMuted, fontSize = 15.sp)
            }
            InfoCard(order = 1) { InfoRow(chat.about, "About this chat") }
            InfoCard(order = 2) {
                order?.let { found -> ActionRow(R.drawable.ic_order, "Open order", Ink) { Shop.open(found.link) } }
                ActionRow(if (chat.muted) R.drawable.ic_bell else R.drawable.ic_mute, if (chat.muted) "Unmute" else "Mute", Ink, onToggleMute)
            }
            InfoCard(order = 3) {
                Text(
                    text = "In this chat",
                    color = InkMuted,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(start = 12.dp, top = 6.dp, bottom = 4.dp),
                )
                members.forEach { member ->
                    val self = member.id == userId
                    MemberLine(
                        name = member.name + if (self) " (You)" else "",
                        hint = "",
                        role = order?.let { if (it.buying == self) "Buyer" else "Seller" }.orEmpty(),
                        avatar = { Avatar(member.name, 40.dp, disabled = member.disabled, deleted = member.deleted, photo = member.photo) },
                        onClick = if (member.deleted) null else ({ Shop.open("/u/${member.username}") }),
                    )
                }
                MemberLine(
                    name = "Imaginary Market",
                    hint = "The team can read this chat and answer",
                    role = "",
                    avatar = { Avatar("Imaginary Market", 40.dp, photo = TEAM_PHOTO) },
                    onClick = null,
                )
            }
        }
    }
}

@Composable
private fun MemberLine(name: String, hint: String, role: String, avatar: @Composable () -> Unit, onClick: (() -> Unit)?) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .then(if (onClick != null) Modifier.pressClickable(onClick = onClick) else Modifier)
            .padding(horizontal = 10.dp, vertical = 8.dp),
    ) {
        avatar()
        Column(modifier = Modifier.weight(1f)) {
            Text(name, color = Ink, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (hint.isNotEmpty()) Text(hint, color = InkMuted, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (role.isNotEmpty()) {
            Text(
                text = role,
                color = InkMuted,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(SurfaceStrong).padding(horizontal = 9.dp, vertical = 3.dp),
            )
        }
    }
}
