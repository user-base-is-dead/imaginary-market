package com.imaginarymarket.app.ui.theme

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import com.imaginarymarket.app.R
import kotlin.concurrent.thread
import kotlin.math.roundToInt

/**
 * The light waves behind every screen, the same as on the site. They come with the app as small pictures that
 * android-app/waves.mjs draws from web-app/vite.waves.js, so they are there from the first frame, also without internet.
 */
object Waves {
    private lateinit var context: Context
    private val pictures = arrayOfNulls<ImageBitmap>(4)
    private val files = intArrayOf(R.drawable.waves_light_tall, R.drawable.waves_dark_tall, R.drawable.waves_light_wide, R.drawable.waves_dark_wide)

    /** Reads the picture of the chosen mode before the first screen needs it. */
    fun load(from: Context, dark: Boolean) {
        context = from.applicationContext
        val screen = from.resources.displayMetrics
        thread(name = "waves") { picture(dark, screen.widthPixels > screen.heightPixels) }
    }

    private fun picture(dark: Boolean, wide: Boolean): ImageBitmap? {
        val index = (if (dark) 1 else 0) + if (wide) 2 else 0
        return pictures[index] ?: synchronized(this) {
            pictures[index] ?: BitmapFactory.decodeResource(context.resources, files[index])?.asImageBitmap()?.also { pictures[index] = it }
        }
    }

    /** Fills the screen with them. [top] is how far below the top of the screen this drawing starts. */
    fun DrawScope.drawWaves(mix: Float, top: Float) {
        if (mix < 1f) drawOne(dark = false, top, 1f)
        if (mix > 0f) drawOne(dark = true, top, mix)
    }

    private fun DrawScope.drawOne(dark: Boolean, top: Float, alpha: Float) {
        val height = size.height + top
        if (size.width < 1f || size.height < 1f) return
        val image = picture(dark, size.width > height) ?: return
        val scale = maxOf(size.width / image.width, height / image.height)
        val seen = IntSize((size.width / scale).roundToInt().coerceIn(1, image.width), (size.height / scale).roundToInt().coerceIn(1, image.height))
        val from = IntOffset(
            ((image.width - size.width / scale) / 2).roundToInt().coerceIn(0, image.width - seen.width),
            ((image.height - height / scale) / 2 + top / scale).roundToInt().coerceIn(0, image.height - seen.height),
        )
        drawImage(image, from, seen, dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()), alpha = alpha, filterQuality = FilterQuality.Medium)
    }
}
