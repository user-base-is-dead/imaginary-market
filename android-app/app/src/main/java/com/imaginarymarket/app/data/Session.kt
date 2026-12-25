package com.imaginarymarket.app.data

import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebSettings
import com.imaginarymarket.app.BuildConfig
import java.util.TimeZone
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import okhttp3.Request

private const val COOKIE = "im_session"

class Session(context: Context) {
    private val jar by lazy(LazyThreadSafetyMode.PUBLICATION) { CookieManager.getInstance() }
    private val endings = MutableSharedFlow<Unit>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    val agent: String by lazy(LazyThreadSafetyMode.PUBLICATION) {
        "${WebSettings.getDefaultUserAgent(context)} ImaginaryMarketApp/${BuildConfig.VERSION_NAME}"
    }
    val ended: SharedFlow<Unit> = endings
    val active: Boolean get() = tokenIn(cookies()).let { it != null && it != dead }

    private var dead: String? = null

    private fun cookies(): String = jar.getCookie(BuildConfig.SITE_URL).orEmpty()

    private fun tokenIn(cookies: String): String? =
        cookies.split("; ").firstOrNull { it.startsWith("$COOKIE=") }?.substringAfter('=')?.ifEmpty { null }

    fun sign(request: Request.Builder): Request.Builder {
        val cookies = cookies()
        if (cookies.isNotEmpty()) request.header("Cookie", cookies)
        return request
            .header("User-Agent", agent)
            .header("Origin", BuildConfig.SITE_URL)
            .header("X-Timezone", TimeZone.getDefault().id)
    }

    fun refused(request: Request) {
        val used = tokenIn(request.header("Cookie").orEmpty())
        if (used == null || used != tokenIn(cookies())) return
        dead = used
        endings.tryEmit(Unit)
    }

    fun keep() = jar.flush()

    fun clear() {
        jar.setCookie(BuildConfig.SITE_URL, "$COOKIE=; Max-Age=0; Path=/")
        jar.flush()
    }
}
