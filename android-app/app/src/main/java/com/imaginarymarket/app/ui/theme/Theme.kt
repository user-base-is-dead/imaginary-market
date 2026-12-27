package com.imaginarymarket.app.ui.theme

import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.os.Build
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.core.view.WindowCompat
import com.imaginarymarket.app.R

enum class ThemeChoice(val label: String) {
    System("Same as this phone"),
    Light("Light"),
    Dark("Dark"),
}

val TitleWeight = FontWeight(550)

@OptIn(ExperimentalTextApi::class)
val Inter = FontFamily(
    listOf(400, 500, 550, 600, 650, 700, 800).map { weight ->
        Font(R.font.inter, FontWeight(weight), variationSettings = FontVariation.Settings(FontVariation.weight(weight)))
    },
)

private val marketType = Typography().run {
    fun TextStyle.inter() = copy(fontFamily = Inter, letterSpacing = (-0.006).em)
    Typography(
        displayLarge = displayLarge.inter(),
        displayMedium = displayMedium.inter(),
        displaySmall = displaySmall.inter(),
        headlineLarge = headlineLarge.inter(),
        headlineMedium = headlineMedium.inter(),
        headlineSmall = headlineSmall.inter(),
        titleLarge = titleLarge.inter(),
        titleMedium = titleMedium.inter(),
        titleSmall = titleSmall.inter(),
        bodyLarge = bodyLarge.inter(),
        bodyMedium = bodyMedium.inter(),
        bodySmall = bodySmall.inter(),
        labelLarge = labelLarge.inter(),
        labelMedium = labelMedium.inter(),
        labelSmall = labelSmall.inter(),
    )
}

object Appearance {
    private const val PREFS = "appearance"
    private const val THEME = "theme"

    private var systemDark by mutableStateOf(false)
    var darkMix by mutableStateOf(0f)
        internal set

    var theme by mutableStateOf(ThemeChoice.Light)
        private set
    var shopShown by mutableStateOf(true)
    var shopOffline by mutableStateOf(false)
    var coverShown by mutableStateOf(false)

    val dark: Boolean
        get() = theme == ThemeChoice.Dark || (theme == ThemeChoice.System && systemDark)

    fun load(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val nightMask = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        systemDark = nightMask == Configuration.UI_MODE_NIGHT_YES
        theme = ThemeChoice.entries.firstOrNull { it.name == prefs.getString(THEME, null) } ?: ThemeChoice.Light
        darkMix = if (dark) 1f else 0f
        tellPhone(context)
    }

    /** The phone draws the launch screen before the app runs, so it has to know the choice from the time before. */
    private fun tellPhone(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        context.getSystemService(UiModeManager::class.java).setApplicationNightMode(
            when (theme) {
                ThemeChoice.System -> UiModeManager.MODE_NIGHT_AUTO
                ThemeChoice.Light -> UiModeManager.MODE_NIGHT_NO
                ThemeChoice.Dark -> UiModeManager.MODE_NIGHT_YES
            },
        )
    }

    fun chooseTheme(context: Context, choice: ThemeChoice) {
        theme = choice
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(THEME, choice.name).apply()
        tellPhone(context)
    }

    fun followSystem(isDark: Boolean) {
        systemDark = isDark
    }
}

private fun tone(light: Color, dark: Color) = lerp(light, dark, Appearance.darkMix)
private const val APP_SIZE_SCALE = 1.08f

val Int.pageDp: Dp get() = (this / APP_SIZE_SCALE).dp

val Chroma: Color get() = tone(Color(0xFFBF5021), Color(0xFFD9622B))
fun canvasOf(dark: Boolean) = if (dark) Color(0xFF1E1D1B) else Color(0xFFF6F4F0)
val Canvas: Color get() = tone(canvasOf(false), canvasOf(true))
val Panel: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF282725))
val Card: Color get() = Panel
val Surface: Color get() = tone(Color(0xFFF4F1EC), Color(0xFF333230))
val SurfaceStrong: Color get() = tone(Color(0xFFEBE7E0), Color(0xFF41403C))
val SwitchOff: Color get() = tone(Color(0xFFC4BDB0), Color(0xFF5F5D57))
val Ink: Color get() = tone(Color(0xFF1F1D1A), Color(0xFFF7F6F3))
val InkSoft: Color get() = tone(Color(0xFF48443D), Color(0xFFC9C6BF))
val InkMuted: Color get() = tone(Color(0xFF6E695F), Color(0xFFABA79F))
val MutedIcon: Color get() = tone(Color(0xFFA8A297), Color(0xFF76736C))
val MutedBadge: Color get() = tone(Color(0xFFD8D2C7), Color(0xFF4A4945))
val BorderStrong: Color get() = tone(Color(0xFFD3CCBF), Color(0x38FFFFFF))
val BubbleBorder: Color get() = tone(Color(0xFFE6E0D6), Color(0x1FFFFFFF))
val BubbleOther: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF333230))
val BubbleMuted: Color get() = tone(Color(0xFF777166), Color(0xFFABA79F))
val AvatarBlank: Color get() = tone(Color(0xFFF3E5DB), Color(0xFF4A3A33))
val AvatarBlankIcon: Color get() = tone(Color(0xFFC98A68), Color(0xFFD98E72))
val BubbleMine: Color get() = tone(Color(0xFFE9E4DB), Color(0xFF41403C))
val BubbleMineText: Color get() = tone(Color(0xFF1F1D1A), Color.White)
val BubbleMineMuted: Color get() = tone(Color(0xFF6E695F), Color(0xC2FFFFFF))
val BubbleMineFailed: Color get() = tone(Color(0xFFB8402F), Color(0xFFFFD3D6))
val Danger: Color get() = tone(Color(0xFFB8402F), Color(0xFFF2705F))
val Dock: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF302F2D))
val DockAccent: Color get() = Ink
val SkeletonBase: Color get() = tone(Color(0xFFE9E5DE), Color(0xFF34322F))
val SkeletonLight: Color get() = tone(Color(0xFFF7F4EF), Color(0xFF45423E))
val DockPill: Color get() = SurfaceStrong
val Fab: Color get() = Ink
val OnFab: Color get() = Canvas
val Stage: Color get() = tone(Color(0xFFF3EFE8), Color(0xFF222120))
val DoodleInk: Color get() = tone(Color(0xFFEAE4D9), Color(0xFF2C2B29))
val Cover: Color get() = Chroma
val Online: Color get() = tone(Color(0xFF22C55E), Color(0xFF3DD68C))
val SoftShadow: Color get() = tone(Color(0x26282014), Color(0x66000000))
val HeaderLine: Color get() = tone(Color(0xFFEBE6DE), Color(0x1FFFFFFF))
val SwitchBox: Color get() = tone(Color(0xFFF4F1EC), Color(0xFF3A3936))
val SwitchOn: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF55534E))
val CountRed: Color get() = Color(0xFFB8402F)
val Ember: Color get() = Color(0xFFBF5021)

@Composable
fun MarketTheme(content: @Composable () -> Unit) {
    val view = LocalView.current
    val density = LocalDensity.current
    val systemDark = isSystemInDarkTheme()
    val dark = Appearance.dark
    val darkMix = animateFloatAsState(if (dark) 1f else 0f, tween(180), label = "appTheme").value
    val darkIcons = !dark
    val overCover = Appearance.coverShown && !Appearance.shopShown
    val darkAbove = if (Appearance.shopOffline) !dark else darkIcons && !overCover

    LaunchedEffect(dark) { (view.context as Activity).window.setBackgroundDrawable(ColorDrawable(canvasOf(dark).toArgb())) }
    SideEffect {
        Appearance.followSystem(systemDark)
        Appearance.darkMix = darkMix
        WindowCompat.getInsetsController((view.context as Activity).window, view).apply {
            isAppearanceLightStatusBars = darkAbove
            isAppearanceLightNavigationBars = darkIcons
        }
    }

    val scheme = if (dark) {
        darkColorScheme(
            primary = Chroma,
            onPrimary = Color.White,
            background = Canvas,
            onBackground = Ink,
            surface = Panel,
            onSurface = Ink,
            onSurfaceVariant = InkMuted,
            surfaceContainerHigh = Surface,
            error = Danger,
        )
    } else {
        lightColorScheme(
            primary = Chroma,
            onPrimary = Color.White,
            background = Canvas,
            onBackground = Ink,
            surface = Panel,
            onSurface = Ink,
            onSurfaceVariant = InkMuted,
            surfaceContainerHigh = Panel,
            error = Danger,
        )
    }
    CompositionLocalProvider(
        LocalDensity provides Density(density.density * APP_SIZE_SCALE, density.fontScale),
    ) {
        MaterialTheme(colorScheme = scheme, typography = marketType, content = content)
    }
}

private val roleLight = mapOf(
    "red" to Color(0xFFD93636),
    "orange" to Color(0xFFD9480F),
    "amber" to Color(0xFFB7791F),
    "yellow" to Color(0xFFA68B00),
    "lime" to Color(0xFF5C940D),
    "green" to Color(0xFF2B8A3E),
    "teal" to Color(0xFF099268),
    "cyan" to Color(0xFF0B7285),
    "blue" to Color(0xFF1C7ED6),
    "indigo" to Color(0xFF4263EB),
    "purple" to Color(0xFF8E3BC9),
    "pink" to Color(0xFFC2255C),
)

private val roleDark = mapOf(
    "red" to Color(0xFFFF6B6B),
    "orange" to Color(0xFFFF8A4C),
    "amber" to Color(0xFFF5B841),
    "yellow" to Color(0xFFF0D43A),
    "lime" to Color(0xFFA3E048),
    "green" to Color(0xFF51CF66),
    "teal" to Color(0xFF38D9A9),
    "cyan" to Color(0xFF3BC9DB),
    "blue" to Color(0xFF4DABF7),
    "indigo" to Color(0xFF8C9EFF),
    "purple" to Color(0xFFCC8CF0),
    "pink" to Color(0xFFF783AC),
)

fun roleColor(key: String?): Color? = key?.let {
    if (it.length == 7 && it.startsWith("#")) {
        it.substring(1).toLongOrNull(16)?.let { value -> Color(0xFF000000 or value) }
    } else {
        (if (Appearance.dark) roleDark else roleLight)[it]
    }
}
