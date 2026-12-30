package com.imaginarymarket.app.ui.chats

import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.data.Chat
import com.imaginarymarket.app.data.Photos
import com.imaginarymarket.app.ui.chat.TEAM_PHOTO
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.AvatarBlank
import com.imaginarymarket.app.ui.theme.AvatarBlankIcon
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Canvas
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.Danger
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.MutedBadge
import com.imaginarymarket.app.ui.theme.MutedIcon
import com.imaginarymarket.app.ui.theme.Online
import com.imaginarymarket.app.ui.theme.Panel
import com.imaginarymarket.app.ui.theme.Surface
import com.imaginarymarket.app.ui.theme.SurfaceStrong
import java.text.SimpleDateFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.delay

data class ChatAction(
    val label: String,
    val danger: Boolean = false,
    @DrawableRes val icon: Int? = null,
    val onClick: () -> Unit,
)

private val timeFormat by lazy { SimpleDateFormat("HH:mm", Locale.getDefault()) }

fun formatTime(ms: Long): String = timeFormat.format(Date(ms))

private val weekdayFormat by lazy { SimpleDateFormat("EEE", Locale.ENGLISH) }
private val dayFormat by lazy { SimpleDateFormat("d MMM", Locale.ENGLISH) }
private val dateFormat by lazy { SimpleDateFormat("dd/MM/yy", Locale.getDefault()) }

/** For a list of chats: the time today, then the day, then the date. */
fun formatWhen(ms: Long): String {
    val zone = ZoneId.systemDefault()
    val day = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()
    val today = LocalDate.now(zone)
    val days = ChronoUnit.DAYS.between(day, today)
    return when {
        days <= 0 -> formatTime(ms)
        days == 1L -> "Yesterday"
        days < 7 -> weekdayFormat.format(Date(ms))
        day.year == today.year -> dayFormat.format(Date(ms))
        else -> dateFormat.format(Date(ms))
    }
}

private val dateTimeFormat by lazy { SimpleDateFormat("dd/MM/yy HH:mm", Locale.getDefault()) }

fun formatDateTime(ms: Long): String = dateTimeFormat.format(Date(ms))

private fun shorten(value: Double, unit: String): String {
    val rounded = kotlin.math.floor(value * 10) / 10
    val number = if (value < 10) rounded else kotlin.math.floor(value)
    return if (number % 1.0 == 0.0) "${number.toLong()}$unit" else "$number$unit"
}

fun formatCount(count: Int): String = when {
    count < 1_000 -> count.toString()
    count < 1_000_000 -> shorten(count / 1_000.0, "K")
    else -> shorten(count / 1_000_000.0, "M")
}

fun highlighted(text: String, needle: String): AnnotatedString = buildAnnotatedString {
    val start = if (needle.isEmpty()) -1 else text.indexOf(needle, ignoreCase = true)
    if (start < 0) {
        append(text)
        return@buildAnnotatedString
    }
    append(text.substring(0, start))
    withStyle(SpanStyle(color = Chroma, fontWeight = FontWeight.Bold)) {
        append(text.substring(start, start + needle.length))
    }
    append(text.substring(start + needle.length))
}

@Composable
fun Avatar(
    name: String,
    size: Dp,
    modifier: Modifier = Modifier,
    disabled: Boolean = false,
    deleted: Boolean = false,
    photo: String = "",
    order: Boolean = false,
    shape: androidx.compose.ui.graphics.Shape = CircleShape,
) {
    val marked = disabled || deleted
    val letters = remember(name, order) { if (order) "" else initials(name) }
    val image = if (photo.isEmpty() || marked || order) null else remotePhoto(photo)
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(
                when {
                    marked -> Surface
                    image != null -> AvatarBlank
                    letters.isNotEmpty() -> tone(name.trim())
                    else -> AvatarBlank
                },
            ),
    ) {
        when {
            deleted -> Icon(painterResource(R.drawable.ic_deleted_user), "Deleted account", tint = InkMuted)
            disabled -> Icon(painterResource(R.drawable.ic_disabled_user), "Disabled account", tint = InkMuted)
            order -> Icon(painterResource(R.drawable.ic_order), "Order", tint = AvatarBlankIcon, modifier = Modifier.size(size * 0.48f))
            image != null && photo == TEAM_PHOTO -> Image(image, name, contentScale = ContentScale.Fit, modifier = Modifier.size(size * 0.66f))
            image != null -> Image(image, name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            letters.isNotEmpty() -> Text(
                text = letters,
                color = androidx.compose.ui.graphics.Color.White,
                fontSize = (size.value * if (letters.length > 1) 0.38f else 0.44f).sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
            )
            else -> Icon(painterResource(R.drawable.ic_person_fill), name, tint = AvatarBlankIcon, modifier = Modifier.fillMaxSize())
        }
    }
}

private val warmTones = listOf(
    Color(0xFFA8522C),
    Color(0xFF8A6A1F),
    Color(0xFF5E6B33),
    Color(0xFF2F6B4A),
    Color(0xFF7A4A5E),
    Color(0xFF6B5344),
    Color(0xFF8C3F36),
    Color(0xFF56524A),
)

private val slateTones = listOf(
    Color(0xFF334155),
    Color(0xFF2B6CB0),
    Color(0xFF0F766E),
    Color(0xFFD97706),
    Color(0xFFC026D3),
    Color(0xFFB91C1C),
    Color(0xFF4F46E5),
    Color(0xFF475569),
)

fun initials(name: String): String =
    name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.take(2)
        .joinToString("") { String(Character.toChars(it.codePointAt(0))) }.uppercase()

fun tone(name: String): Color {
    var hash = 0
    for (c in name) hash = hash * 31 + c.code
    val tones = if (Appearance.slate) slateTones else warmTones
    return tones[Math.floorMod(hash, tones.size)]
}

@Composable
internal fun remotePhoto(path: String): ImageBitmap? {
    val image by produceState(Photos.ready(path), path) { value = Photos.load(path) }
    return image
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChatRow(
    chat: Chat,
    actionsFor: ((Chat) -> List<ChatAction>)?,
    modifier: Modifier = Modifier,
    needle: String = "",
    withDate: Boolean = false,
    preview: String? = if (chat.kind == "group" && chat.lastSender.isNotEmpty()) "${chat.lastSender}: ${chat.lastText}" else chat.lastText ?: "No messages yet",
    selected: Boolean = false,
    onLongPress: (() -> Unit)? = null,
    onClick: () -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val source = remember { MutableInteractionSource() }
    val pressed = source.collectIsPressedAsState()
    var tapFlash by remember(chat.id) { mutableIntStateOf(0) }
    LaunchedEffect(tapFlash) {
        if (tapFlash != 0) {
            delay(180)
            tapFlash = 0
        }
    }
    val pressTint = Ink.copy(alpha = 0.18f)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) SurfaceStrong else Color.Transparent)
            .drawBehind { if (pressed.value || tapFlash != 0) drawRect(pressTint) }
            .combinedClickable(
                interactionSource = source,
                indication = ripple(),
                onClick = {
                    tapFlash++
                    onClick()
                },
                onLongClick = onLongPress ?: if (actionsFor == null) null else ({ menuOpen = true }),
            )
            .padding(horizontal = 8.dp, vertical = 7.dp),
    ) {
        Box {
            Avatar(chat.name, 52.dp, disabled = chat.peerDisabled, deleted = chat.peerDeleted, photo = chat.photo, order = chat.isOrder)
            if (selected) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .size(22.dp)
                        .clip(CircleShape)
                        .background(Surface)
                        .padding(2.dp)
                        .clip(CircleShape)
                        .background(Chroma),
                ) {
                    Icon(painterResource(R.drawable.ic_tick), null, tint = Color.White, modifier = Modifier.size(13.dp))
                }
            } else if (chat.peerOnline && !chat.isRoom) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 1.dp, bottom = 1.dp)
                        .size(15.dp)
                        .clip(CircleShape)
                        .background(Canvas)
                        .padding(3.dp)
                        .clip(CircleShape)
                        .background(Online),
                )
            }
            if (menuOpen && actionsFor != null) {
                DropdownMenu(
                    expanded = true,
                    onDismissRequest = { menuOpen = false },
                    shape = RoundedCornerShape(18.dp),
                    containerColor = Panel,
                ) {
                    actionsFor(chat).forEach { action ->
                        DropdownMenuItem(
                            text = { Text(action.label, color = if (action.danger) Danger else Ink) },
                            onClick = {
                                menuOpen = false
                                action.onClick()
                            },
                        )
                    }
                }
            }
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f),
                ) {
                    Text(
                        text = highlighted(chat.name, needle),
                        color = if (chat.peerDisabled) MutedIcon else if (chat.peerDeleted) InkMuted else Ink,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        textDecoration = if (chat.peerDisabled) TextDecoration.LineThrough else null,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (chat.muted) {
                        Icon(
                            painter = painterResource(R.drawable.ic_mute),
                            contentDescription = "Muted",
                            tint = MutedIcon,
                            modifier = Modifier
                                .padding(start = 4.dp)
                                .size(16.dp),
                        )
                    }
                }
                val time = chat.lastAt?.let { if (withDate) formatDateTime(it) else formatWhen(it) }.orEmpty()
                if (chat.pinnedAt != null) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(Surface)
                            .border(1.dp, BubbleBorder, RoundedCornerShape(6.dp))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_pin),
                            contentDescription = "Pinned",
                            tint = InkMuted,
                            modifier = Modifier.size(13.dp),
                        )
                        if (time.isNotEmpty()) Text(time, color = InkMuted, fontSize = 12.sp)
                    }
                } else {
                    Text(
                        text = time,
                        color = if (chat.unreadCount > 0 && !chat.muted) Chroma else InkMuted,
                        fontSize = 12.5.sp,
                    )
                }
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = highlighted(preview.orEmpty(), needle),
                    color = InkMuted,
                    fontSize = 14.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (chat.unreadCount > 0) {
                    CountBadge(chat.unreadCount, muted = chat.muted)
                }
            }
        }
    }
}

@Composable
fun CountBadge(count: Int, muted: Boolean = false) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .height(20.dp)
            .defaultMinSize(minWidth = 20.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (muted) MutedBadge else Chroma)
            .padding(horizontal = 6.dp),
    ) {
        AnimatedContent(
            targetState = count,
            transitionSpec = {
                val up = targetState > initialState
                (slideInVertically(tween(220)) { if (up) it else -it } + fadeIn(tween(180))) togetherWith
                    (slideOutVertically(tween(220)) { if (up) -it else it } + fadeOut(tween(140))) using
                    SizeTransform(clip = true)
            },
            label = "badge",
        ) { shown ->
            Text(
                text = formatCount(shown),
                color = if (muted) InkMuted else Color.White,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Bold,
            )
        }
    }
}
