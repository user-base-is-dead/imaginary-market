package com.imaginarymarket.app.ui.settings

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat
import com.imaginarymarket.app.MarketApp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.alerts.MessageAlerts
import com.imaginarymarket.app.alerts.Push
import com.imaginarymarket.app.data.ApiError
import com.imaginarymarket.app.data.User
import com.imaginarymarket.app.ui.chats.Avatar
import com.imaginarymarket.app.ui.chats.remotePhoto
import com.imaginarymarket.app.ui.main.Shop
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Card
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.Danger
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.MutedIcon
import com.imaginarymarket.app.ui.theme.SmoothSwitch
import com.imaginarymarket.app.ui.theme.StyleChoice
import com.imaginarymarket.app.ui.theme.SurfaceStrong
import com.imaginarymarket.app.ui.theme.ThemeChoice
import com.imaginarymarket.app.ui.theme.glassPanel
import com.imaginarymarket.app.ui.theme.softSpring
import com.imaginarymarket.app.update.AppUpdate
import com.imaginarymarket.app.update.UpdateCount
import com.imaginarymarket.app.update.UpdateHistoryPage
import com.imaginarymarket.app.update.UpdatesPage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val PRIVACY_RETRY = 3_000L

enum class SettingsView(val depth: Int, val parent: String) {
    Main(0, "Main"),
    Privacy(1, "Main"),
    Appearance(1, "Main"),
    Notifications(1, "Main"),
    Updates(1, "Main"),
    UpdateHistory(2, "Updates"),
}

@Composable
fun SettingsScreen(
    user: User,
    view: SettingsView,
    bottomSpace: PaddingValues,
    onViewChange: (SettingsView) -> Unit,
    onLogout: (Boolean) -> Unit,
) {
    val back = { onViewChange(SettingsView.valueOf(view.parent)) }
    AnimatedContent(
        targetState = view,
        transitionSpec = {
            val forward = targetState.depth > initialState.depth
            val motion = softSpring(IntOffset.VisibilityThreshold)
            (slideInHorizontally(motion) { if (forward) it / 3 else -it / 3 } + fadeIn()) togetherWith
                (slideOutHorizontally(motion) { if (forward) -it / 3 else it / 3 } + fadeOut())
        },
        label = "settings",
    ) { shown ->
        when (shown) {
            SettingsView.Main -> SettingsMain(user, bottomSpace, onViewChange, onLogout)
            SettingsView.Privacy -> PrivacySettings(back)
            SettingsView.Appearance -> AppearanceSettings(back)
            SettingsView.Notifications -> NotificationSettings(back)
            SettingsView.Updates -> UpdatesPage(active = view == SettingsView.Updates, onBack = back, onHistory = { onViewChange(SettingsView.UpdateHistory) })
            SettingsView.UpdateHistory -> UpdateHistoryPage(back)
        }
    }
}

@Composable
private fun SettingsMain(
    user: User,
    bottomSpace: PaddingValues,
    onViewChange: (SettingsView) -> Unit,
    onLogout: (Boolean) -> Unit,
) {
    var confirmLogout by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }
    if (confirmLogout) LogoutSheet(user, onConfirm = onLogout, onClose = { confirmLogout = false })

    Column(Modifier.fillMaxSize()) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(start = 12.dp, end = 12.dp, top = 10.dp)
                .padding(bottomSpace),
        ) {
            Hero(user) { Shop.open("/profile/details") }
            Titled("Profile") {
                SettingsRow(R.drawable.ic_row_details, "My profile") { Shop.open("/profile/details") }
                RowLine()
                SettingsRow(R.drawable.ic_row_payout, "Payout wallet") { Shop.open("/profile/wallet") }
                RowLine()
                SettingsRow(R.drawable.ic_row_security, "Security") { Shop.open("/profile/security") }
            }
            Titled("Buy & Sell") {
                SettingsRow(R.drawable.ic_row_orders, "My orders") { Shop.open("/account") }
                RowLine()
                if (Shop.storeId.isEmpty()) {
                    SettingsRow(R.drawable.ic_row_store, "Start selling") { Shop.open("/sell?store=new") }
                } else {
                    val status = when (Shop.storeStatus) {
                        "pending" -> "Pending"
                        "rejected" -> "Declined"
                        "suspended" -> "Suspended"
                        else -> ""
                    }
                    SettingsRow(R.drawable.ic_row_store, "My store", value = status) { Shop.open("/sell?store=" + Shop.storeId) }
                    if (Shop.storeChat.isNotEmpty()) {
                        RowLine()
                        SettingsRow(
                            icon = R.drawable.ic_row_store_chat,
                            label = "Store chat",
                            trailing = if (Shop.storeChatNew) ({ Text("New", color = Chroma, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }) else null,
                        ) { Shop.open(Shop.storeChat) }
                    }
                }
                RowLine()
                SettingsRow(R.drawable.ic_row_wishlist, "Wishlist") { Shop.open("/wishlist") }
                RowLine()
                SettingsRow(R.drawable.ic_row_feedback, "Sales and feedback") { Shop.open("/profile/feedback") }
            }
            Titled("Chats") {
                SettingsRow(R.drawable.ic_row_privacy, "Privacy") { onViewChange(SettingsView.Privacy) }
                RowLine()
                SettingsRow(R.drawable.ic_row_notifications, "Notifications") { onViewChange(SettingsView.Notifications) }
                RowLine()
                SettingsRow(R.drawable.ic_row_appearance, "Appearance") { onViewChange(SettingsView.Appearance) }
            }
            Titled("Help") {
                SettingsRow(R.drawable.ic_row_support, "Customer support", chevron = false, onClick = Shop::openSupport)
                RowLine()
                SettingsRow(R.drawable.ic_row_updates, "Updates", trailing = { UpdateCount(AppUpdate.unreadUpdateCount) }) { onViewChange(SettingsView.Updates) }
                RowLine()
                SettingsRow(R.drawable.ic_row_signout, "Sign out", danger = true, chevron = false) { confirmLogout = true }
            }
        }
    }
}

@Composable
private fun Hero(user: User, onOpen: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    val cover = if (Shop.cover.isEmpty()) null else remotePhoto(Shop.cover)
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .fillMaxWidth()
            .glassPanel(shape)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onOpen)
            .padding(bottom = 16.dp),
    ) {
        Box(contentAlignment = Alignment.TopCenter, modifier = Modifier.fillMaxWidth()) {
            Box(Modifier.fillMaxWidth().height(92.dp).background(SurfaceStrong)) {
                if (cover != null) Image(cover, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            }
            Avatar(user.name, 88.dp, Modifier.padding(top = 48.dp), photo = user.photo)
        }
        Text(
            text = user.name,
            color = Ink,
            fontSize = 20.sp,
            letterSpacing = (-0.02).em,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp),
        )
        Text("@${user.username}", color = InkMuted, fontSize = 14.sp, modifier = Modifier.padding(top = 2.dp))
    }
}

@Composable
private fun Titled(title: String, content: @Composable () -> Unit) {
    Column {
        Text(title, color = InkMuted, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 16.dp, top = 4.dp, bottom = 6.dp))
        Group(content)
    }
}

@Composable
internal fun Group(content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Column(modifier = Modifier.fillMaxWidth().glassPanel(shape)) { content() }
}

@Composable
private fun PrivacySettings(onBack: () -> Unit) {
    val context = LocalContext.current
    val auth = (context.applicationContext as MarketApp).auth
    val scope = rememberCoroutineScope()
    var show by remember { mutableStateOf<Boolean?>(null) }

    LaunchedEffect(Unit) {
        while (show == null) {
            show = try { auth.privacy() } catch (_: ApiError) { null }
            if (show == null) delay(PRIVACY_RETRY)
        }
    }

    FormPage("Privacy", onBack) {
        Group {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Last seen and online", color = Ink, fontSize = 15.5.sp, fontWeight = FontWeight.Medium)
                    Text("People in chats see when you are online and when you were last here.", color = InkMuted, fontSize = 13.sp, lineHeight = 18.sp)
                }
                SmoothSwitch(
                    checked = show ?: true,
                    enabled = show != null,
                    onChange = { next ->
                        val before = show
                        show = next
                        scope.launch { show = runCatching { auth.setPrivacy(next) }.getOrDefault(before) }
                    },
                )
            }
        }
    }
}

@Composable
private fun NotificationSettings(onBack: () -> Unit) {
    val context = LocalContext.current
    var on by remember { mutableStateOf(MessageAlerts.enabled(context)) }
    val openSystem = {
        context.startActivity(
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
        )
    }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) openSystem()
    }
    val change: (Boolean) -> Unit = { next ->
        on = next
        MessageAlerts.setEnabled(context, next)
        if (next && !NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ask.launch(Manifest.permission.POST_NOTIFICATIONS) else openSystem()
        }
    }
    FormPage("Notifications", onBack) {
        Group {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("New messages", color = Ink, fontSize = 15.5.sp, fontWeight = FontWeight.Medium)
                    if (!Push.configured) Text("Alerts are not set up in this version of the app.", color = InkMuted, fontSize = 13.sp)
                }
                SmoothSwitch(on && Push.configured, enabled = Push.configured, onChange = change)
            }
        }
    }
}

@Composable
private fun AppearanceSettings(onBack: () -> Unit) {
    val context = LocalContext.current
    FormPage("Appearance", onBack) {
        Titled("Mode") {
            ThemeChoice.entries.forEachIndexed { index, item ->
                if (index > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(BubbleBorder))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { Appearance.chooseTheme(context, item) }
                        .height(50.dp)
                        .padding(horizontal = 16.dp),
                ) {
                    Text(item.label, color = Ink, fontSize = 15.5.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                    val chosen = Appearance.theme == item
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(20.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .border(2.dp, if (chosen) Chroma else MutedIcon, RoundedCornerShape(6.dp)),
                    ) {
                        if (chosen) Box(Modifier.size(10.dp).background(Chroma, RoundedCornerShape(3.dp)))
                    }
                }
            }
        }
        Titled("Theme") {
            StyleChoice.entries.forEachIndexed { index, item ->
                if (index > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(BubbleBorder))
                val lightBg = if (item == StyleChoice.Slate) Color(0xFFF1F3F7) else Color(0xFFF6F4F0)
                val darkBg = if (item == StyleChoice.Slate) Color(0xFF0C0D11) else Color(0xFF1E1D1B)
                val accentBg = if (item == StyleChoice.Slate) Color(0xFFF04E16) else Color(0xFFBF5021)
                val swatchShape = RoundedCornerShape(7.dp)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { Appearance.chooseStyle(context, item) }
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                ) {
                    Row(
                        modifier = Modifier
                            .size(width = 36.dp, height = 24.dp)
                            .clip(swatchShape)
                            .border(1.dp, BubbleBorder, swatchShape),
                    ) {
                        Box(Modifier.weight(1f).fillMaxSize().background(lightBg))
                        Box(Modifier.weight(1f).fillMaxSize().background(darkBg))
                        Box(Modifier.weight(0.55f).fillMaxSize().background(accentBg))
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(item.label, color = Ink, fontSize = 15.5.sp, fontWeight = FontWeight.Medium)
                        Text(item.hint, color = InkMuted, fontSize = 12.5.sp)
                    }
                    val chosen = Appearance.style == item
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(20.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .border(2.dp, if (chosen) Chroma else MutedIcon, RoundedCornerShape(6.dp)),
                    ) {
                        if (chosen) Box(Modifier.size(10.dp).background(Chroma, RoundedCornerShape(3.dp)))
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsRow(
    @DrawableRes icon: Int,
    label: String,
    value: String = "",
    danger: Boolean = false,
    chevron: Boolean = true,
    trailing: (@Composable () -> Unit)? = null,
    onClick: () -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier
            .fillMaxWidth()
            .background(if (pressed) SurfaceStrong.copy(alpha = 0.6f) else Color.Transparent)
            .clickable(interactionSource = source, indication = null, onClick = onClick)
            .height(48.dp)
            .padding(horizontal = 16.dp),
    ) {
        Icon(painterResource(icon), null, tint = if (danger) Danger else InkMuted, modifier = Modifier.size(20.dp))
        Text(
            text = label,
            color = if (danger) Danger else Ink,
            fontSize = 15.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (value.isNotEmpty()) Text(value, color = InkMuted, fontSize = 14.sp)
        trailing?.invoke()
        if (chevron) Icon(painterResource(R.drawable.ic_chevron), null, tint = MutedIcon, modifier = Modifier.size(16.dp))
    }
}

@Composable
private fun RowLine() {
    Box(Modifier.fillMaxWidth().padding(start = 52.dp).height(1.dp).background(BubbleBorder))
}
