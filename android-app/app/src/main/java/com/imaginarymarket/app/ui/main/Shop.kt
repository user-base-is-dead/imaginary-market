package com.imaginarymarket.app.ui.main

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.imaginarymarket.app.BuildConfig
import com.imaginarymarket.app.ui.chat.copyText
import com.imaginarymarket.app.ui.theme.Appearance
import com.imaginarymarket.app.ui.theme.StyleChoice
import com.imaginarymarket.app.ui.theme.ThemeChoice
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import org.json.JSONException
import org.json.JSONObject

private const val PREFS = "shop"
private const val LABELS = "labels"
private const val SERVER_ERROR = 500
private const val ARRIVAL_LIMIT = 900L
private const val DRAWN_LIMIT = 300L
private const val LOOK_EVERY = 400L
private const val SILENCE_LIMIT = 12_000L
private const val HIDDEN_AFTER = 120L
private const val REST_AFTER = 500L
private val outside = setOf("http", "https", "mailto", "tel")

object Shop {
    private val site = BuildConfig.SITE_URL.toUri()
    private val waiting = mutableListOf<String>()
    private val accounts = MutableSharedFlow<String?>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private var view: WebView? = null
    private var loading = false
    private var unread = 0
    private var inboxCount = 0
    var profileName by mutableStateOf("")
        private set
    var profilePhoto by mutableStateOf("")
        private set
    var profileHandle by mutableStateOf("")
        private set

    fun showInboxCount(count: Int) {
        inboxCount = count
        call("inbox?.($count)")
    }

    private var arrival: Runnable? = null
    private val rest = Runnable { view?.onPause() }

    /** Nothing has come for a while: a server that is off often doesn't even refuse, and the phone would wait for minutes. */
    private val silence = Runnable {
        val page = view ?: return@Runnable
        if (!pending) return@Runnable
        page.stopLoading()
        fail()
    }

    /** Pages that don't speak to the app (the admin panel) are there once something is drawn in them. */
    private val look = object : Runnable {
        override fun run() {
            val page = view ?: return
            if (!pending) return
            page.evaluateJavascript("!!document.querySelector('#main')") { there ->
                if (!pending || view !== page) return@evaluateJavascript
                if (there == "true") whenDrawn(page) { arrive() } else page.postDelayed(this, LOOK_EVERY)
            }
        }
    }

    var address = "/"
    val account: SharedFlow<String?> = accounts
    var generation by mutableIntStateOf(0)
        private set
    var labels by mutableStateOf(listOf("Buy & Sell", "Chats", "Wallet"))
        private set
    var painted by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set

    /** A page was asked for and isn't there yet. */
    var pending by mutableStateOf(true)
        private set
    var retrying by mutableStateOf(false)
        private set
    var supportOnline by mutableStateOf(false)
        private set
    var supportUnread by mutableIntStateOf(0)
        private set
    var cover by mutableStateOf("")
        private set
    var storeId by mutableStateOf("")
        private set
    var storeStatus by mutableStateOf("")
        private set

    /** Where my store's chat with the admins is, and whether it has something I haven't read or answered. */
    var storeChat by mutableStateOf("")
        private set
    var storeChatNew by mutableStateOf(false)
        private set
    var supportOver by mutableStateOf(false)
        private set

    fun load(context: Context) {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(LABELS, null)?.split('\n')
        if (saved?.size == Section.entries.size) labels = saved
    }

    fun open(path: String) = visit(path, aside = true)

    fun home() = visit("/", aside = false)

    fun signIn(next: String) = visit("/login?next=" + Uri.encode(next), aside = false)

    fun openSupport() {
        val page = view ?: return
        wake()
        call("support(true)") { heard ->
            if (heard) whenDrawn(page) { supportOver = true } else Route.visitShop()
        }
    }

    fun closeSupport() {
        supportOver = false
        view?.postDelayed({ call("support(false)") }, HIDDEN_AFTER)
    }

    fun showTheme() {
        call("theme('${Appearance.theme.name.lowercase()}', ${Appearance.dark}, '${Appearance.style.name.lowercase()}')")
    }

    fun showUnread(count: Int) {
        unread = count
        call("unread($count)")
    }

    fun checkAccount() = call("session()")

    /** The name, photo or payout wallet was changed, maybe on another device: the page and the app both ask again. */
    fun accountChanged() {
        checkAccount()
        accounts.tryEmit("changed")
    }

    fun leave() = tell("leave()", "/")

    fun back(onLeave: () -> Unit) {
        val page = view ?: return onLeave()
        page.evaluateJavascript("window.marketApp?.back()") { answer ->
            when (answer) {
                "\"handled\"" -> Unit
                "\"leave\"" -> if (openedByAdmin(page)) page.goBack() else onLeave()
                else -> if (page.canGoBack()) page.goBack() else onLeave()
            }
        }
    }

    private fun openedByAdmin(page: WebView): Boolean {
        val steps = page.copyBackForwardList()
        val before = steps.getItemAtIndex(steps.currentIndex - 1) ?: return false
        return Uri.parse(before.url).path.orEmpty().startsWith("/admin")
    }

    fun retry() {
        retrying = true
        tryAgain()
    }

    /** Without a sign of it: the message stays until the page is there. */
    fun tryAgain() {
        if (pending) return
        load(view ?: return, address)
    }

    private fun load(page: WebView, path: String) {
        loading = true
        begin(page)
        page.loadUrl(BuildConfig.SITE_URL + path)
    }

    private fun begin(page: WebView) {
        pending = true
        listen(page)
    }

    /** Every sign of life gives it the whole time again. */
    private fun listen(page: WebView) {
        page.removeCallbacks(silence)
        if (pending) page.postDelayed(silence, SILENCE_LIMIT)
    }

    fun wake() {
        val page = view ?: return
        page.removeCallbacks(rest)
        page.onResume()
    }

    fun hide() {
        val page = view ?: return
        val keyboard = page.context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        keyboard.hideSoftInputFromWindow(page.windowToken, 0)
        page.clearFocus()
        sleep()
    }

    fun sleep() {
        val page = view ?: return
        page.removeCallbacks(rest)
        page.postDelayed(rest, REST_AFTER)
    }

    private fun visit(path: String, aside: Boolean) {
        val page = view
        if (page == null) {
            address = path
            Route.visitShop()
            return
        }
        wake()
        val landing = object : Runnable {
            override fun run() {
                if (arrival !== this) return
                arrival = null
                Route.visitShop()
            }
        }
        arrival = landing
        page.postDelayed(landing, ARRIVAL_LIMIT)
        tell("go(${JSONObject.quote(path)}, $aside)", path)
    }

    private fun whenDrawn(page: WebView, then: () -> Unit) {
        var done = false
        val once = Runnable {
            if (done) return@Runnable
            done = true
            then()
        }
        page.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
            override fun onComplete(requestId: Long) = once.run()
        })
        page.postDelayed(once, DRAWN_LIMIT)
    }

    private fun call(command: String, onAnswer: (Boolean) -> Unit = {}) {
        val page = view ?: return onAnswer(false)
        page.evaluateJavascript("window.marketApp ? (window.marketApp.$command, true) : false") { onAnswer(it == "true") }
    }

    private fun tell(command: String, path: String) = call(command) { heard ->
        if (heard) return@call
        if (loading) waiting += command else view?.let { load(it, path) }
        arrival?.run()
    }

    private fun isSite(uri: Uri) = uri.scheme == site.scheme && uri.host == site.host && uri.port == site.port

    private fun hear(context: Context, text: String) {
        val message = try {
            JSONObject(text)
        } catch (_: JSONException) {
            return
        }
        when (message.optString("event")) {
            "ready" -> {
                loading = false
                view?.let(::listen)
                showTheme()
                showUnread(unread)
                showInboxCount(inboxCount)
                waiting.toList().also { waiting.clear() }.forEach { call(it) }
            }
            "shown" -> whenDrawn(view ?: return) { arrive() }
            "inbox" -> com.imaginarymarket.app.update.AppUpdate.pageOpen = !com.imaginarymarket.app.update.AppUpdate.pageOpen
            "identity" -> {
                profileName = message.optString("name")
                profileHandle = message.optString("username")
                profilePhoto = message.optString("photo")
            }
            "profile" -> {
                cover = message.optString("cover")
                storeId = message.optString("store")
                storeStatus = message.optString("storeStatus")
                storeChat = message.optString("storeChat")
                storeChatNew = message.optBoolean("storeChatNew")
            }
            "storeAlert" -> {
                val title = message.optString("title").ifEmpty { "Store update" }
                val body = message.optString("body")
                com.imaginarymarket.app.alerts.MessageNotifier.postStoreAlert(
                    context,
                    message.optString("storeId"),
                    title,
                    body,
                    message.optString("path").ifEmpty { "/sell" },
                )
                checkAccount()
            }
            "page" -> {
                val landing = arrival ?: return
                whenDrawn(view ?: return) { landing.run() }
            }
            "open" -> Route.follow(message.optString("path"))
            "back" -> if (supportOver) closeSupport() else Route.returnFromShop()
            "account" -> accounts.tryEmit(if (message.isNull("account")) null else message.optString("account"))
            "support" -> {
                supportOnline = message.optBoolean("online")
                supportUnread = message.optInt("unread")
            }
            "labels" -> {
                val names = message.optJSONArray("labels") ?: return
                if (names.length() != Section.entries.size) return
                labels = List(names.length()) { names.getString(it) }
                context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(LABELS, labels.joinToString("\n")).apply()
            }
            "theme" -> {
                ThemeChoice.entries.firstOrNull { it.name.equals(message.optString("choice"), ignoreCase = true) }?.let { Appearance.chooseTheme(context, it) }
                StyleChoice.entries.firstOrNull { it.name.equals(message.optString("style"), ignoreCase = true) }?.let { Appearance.chooseStyle(context, it) }
            }
            "style" -> StyleChoice.entries.firstOrNull { it.name.equals(message.optString("style"), ignoreCase = true) }?.let { Appearance.chooseStyle(context, it) }
            "copy" -> copyText(context, message.optString("text"))
        }
    }

    private fun arrive() {
        view?.removeCallbacks(silence)
        pending = false
        painted = true
        failed = false
        retrying = false
    }

    private fun fail() {
        view?.removeCallbacks(silence)
        loading = false
        pending = false
        failed = true
        retrying = false
    }

    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    fun create(context: Context, agent: String, onPick: (ValueCallback<Array<Uri>>, WebChromeClient.FileChooserParams) -> Unit): WebView =
        MarketWebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
            setBackgroundColor(Color.TRANSPARENT)
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            defaultFocusHighlightEnabled = false
            isHorizontalScrollBarEnabled = false
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.userAgentString = agent
            ViewCompat.setOnApplyWindowInsetsListener(this) { _, _ -> WindowInsetsCompat.CONSUMED }
            webViewClient = Client
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(page: WebView, progress: Int) = listen(page)

                override fun onShowFileChooser(page: WebView, chosen: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                    onPick(chosen, params)
                    return true
                }
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                WebViewCompat.addWebMessageListener(this, "MarketHost", setOf(BuildConfig.SITE_URL)) { _, message, _, mainFrame, _ ->
                    if (mainFrame) message.data?.let { hear(context.applicationContext, it) }
                }
            }
            view = this
            painted = false
            failed = false
            retrying = false
            supportOver = false
            load(this, address)
        }

    fun release(page: WebView) {
        page.removeCallbacks(rest)
        page.removeCallbacks(silence)
        page.removeCallbacks(look)
        if (view === page) view = null
        page.destroy()
    }

    private object Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(page: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (isSite(uri)) return false
            if (request.isForMainFrame && request.hasGesture() && uri.scheme in outside) {
                val intent = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
                runCatching { page.context.startActivity(intent) }
            }
            return true
        }

        override fun onPageStarted(page: WebView, url: String, favicon: Bitmap?) {
            loading = true
            begin(page)
        }

        override fun onPageFinished(page: WebView, url: String) {
            loading = false
            page.removeCallbacks(look)
            look.run()
        }

        override fun doUpdateVisitedHistory(page: WebView, url: String, isReload: Boolean) {
            val uri = url.toUri()
            if (isSite(uri)) address = uri.encodedPath.orEmpty().ifEmpty { "/" } + uri.encodedQuery?.let { "?$it" }.orEmpty()
        }

        override fun onReceivedError(page: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) fail()
        }

        override fun onReceivedHttpError(page: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame && response.statusCode >= SERVER_ERROR) fail()
        }

        override fun onRenderProcessGone(page: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === page) generation++
            return true
        }
    }
}
