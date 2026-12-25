package com.imaginarymarket.app.ui.settings

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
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
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import com.imaginarymarket.app.data.User
import com.imaginarymarket.app.ui.chat.Doodle
import com.imaginarymarket.app.ui.chat.copyText
import com.imaginarymarket.app.ui.chats.Avatar
import com.imaginarymarket.app.ui.main.Shop
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Card
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.Cover
import com.imaginarymarket.app.ui.theme.Danger
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.MutedIcon
import com.imaginarymarket.app.ui.theme.Panel
import com.imaginarymarket.app.ui.theme.SmoothSwitch
import com.imaginarymarket.app.ui.theme.SurfaceStrong
import com.imaginarymarket.app.ui.theme.ThemeChoice
import com.imaginarymarket.app.ui.theme.pageDp
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.ui.theme.riseIn
import com.imaginarymarket.app.ui.theme.softSpring
import com.imaginarymarket.app.update.AppUpdate
import com.imaginarymarket.app.update.UpdateCount
import com.imaginarymarket.app.update.UpdateHistoryPage
import com.imaginarymarket.app.update.UpdatesPage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal const val COPIED_FOR = 1_500L

enum class SettingsView(val depth: Int, val parent: String) {
    Main(0, "Main"),
    Profile(1, "Main"),
    Privacy(1, "Main"),
    Updates(1, "Main"),
    UpdateHistory(2, "Updates"),
}

@Composable
fun SettingsScreen(
    user: User,
    view: SettingsView,
    bottomSpace: PaddingValues,
    header: @Composable () -> Unit,
    onViewChange: (SettingsView) -> Unit,
    onUserChange: (User) -> Unit,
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
            SettingsView.Main -> SettingsMain(user, bottomSpace, header, onViewChange, onLogout)
            SettingsView.Profile -> ProfileSettings(user, back, onUserChange)
            SettingsView.Privacy -> PrivacySettings(back)
            SettingsView.Updates -> UpdatesPage(active = view == SettingsView.Updates, onBack = back, onHistory = { onViewChange(SettingsView.UpdateHistory) })
            SettingsView.UpdateHistory -> UpdateHistoryPage(back)
        }
    }
}

@Composable
private fun SettingsMain(
    user: User,
    bottomSpace: PaddingValues,
    header: @Composable () -> Unit,
    onViewChange: (SettingsView) -> Unit,
    onLogout: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    var confirmLogout by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }
    if (confirmLogout) LogoutSheet(user, onConfirm = onLogout, onClose = { confirmLogout = false })
    var copied by remember { mutableStateOf<String?>(null) }
    val copy: (String, String) -> Unit = { key, value ->
        copyText(context, value)
        copied = key
    }

    LaunchedEffect(copied) {
        if (copied == null) return@LaunchedEffect
        delay(COPIED_FOR)
        copied = null
    }

    Column(Modifier.fillMaxSize()) {
    header()
    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(start = 12.dp, end = 12.dp, top = 8.dp)
            .padding(bottomSpace),
    ) {
        Hero(user, Modifier.riseIn(0)) { onViewChange(SettingsView.Profile) }
        Group(order = 1) {
            SettingsRow(
                icon = R.drawable.ic_setting_username,
                label = if (copied == "username") "Copied" else "@${user.username}",
                hint = "Your username. Tap to copy",
                onClick = { copy("username", "@${user.username}") },
            )
            RowLine()
            if (user.bio.isNotEmpty()) {
                SettingsRow(
                    icon = R.drawable.ic_setting_bio,
                    label = if (copied == "bio") "Copied" else user.bio,
                    hint = "Your bio. Tap to copy",
                    onClick = { copy("bio", user.bio) },
                )
                RowLine()
            }
            SettingsRow(
                icon = R.drawable.ic_setting_id,
                label = if (copied == "id") "Copied" else user.id,
                hint = "Your account ID. Tap to copy",
                onClick = { copy("id", user.id) },
            )
        }
        Group(order = 2) {
            Text(
                text = "Appearance",
                color = InkMuted,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(start = 10.dp, top = 6.dp),
            )
            Text(
                text = "Pick light or dark, or follow your phone",
                color = InkMuted,
                fontSize = 12.5.sp,
                modifier = Modifier.padding(start = 10.dp, bottom = 10.dp),
            )
            ThemePicker()
        }
        Group(order = 3) {
            if (Push.configured) {
                NotificationsRow()
                RowLine()
            }
            SettingsRow(
                R.drawable.ic_setting_updates, "Updates", hint = "The app's version and what is new", chevron = true,
                trailing = { UpdateCount(AppUpdate.unreadUpdateCount) },
            ) { onViewChange(SettingsView.Updates) }
        }
        Group(order = 4) {
            SettingsRow(R.drawable.ic_eye, "Privacy", hint = "Who sees when you were last here", chevron = true) {
                onViewChange(SettingsView.Privacy)
            }
            RowLine()
            SettingsRow(R.drawable.ic_lock, "Security", hint = "Password, signed-in devices, delete account", chevron = true) {
                Shop.open("/profile/security")
            }
        }
        Group(order = 5) {
            SettingsRow(R.drawable.ic_setting_logout, "Log Out", hint = "Sign out of Imaginary Market", danger = true) { confirmLogout = true }
        }
    }
    }
}

@Composable
private fun Hero(user: User, modifier: Modifier, onEdit: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Card)
            .border(1.dp, BubbleBorder, RoundedCornerShape(18.dp))
            .padding(bottom = 14.dp),
    ) {
        Box(contentAlignment = Alignment.TopCenter, modifier = Modifier.fillMaxWidth()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(78.dp)
                    .background(Cover),
            ) {
                Doodle(color = Color.White.copy(alpha = 0.9f), tileSize = 240.pageDp)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(12.dp)
                        .height(30.dp)
                        .clip(CircleShape)
                        .background(Panel)
                        .border(1.dp, BubbleBorder, CircleShape)
                        .pressClickable(onClick = onEdit)
                        .padding(start = 10.dp, end = 13.dp),
                ) {
                    Icon(painterResource(R.drawable.ic_edit), null, tint = Ink, modifier = Modifier.size(16.dp))
                    Text("Edit", color = Ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
            Box(Modifier.padding(top = 34.dp).background(Card, CircleShape).padding(4.dp)) {
                Avatar(user.name, 76.dp, photo = user.photo)
            }
        }
        Text(
            text = user.name,
            color = Ink,
            fontSize = 20.sp,
            letterSpacing = (-0.02).em,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 4.dp),
        )
        Text(
            text = "online",
            color = Chroma,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
internal fun Group(order: Int? = null, content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .riseIn(order)
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Card)
            .border(1.dp, BubbleBorder, RoundedCornerShape(18.dp))
            .padding(8.dp),
    ) {
        content()
    }
}

@Composable
private fun PrivacySettings(onBack: () -> Unit) {
    val context = LocalContext.current
    val auth = (context.applicationContext as MarketApp).auth
    val scope = rememberCoroutineScope()
    var show by remember { mutableStateOf<Boolean?>(null) }

    LaunchedEffect(Unit) {
        show = runCatching { auth.privacy() }.getOrDefault(true)
    }

    FormPage("Privacy", onBack) {
        Group {
            Text(
                text = "Last seen and online",
                color = InkMuted,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(start = 10.dp, top = 6.dp, bottom = 4.dp),
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 8.dp),
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Show my last seen and online", color = Ink, fontSize = 15.5.sp, fontWeight = FontWeight.Medium)
                    Text("When on, people can see when you are online and when you were last active", color = InkMuted, fontSize = 12.5.sp)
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
private fun NotificationsRow() {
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
    SettingsRow(
        icon = if (on) R.drawable.ic_bell else R.drawable.ic_mute,
        label = "Notifications",
        hint = if (on) "Get alerts for new messages" else "No message alerts on this phone",
        trailing = { SmoothSwitch(on, onChange = change) },
        onClick = { change(!on) },
    )
}

@Composable
internal fun SettingsRow(
    @DrawableRes icon: Int,
    label: String,
    hint: String? = null,
    danger: Boolean = false,
    chevron: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
    onClick: () -> Unit,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .then(
                if (trailing == null) Modifier.pressClickable(onClick = onClick)
                else Modifier.clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClick),
            )
            .padding(horizontal = 10.dp, vertical = 8.dp),
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.size(32.dp)) {
            Icon(painterResource(icon), null, tint = if (danger) Danger else InkMuted, modifier = Modifier.size(22.dp))
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(label, color = if (danger) Danger else Ink, fontSize = 15.5.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (hint != null) Text(hint, color = InkMuted, fontSize = 12.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        trailing?.invoke()
        if (chevron) {
            Icon(
                painter = painterResource(R.drawable.ic_chevron),
                contentDescription = null,
                tint = MutedIcon,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

@Composable
private fun RowLine() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 56.dp, end = 10.dp)
            .height(0.6.dp)
            .background(BubbleBorder),
    )
}

@Composable
private fun ThemePicker() {
    val context = LocalContext.current
    val active = Appearance.theme
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxWidth()
            .height(38.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(SurfaceStrong.copy(alpha = 0.6f))
            .padding(3.dp),
    ) {
        val slot = maxWidth / ThemeChoice.entries.size
        val sliderX by animateDpAsState(
            targetValue = slot * ThemeChoice.entries.indexOf(active),
            animationSpec = tween(durationMillis = 280, easing = FastOutSlowInEasing),
            label = "theme",
        )
        Box(
            modifier = Modifier
                .offset(x = sliderX)
                .width(slot)
                .fillMaxHeight()
                .clip(RoundedCornerShape(9.dp))
                .background(Chroma),
        )
        Row(modifier = Modifier.fillMaxSize()) {
            ThemeChoice.entries.forEach { item ->
                val mix by androidx.compose.animation.core.animateFloatAsState(
                    if (item == active) 1f else 0f,
                    tween(durationMillis = 280, easing = FastOutSlowInEasing),
                    label = "themeLabel",
                )
                val label = androidx.compose.ui.graphics.lerp(InkMuted, Color.White, mix)
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(9.dp))
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) { Appearance.chooseTheme(context, item) },
                ) {
                    Text(
                        text = item.label,
                        color = label,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}
