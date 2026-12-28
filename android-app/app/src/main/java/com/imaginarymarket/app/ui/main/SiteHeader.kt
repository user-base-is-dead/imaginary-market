package com.imaginarymarket.app.ui.main

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.imaginarymarket.app.R
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.CountRed
import com.imaginarymarket.app.ui.theme.Ember
import com.imaginarymarket.app.ui.theme.HeaderLine
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkSoft
import com.imaginarymarket.app.ui.theme.OnFab
import com.imaginarymarket.app.ui.theme.Panel
import com.imaginarymarket.app.ui.theme.SwitchBox
import com.imaginarymarket.app.ui.theme.SwitchOn
import com.imaginarymarket.app.ui.theme.TitleWeight
import com.imaginarymarket.app.ui.theme.pageDp
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.update.AppUpdate

private const val MOST_SHOWN = 99

internal val HeaderBarHeight = 59.pageDp

internal val SupportRoom = 48.pageDp

internal val PageFoot = 158.pageDp

internal val PageFootOverButton = 92.pageDp

object SupportSpot {
    var covered by mutableStateOf(false)
    var walletOver by mutableStateOf(false)
}

private val HeaderText = TextStyle(
    letterSpacing = (-0.01).em,
    textMotion = TextMotion.Animated,
    lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
)

@Composable
internal fun keyboardUp(): Boolean {
    val density = LocalDensity.current
    val keyboard = WindowInsets.ime
    val bars = WindowInsets.navigationBars
    val up by remember(density, keyboard, bars) { derivedStateOf { keyboard.getBottom(density) > bars.getBottom(density) } }
    return up
}

@Composable
internal fun PageSizes(content: @Composable () -> Unit) {
    val density = LocalContext.current.resources.displayMetrics.density
    CompositionLocalProvider(LocalDensity provides Density(density, 1f), content = content)
}

@Composable
fun SiteHeader(section: Section, unread: Int, shade: Float, modifier: Modifier = Modifier) = PageSizes {
    Column(modifier.fillMaxWidth().shaded(shade).background(Panel).pointerInput(Unit) {}.statusBarsPadding()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth().height(58.dp).padding(start = 16.dp, end = 8.dp),
        ) {
            Image(
                painter = painterResource(R.drawable.mark),
                contentDescription = "Imaginary Market",
                modifier = Modifier.size(32.dp).quietClickable(Shop::home),
            )
            Row(Modifier.padding(start = 8.dp).background(SwitchBox, RoundedCornerShape(12.dp)).padding(3.dp)) {
                Section.entries.forEach { item ->
                    SwitchItem(Shop.labels[item.ordinal], item == section, if (item == Section.Chats) unread else 0) { Route.show(item) }
                }
            }
            Spacer(Modifier.weight(1f))
            StoreChip(hasStore = Shop.storeId.isNotEmpty(), alert = Shop.storeNeedsReply) { Shop.open("/sell") }
            Spacer(Modifier.width(4.dp))
            HeaderTool(R.drawable.ic_header_bell, "Notifications", 21.dp, AppUpdate.unread) { AppUpdate.pageOpen = !AppUpdate.pageOpen }
            Spacer(Modifier.width(2.dp))
            HeaderTool(R.drawable.ic_header_user, "Account", 20.dp) { if (section == Section.Chats) Route.openSettings() else Shop.open("/profile") }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(HeaderLine))
    }
}

private fun Modifier.shaded(amount: Float) = if (amount == 0f) this else drawWithContent {
    drawContent()
    drawRect(Color.Black.copy(alpha = amount))
}

@Composable
private fun SwitchItem(label: String, chosen: Boolean, unread: Int, onClick: () -> Unit) {
    val shape = RoundedCornerShape(9.dp)
    val lift = if (chosen && !Appearance.dark) {
        Modifier.dropShadow(shape, Shadow(radius = 3.dp, color = Color(0x24282014), offset = DpOffset(0.dp, 1.dp)))
    } else {
        Modifier
    }
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .zIndex(if (unread > 0) 1f else 0f)
            .height(36.dp)
            .then(lift)
            .background(if (chosen) SwitchOn else Color.Transparent, shape)
            .quietClickable(onClick)
            .semantics {
                selected = chosen
                contentDescription = if (unread > 0) "$label, $unread unread" else label
            }
            .padding(horizontal = 8.76.dp),
    ) {
        Text(label, color = if (chosen) Ink else InkSoft, fontSize = 13.sp, lineHeight = 18.sp, fontWeight = TitleWeight, maxLines = 1, softWrap = false, style = LocalTextStyle.current.merge(HeaderText))
        if (unread > 0) HeaderCount(if (unread > MOST_SHOWN) "$MOST_SHOWN+" else "$unread", Modifier.align(Alignment.TopEnd).offset(16.dp, (-7).dp))
    }
}

@Composable
private fun HeaderCount(text: String, modifier: Modifier = Modifier) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier.height(19.dp).widthIn(min = 19.dp).background(CountRed, CircleShape).padding(horizontal = 5.dp),
    ) {
        Text(text, color = Color.White, fontSize = 11.5.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false, style = LocalTextStyle.current.merge(HeaderText))
    }
}

@Composable
private fun StoreChip(hasStore: Boolean, alert: Boolean, onClick: () -> Unit) {
    val label = if (hasStore) "Store" else "Sell"
    Box {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .height(34.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(Ember.copy(alpha = 0.14f))
                .pressClickable(onClick = onClick)
                .padding(horizontal = 10.dp),
        ) {
            Icon(
                painterResource(R.drawable.ic_row_store),
                contentDescription = label,
                tint = Ember,
                modifier = Modifier.size(16.dp),
            )
            Spacer(Modifier.width(4.dp))
            Text(
                text = label,
                color = Ember,
                fontSize = 12.5.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                softWrap = false,
                style = LocalTextStyle.current.merge(HeaderText),
            )
        }
        if (alert) {
            HeaderCount("!", Modifier.align(Alignment.TopEnd).offset(x = 4.dp, y = (-5).dp))
        }
    }
}

@Composable
private fun HeaderTool(@DrawableRes icon: Int, label: String, size: Dp, count: Int = 0, onClick: () -> Unit) {
    Box(contentAlignment = Alignment.Center, modifier = Modifier.size(42.dp).clip(RoundedCornerShape(8.dp)).pressClickable(onClick = onClick)) {
        Icon(painterResource(icon), label, tint = Ink, modifier = Modifier.size(size))
        if (count > 0) HeaderCount(if (count > 9) "9+" else "$count", Modifier.align(Alignment.TopEnd).offset(0.dp, 1.dp))
    }
}

@Composable
fun SupportButton(modifier: Modifier = Modifier) = PageSizes {
    Box(modifier.navigationBarsPadding().padding(end = 12.dp, bottom = 96.dp).size(50.dp)) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxSize()
                .dropShadow(CircleShape, Shadow(radius = 18.dp, color = Color(0x4723190F), offset = DpOffset(0.dp, 8.dp)))
                .background(Ember, CircleShape)
                .clip(CircleShape)
                .quietClickable(Shop::openSupport),
        ) {
            Icon(painterResource(R.drawable.ic_support), "Support", tint = Color.White, modifier = Modifier.size(22.dp))
            if (Shop.supportOnline) {
                Box(Modifier.align(Alignment.BottomEnd).padding(8.dp).size(8.dp).background(Color(0xFF7BED9F), CircleShape))
            }
        }
        if (Shop.supportUnread > 0) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .offset(4.dp, (-6).dp)
                    .height(18.dp)
                    .widthIn(min = 21.dp)
                    .background(Ink, CircleShape)
                    .padding(horizontal = 6.dp),
            ) {
                Text("${Shop.supportUnread}", color = OnFab, fontSize = 11.5.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false, style = LocalTextStyle.current.merge(HeaderText))
            }
        }
    }
}

@Composable
private fun Modifier.quietClickable(onClick: () -> Unit): Modifier =
    clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClick)
