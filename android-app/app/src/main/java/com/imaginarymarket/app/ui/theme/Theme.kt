package com.imaginarymarket.app.ui.theme

import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.os.Build
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.nativeCanvas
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

enum class StyleChoice(val label: String, val hint: String) {
    Warm("Classic Warm", "Warm cream and charcoal"),
    Slate("Studio Slate", "Porcelain and smoked obsidian"),
}

val TitleWeight = FontWeight(580)

@OptIn(ExperimentalTextApi::class)
val Inter = FontFamily(
    listOf(400, 500, 550, 600, 650, 700, 800).map { weight ->
        Font(R.font.inter, FontWeight(weight), variationSettings = FontVariation.Settings(FontVariation.weight(weight)))
    },
)

private val marketType = Typography().run {
    fun TextStyle.inter() = copy(fontFamily = Inter, letterSpacing = (-0.008).em)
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
    private const val STYLE = "style"

    private var systemDark by mutableStateOf(false)
    var darkMix by mutableStateOf(0f)
        internal set
    var styleMix by mutableStateOf(0f)
        internal set

    var theme by mutableStateOf(ThemeChoice.Light)
        private set
    var style by mutableStateOf(StyleChoice.Warm)
        private set
    var shopShown by mutableStateOf(true)
    var shopOffline by mutableStateOf(false)
    var coverShown by mutableStateOf(false)

    val dark: Boolean
        get() = theme == ThemeChoice.Dark || (theme == ThemeChoice.System && systemDark)
    val slate: Boolean
        get() = style == StyleChoice.Slate

    fun load(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val nightMask = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        systemDark = nightMask == Configuration.UI_MODE_NIGHT_YES
        theme = ThemeChoice.entries.firstOrNull { it.name == prefs.getString(THEME, null) } ?: ThemeChoice.Light
        style = StyleChoice.entries.firstOrNull { it.name == prefs.getString(STYLE, null) } ?: StyleChoice.Warm
        darkMix = if (dark) 1f else 0f
        styleMix = if (slate) 1f else 0f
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

    fun chooseStyle(context: Context, choice: StyleChoice) {
        style = choice
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(STYLE, choice.name).apply()
    }

    fun followSystem(isDark: Boolean) {
        systemDark = isDark
    }
}

private fun tone(
    warmLight: Color,
    warmDark: Color,
    slateLight: Color = warmLight,
    slateDark: Color = warmDark,
): Color {
    val warm = lerp(warmLight, warmDark, Appearance.darkMix)
    val slate = lerp(slateLight, slateDark, Appearance.darkMix)
    return lerp(warm, slate, Appearance.styleMix)
}

private const val APP_SIZE_SCALE = 1.08f

val Int.pageDp: Dp get() = (this / APP_SIZE_SCALE).dp

val Chroma: Color get() = tone(Color(0xFFBF5021), Color(0xFFD9622B), Color(0xFFF04E16), Color(0xFFFF6833))
val ChromaHighlight: Color get() = tone(Color(0xFFD16130), Color(0xFFE5753F), Color(0xFFF6602A), Color(0xFFFF7A4A))
val ChromaDeep: Color get() = tone(Color(0xFFA3431B), Color(0xFFBD4F1F), Color(0xFFD43907), Color(0xFFDC4812))
val ChromaBorder: Color get() = tone(Color(0xFF8C3612), Color(0xFF9E3F18), Color(0xFFB32D03), Color(0xFFB32D03))
fun canvasOf(dark: Boolean, slate: Boolean = Appearance.slate) =
    if (slate) {
        if (dark) Color(0xFF0C0D11) else Color(0xFFF1F3F7)
    } else {
        if (dark) Color(0xFF1E1D1B) else Color(0xFFF6F4F0)
    }
val Canvas: Color get() = tone(Color(0xFFF6F4F0), Color(0xFF1E1D1B), Color(0xFFF1F3F7), Color(0xFF0C0D11))
val Panel: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF282725), Color(0xFFFFFFFF), Color(0xFF15171F))
val PanelBottom: Color get() = tone(Color(0xFFFCFBF8), Color(0xFF232220), Color(0xFFF9FAFD), Color(0xFF111319))
val Card: Color get() = Panel
val Surface: Color get() = tone(Color(0xFFF4F1EC), Color(0xFF333230), Color(0xFFF6F8FC), Color(0xFF1D202B))
val SurfaceStrong: Color get() = tone(Color(0xFFEBE7E0), Color(0xFF41403C), Color(0xFFEAEFF6), Color(0xFF272B3A))
val SwitchOff: Color get() = tone(Color(0xFFC4BDB0), Color(0xFF5F5D57), Color(0xFFC5CBD8), Color(0xFF484E64))
val Ink: Color get() = tone(Color(0xFF1F1D1A), Color(0xFFF7F6F3), Color(0xFF101218), Color(0xFFF4F5F8))
val InkSoft: Color get() = tone(Color(0xFF48443D), Color(0xFFC9C6BF), Color(0xFF363C48), Color(0xFFCED4E2))
val InkMuted: Color get() = tone(Color(0xFF6E695F), Color(0xFFABA79F), Color(0xFF626A79), Color(0xFF9CA3B4))
val MutedIcon: Color get() = tone(Color(0xFFA8A297), Color(0xFF76736C), Color(0xFF8D96A6), Color(0xFF6E768A))
val MutedBadge: Color get() = tone(Color(0xFFD8D2C7), Color(0xFF4A4945), Color(0xFFD5DCE8), Color(0xFF323748))
val BorderStrong: Color get() = tone(Color(0xFFD3CCBF), Color(0x38FFFFFF), Color(0xFFC9D0DE), Color(0x33FFFFFF))
val BubbleBorder: Color get() = tone(Color(0xFFE6E0D6), Color(0x1FFFFFFF), Color(0xFFE2E6EF), Color(0x1DFFFFFF))
val BubbleOther: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF333230), Color(0xFFFFFFFF), Color(0xFF1D202B))
val BubbleMuted: Color get() = tone(Color(0xFF777166), Color(0xFFABA79F), Color(0xFF626A79), Color(0xFF9CA3B4))
val AvatarBlank: Color get() = tone(Color(0xFFF3E5DB), Color(0xFF4A3A33), Color(0xFFFFE6DC), Color(0xFF3B231C))
val AvatarBlankIcon: Color get() = tone(Color(0xFFC98A68), Color(0xFFD98E72), Color(0xFFD63B08), Color(0xFFFB9A71))
val BubbleMine: Color get() = tone(Color(0xFFE9E4DB), Color(0xFF41403C), Color(0xFFE4E9F3), Color(0xFF2A2F3F))
val BubbleMineText: Color get() = tone(Color(0xFF1F1D1A), Color.White, Color(0xFF101218), Color.White)
val BubbleMineMuted: Color get() = tone(Color(0xFF6E695F), Color(0xC2FFFFFF), Color(0xFF626A79), Color(0xC2D4DCEB))
val BubbleMineFailed: Color get() = tone(Color(0xFFB8402F), Color(0xFFFFD3D6), Color(0xFFC62828), Color(0xFFFFD3D6))
val Danger: Color get() = tone(Color(0xFFB8402F), Color(0xFFF2705F), Color(0xFFC62828), Color(0xFFF0625D))
val Dock: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF302F2D), Color(0xFFFFFFFF), Color(0xFF161820))
val DockAccent: Color get() = Ink
val SkeletonBase: Color get() = tone(Color(0xFFE9E5DE), Color(0xFF34322F), Color(0xFFE6E9F1), Color(0xFF222633))
val SkeletonLight: Color get() = tone(Color(0xFFF7F4EF), Color(0xFF45423E), Color(0xFFF5F7FB), Color(0xFF2D3242))
val DockPill: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF55534E), Color(0xFFFFFFFF), Color(0xFF2B3040))
val Fab: Color get() = tone(Color(0xFF1F1D1A), Color(0xFF41403C), Color(0xFF101218), Color(0xFF272B3A))
val OnFab: Color get() = Color.White
val Stage: Color get() = tone(Color(0xFFF3EFE8), Color(0xFF222120), Color(0xFFEEF1F7), Color(0xFF101218))
val DoodleInk: Color get() = tone(Color(0xFFEAE4D9), Color(0xFF2C2B29), Color(0xFFE2E6F0), Color(0xFF1B1E28))
val Cover: Color get() = Chroma
val Online: Color get() = tone(Color(0xFF22C55E), Color(0xFF3DD68C), Color(0xFF14844E), Color(0xFF45C486))
val SoftShadow: Color get() = tone(Color(0x26282014), Color(0x66000000), Color(0x22101218), Color(0x66000000))
val HeaderLine: Color get() = tone(Color(0xFFEBE6DE), Color(0x1FFFFFFF), Color(0xFFE2E6EF), Color(0x1AFFFFFF))
val SwitchBox: Color get() = tone(Color(0xFFF4F1EC), Color(0xFF3A3936), Color(0xFFEAEFF6), Color(0xFF1C1F29))
val SwitchOn: Color get() = tone(Color(0xFFFFFFFF), Color(0xFF55534E), Color(0xFFFFFFFF), Color(0xFF2D3244))
val InkTop: Color get() = tone(Color(0xFF33302A), Color(0xFFFAF8F4), Color(0xFF272B36), Color(0xFFF8F9FC))
val InkBottom: Color get() = tone(Color(0xFF1A1815), Color(0xFFE4DFD5), Color(0xFF101218), Color(0xFFDFE4EE))
val OnInkGloss: Color get() = tone(Color.White, Color(0xFF1F1D1A), Color.White, Color(0xFF101218))
val CountRed: Color get() = tone(Color(0xFFB8402F), Color(0xFFB8402F), Color(0xFFC62828), Color(0xFFC62828))
val Ember: Color get() = tone(Color(0xFFBF5021), Color(0xFFBF5021), Color(0xFFF04E16), Color(0xFFF04E16))

/** The still light on the page: the same three soft lights as html::before in web-app/src/styles/ambient.css. */
val LightA: Color get() = tone(Color(0x24E2703A), Color(0x24D9622B), Color(0x18F0622C), Color(0x1FF05820))
val LightB: Color get() = tone(Color(0x28EEB660), Color(0x16D69A4A), Color(0x1D5C80F6), Color(0x254668E8))
val LightC: Color get() = tone(Color(0x217E98BE), Color(0x186C80A4), Color(0x168E68E2), Color(0x1A7C52D6))
val Glass1: Color get() = tone(Color(0xB3FFFFFF), Color(0x13FFFAF2), Color(0xB3FFFFFF), Color(0x13D6E0FF))
val Glass2: Color get() = tone(Color(0x85FFFFFF), Color(0x0AFFFAF2), Color(0x85FFFFFF), Color(0x0AD6E0FF))
val GlassEdge: Color get() = tone(Color(0x1F4A3A24), Color(0x1AFFFAF2), Color(0x1A101218), Color(0x1CD6E0FF))
val GlassBar: Color get() = tone(Color(0xCCFBF8F3), Color(0xCC22201D), Color(0xCCF6F8FD), Color(0xCC0E1016))
val GlassCard: Brush get() = Brush.verticalGradient(listOf(Glass1, Glass2))

/** Paints [base] with the ambient light on it. [top] is how far below the top of the screen this drawing starts. */
fun DrawScope.drawAmbient(base: Color, top: Float = 0f) {
    drawRect(base)
    val height = size.height + top
    fun light(color: Color, x: Float, y: Float, radius: Float) {
        val center = Offset(size.width * x, height * y - top)
        drawRect(Brush.radialGradient(listOf(color, color.copy(alpha = 0f)), center = center, radius = radius))
    }
    val reach = maxOf(size.width, height * 0.5f)
    light(LightA, 0.04f, -0.06f, reach)
    light(LightB, 1.04f, 0.16f, reach)
    light(LightC, 0.58f, 1.1f, reach)
}

fun Modifier.ambient(base: Color? = null): Modifier = drawBehind { drawAmbient(base ?: Canvas) }

/**
 * A soft shadow under a see-through surface. Modifier.shadow also darkens what is inside the shape, which shows through
 * glass, so this one is only painted around it.
 */
fun Modifier.floating(shape: Shape, elevation: Dp): Modifier = drawWithCache {
    val path = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithCache)) }
    val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        color = android.graphics.Color.BLACK
        setShadowLayer(elevation.toPx() * 2f, 0f, elevation.toPx() * 0.7f, SoftShadow.toArgb())
    }
    onDrawBehind {
        clipPath(path, ClipOp.Difference) {
            drawIntoCanvas { it.nativeCanvas.drawPath(path.asAndroidPath(), paint) }
        }
    }
}

fun Modifier.glossPrimary(shape: Shape, elevation: Dp = 4.dp): Modifier = this
    .shadow(elevation, shape, ambientColor = SoftShadow, spotColor = SoftShadow)
    .clip(shape)
    .background(Brush.verticalGradient(listOf(ChromaHighlight, ChromaDeep)))
    .border(1.dp, ChromaBorder, shape)

fun Modifier.glossInk(shape: Shape, elevation: Dp = 4.dp): Modifier = this
    .shadow(elevation, shape, ambientColor = SoftShadow, spotColor = SoftShadow)
    .clip(shape)
    .background(Brush.verticalGradient(listOf(InkTop, InkBottom)))
    .border(1.dp, tone(Color(0xFF1F1D1A), Color(0x24FFFFFF)), shape)

fun Modifier.glossGhost(shape: Shape, elevation: Dp = 1.dp): Modifier = this
    .shadow(elevation, shape, ambientColor = SoftShadow, spotColor = SoftShadow)
    .clip(shape)
    .background(Brush.verticalGradient(listOf(Panel, PanelBottom)))
    .border(1.dp, BubbleBorder, shape)

/**
 * A glass surface. On the page itself it is see-through, so the ambient light comes through. With [over] it lies on
 * moving content, which Android can't blur cheaply, so there it stays nearly solid and text under it can't show.
 */
fun Modifier.glassPanel(shape: Shape, elevation: Dp = 6.dp, highlight: Color? = null, over: Boolean = false): Modifier = this
    .floating(shape, elevation)
    .clip(shape)
    .background(if (over) Brush.verticalGradient(listOf(Panel.copy(alpha = 0.97f), PanelBottom.copy(alpha = 0.94f))) else GlassCard)
    .border(1.dp, highlight ?: GlassEdge, shape)

@Composable
fun MarketTheme(content: @Composable () -> Unit) {
    val view = LocalView.current
    val density = LocalDensity.current
    val systemDark = isSystemInDarkTheme()
    val dark = Appearance.dark
    val slate = Appearance.slate
    val darkMix = animateFloatAsState(if (dark) 1f else 0f, tween(180), label = "appTheme").value
    val styleMix = animateFloatAsState(if (slate) 1f else 0f, tween(180), label = "appStyle").value
    val darkIcons = !dark
    val overCover = Appearance.coverShown && !Appearance.shopShown
    val darkAbove = if (Appearance.shopOffline) !dark else darkIcons && !overCover

    LaunchedEffect(dark, slate) { (view.context as Activity).window.setBackgroundDrawable(ColorDrawable(canvasOf(dark, slate).toArgb())) }
    SideEffect {
        Appearance.followSystem(systemDark)
        Appearance.darkMix = darkMix
        Appearance.styleMix = styleMix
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

private val roleLightWarm = mapOf(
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

private val roleLightSlate = roleLightWarm + ("green" to Color(0xFF14844E))

private val roleDarkWarm = mapOf(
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

private val roleDarkSlate = roleDarkWarm + ("green" to Color(0xFF45C486))

fun roleColor(key: String?): Color? = key?.let {
    if (it.length == 7 && it.startsWith("#")) {
        it.substring(1).toLongOrNull(16)?.let { value -> Color(0xFF000000 or value) }
    } else {
        when {
            Appearance.dark && Appearance.slate -> roleDarkSlate
            Appearance.dark -> roleDarkWarm
            Appearance.slate -> roleLightSlate
            else -> roleLightWarm
        }[it]
    }
}
