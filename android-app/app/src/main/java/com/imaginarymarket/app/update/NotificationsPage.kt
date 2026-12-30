package com.imaginarymarket.app.update

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import com.imaginarymarket.app.ui.main.Shop
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.ui.chat.dayLabel
import com.imaginarymarket.app.ui.chat.sameDay
import com.imaginarymarket.app.ui.main.PageFoot
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Canvas
import com.imaginarymarket.app.ui.theme.Card
import com.imaginarymarket.app.ui.theme.DockAccent
import com.imaginarymarket.app.ui.theme.DockPill
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.SurfaceStrong
import com.imaginarymarket.app.ui.theme.glassPanel
import com.imaginarymarket.app.ui.theme.glossGhost
import com.imaginarymarket.app.ui.theme.introOrder
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.ui.theme.rememberIntro
import com.imaginarymarket.app.ui.theme.riseIn
import com.imaginarymarket.app.ui.theme.softSpring
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private sealed interface AlertRow {
    val key: String
}

private data class AlertDay(val label: String, val at: Long) : AlertRow {
    override val key get() = "day-$at"
}

private data class AlertItem(val alert: AppAlert, val fresh: Boolean) : AlertRow {
    override val key get() = alert.id
}

@Composable
internal fun NotificationsPage(inbox: AccountInbox) {
    AnimatedVisibility(
        visible = AppUpdate.pageOpen,
        enter = slideInHorizontally(softSpring(IntOffset.VisibilityThreshold)) { it } + fadeIn(),
        exit = slideOutHorizontally(softSpring(IntOffset.VisibilityThreshold)) { it } + fadeOut(),
    ) {
        val entries = inbox.entries()
        val scope = rememberCoroutineScope()
        var tab by remember { mutableStateOf(InboxTab.entries.firstOrNull { section -> entries.any { it.tab == section && it.fresh } }
            ?: entries.firstOrNull()?.tab ?: InboxTab.Actions) }
        BackHandler { AppUpdate.pageOpen = false }
        val rows = remember(entries, tab) {
            buildList<AlertRow> {
                var previous: Long? = null
                entries.filter { it.tab == tab }.forEach { alert ->
                    if (previous == null || !sameDay(previous!!, alert.at)) add(AlertDay(dayLabel(alert.at), alert.at))
                    add(AlertItem(alert, alert.fresh))
                    previous = alert.at
                }
            }
        }
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Canvas)
                .pressClickable {},
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(start = 8.dp, end = 16.dp, top = 8.dp, bottom = 8.dp),
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .pressClickable { AppUpdate.pageOpen = false },
                ) {
                    Icon(painterResource(R.drawable.ic_back), "Back", tint = Ink)
                }
                Text("Notifications", color = Ink, fontSize = 24.sp, letterSpacing = (-0.02).em, fontWeight = FontWeight.Bold)
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 6.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(SurfaceStrong.copy(alpha = 0.72f))
                    .border(1.dp, BubbleBorder, RoundedCornerShape(10.dp))
                    .padding(3.dp),
                horizontalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                InboxTab.entries.forEach { section ->
                    val count = entries.count { it.tab == section && it.fresh }
                    val selected = section == tab
                    val itemShape = RoundedCornerShape(7.dp)
                    Box(
                        Modifier
                            .weight(1f)
                            .then(if (selected) Modifier.glossGhost(itemShape) else Modifier.clip(itemShape))
                            .pressClickable { tab = section }
                            .padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(section.label + if (count > 0) " ($count)" else "", color = if (selected) DockAccent else InkMuted,
                            fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            if (inbox.failed) Text("Could not sync notifications", color = InkMuted, modifier = Modifier.padding(12.dp))
            if (entries.any { it.tab == tab && it.fresh }) {
                Text("Mark section as read", color = DockAccent,
                    modifier = Modifier.pressClickable { val selected = tab; scope.launch { inbox.read(selected) } }.padding(16.dp))
            }
            if (rows.isEmpty()) {
                Box(contentAlignment = Alignment.Center, modifier = Modifier.fillMaxSize().padding(24.dp)) {
                    val hint = when (tab) {
                        InboxTab.Actions -> "Nothing needs your attention."
                        InboxTab.Stores -> "New products from stores you follow will appear here."
                        InboxTab.Updates -> "No updates yet."
                    }
                    Text(hint, color = InkMuted, fontSize = 15.sp)
                }
                return@Column
            }
            val intro = rememberIntro()
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = PageFoot),
                modifier = Modifier.fillMaxSize().navigationBarsPadding(),
            ) {
                itemsIndexed(rows, key = { _, it -> it.key }) { index, row ->
                    Box(Modifier.riseIn(index.introOrder(intro))) {
                        when (row) {
                            is AlertDay -> Text(
                                text = row.label,
                                color = InkMuted,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(start = 4.dp, top = 10.dp),
                            )
                            is AlertItem -> AlertCard(row.alert, row.fresh)
                        }
                    }
                }
            }
        }
    }
}

private val stampFormat by lazy { SimpleDateFormat("dd/MM/yy · HH:mm", Locale.getDefault()) }

@Composable
private fun AlertCard(alert: AppAlert, fresh: Boolean) {
    Column(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .fillMaxWidth()
            .glassPanel(RoundedCornerShape(14.dp), highlight = if (fresh) DockAccent.copy(alpha = 0.45f) else null)
            .padding(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(SurfaceStrong)
                    .border(1.dp, BubbleBorder, RoundedCornerShape(10.dp)),
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_bell),
                    contentDescription = null,
                    tint = DockAccent,
                    modifier = Modifier.size(20.dp),
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = alert.title,
                        color = Ink,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (fresh) Tag("New", DockAccent)
                }
                Text(
                    text = "Notice · " + remember(alert.at) { stampFormat.format(Date(alert.at)) },
                    color = InkMuted,
                    fontSize = 13.sp,
                )
            }
        }
        Text(alert.body, color = Ink, fontSize = 15.sp, lineHeight = 21.sp)
        if (alert.path != null) {
            Text(if (alert.tab == InboxTab.Stores) "View product" else "Open details", color = DockAccent, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.pressClickable { AppUpdate.pageOpen = false; Shop.open(alert.path) }.padding(vertical = 8.dp))
        } else if (alert.tab == InboxTab.Stores) {
            Text("Currently unavailable", color = InkMuted)
        }
    }
}

@Composable
private fun Tag(label: String, color: androidx.compose.ui.graphics.Color) {
    Text(
        text = label,
        color = color,
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
        modifier = Modifier
            .clip(RoundedCornerShape(5.dp))
            .background(SurfaceStrong)
            .padding(horizontal = 7.dp, vertical = 2.dp),
    )
}
