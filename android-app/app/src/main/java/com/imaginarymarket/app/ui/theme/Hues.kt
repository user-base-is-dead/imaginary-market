package com.imaginarymarket.app.ui.theme

import androidx.compose.ui.graphics.Color
import com.imaginarymarket.app.R

/** The colours of the site's icons, for the tiles in Settings. */
object Hue {
    val Blue = Color(0xFF2F80ED)
    val Indigo = Color(0xFF5B6CF0)
    val Purple = Color(0xFF8B5CF6)
    val Pink = Color(0xFFE64980)
    val Red = Color(0xFFE5484D)
    val Orange = Color(0xFFF2801C)
    val Amber = Color(0xFFF0A020)
    val Green = Color(0xFF22A559)
    val Teal = Color(0xFF12A594)
    val Sky = Color(0xFF1BA0E2)
}

private val Coloured = setOf(
    R.drawable.ic_bell,
    R.drawable.ic_header_bell,
    R.drawable.ic_header_user,
    R.drawable.ic_support,
    R.drawable.ic_chats,
    R.drawable.ic_groups,
    R.drawable.ic_channels,
    R.drawable.ic_settings,
    R.drawable.ic_edit,
    R.drawable.ic_delete,
    R.drawable.ic_copy,
    R.drawable.ic_link,
    R.drawable.ic_pin,
    R.drawable.ic_forward,
    R.drawable.ic_reply,
    R.drawable.ic_select,
    R.drawable.ic_mute,
    R.drawable.ic_restrict,
    R.drawable.ic_attach,
    R.drawable.ic_camera,
    R.drawable.ic_sticker,
    R.drawable.ic_comment,
    R.drawable.ic_eye,
    R.drawable.ic_escrow,
    R.drawable.ic_order,
    R.drawable.ic_requests,
    R.drawable.ic_logout,
    R.drawable.ic_setting_username,
)

/** Icons of things bring their own colours; signs such as search or close take the given one. */
fun Int.tintOr(other: Color): Color = if (this in Coloured) Color.Unspecified else other
