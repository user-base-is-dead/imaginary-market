package com.imaginarymarket.app.data

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import java.io.ByteArrayOutputStream
import java.io.IOException
import kotlin.math.max
import kotlin.math.roundToInt

/** The same as "avatar" in market-backend/src/lib/photos.ts. The server finishes whatever doesn't fit it. */
private const val SIDE = 320
private const val MAX_BYTES = 30 * 1024
private val QUALITY = listOf(84, 78, 72, 66)

/**
 * The picture of a group or channel, made small on the phone, so that sending it takes a moment on any connection.
 * Null when the phone can't: the photo then goes as it is.
 */
fun smallPhoto(resolver: ContentResolver, uri: Uri): ByteArray? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
    val bitmap = try {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
            val scale = max(SIDE.toFloat() / info.size.width, SIDE.toFloat() / info.size.height)
            val width = max(SIDE, (info.size.width * scale).roundToInt())
            val height = max(SIDE, (info.size.height * scale).roundToInt())
            val left = (width - SIDE) / 2
            val top = (height - SIDE) / 2
            decoder.setTargetSize(width, height)
            decoder.crop = Rect(left, top, left + SIDE, top + SIDE)
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
    } catch (_: IOException) {
        return null
    }
    @Suppress("DEPRECATION")
    val webp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Bitmap.CompressFormat.WEBP_LOSSY else Bitmap.CompressFormat.WEBP
    var bytes = ByteArray(0)
    for (quality in QUALITY) {
        bytes = ByteArrayOutputStream().also { bitmap.compress(webp, quality, it) }.toByteArray()
        if (bytes.size <= MAX_BYTES) break
    }
    bitmap.recycle()
    return bytes.takeIf { it.isNotEmpty() }
}
