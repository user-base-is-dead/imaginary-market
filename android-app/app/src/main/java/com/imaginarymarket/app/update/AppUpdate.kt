package com.imaginarymarket.app.update

import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.os.storage.StorageManager
import android.provider.Settings
import android.widget.Toast
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.imaginarymarket.app.BuildConfig
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

const val APP_PLATFORM = "android"
val APP_VERSION: String get() = BuildConfig.VERSION_CODE.toString()
private const val PLAY_STORE = "com.android.vending"
private const val UPDATE_PREFIX = "im-update"
private const val DOWNLOAD_TRIES = 3

data class Release(
    val code: Int,
    val name: String,
    val notes: String,
    val downloadUrl: String,
    val playUrl: String,
    val at: Long,
)

enum class DownloadState { Idle, Downloading, Installing, Ready, Failed }

data class AppAlert(
    val id: String,
    val title: String,
    val body: String,
    val at: Long,
    val tab: InboxTab = InboxTab.Updates,
    val path: String? = null,
    val fresh: Boolean = false,
)

private const val ALERT_PREFS = "app_alerts"
private const val SEEN_AT = "seen_at"
private const val SEEN_UPDATES = "seen_updates"
private const val ANNOUNCED_VERSION = "announced_version"
private const val NOTICES = "notices"

object AppUpdate {
    var required by mutableStateOf(false)
    var latest by mutableStateOf<Release?>(null)
        private set
    var flags by mutableStateOf(JSONObject())
        private set
    var lastCheckSucceeded by mutableStateOf<Boolean?>(null)
        private set
    var download by mutableStateOf(DownloadState.Idle)
        private set
    var progress by mutableFloatStateOf(0f)
        private set
    var problem by mutableStateOf("")
        private set

    private fun report(context: Context, text: String) {
        problem = text
        if (text.isNotEmpty()) Toast.makeText(context.applicationContext, text, Toast.LENGTH_LONG).show()
    }
    private var readyCode = 0
    private var releases by mutableStateOf(emptyList<Release>())
        private set
    var notices by mutableStateOf(emptyList<AppAlert>())
        private set
    private var seenUpdates by mutableStateOf(emptySet<String>())
    var seenAt by mutableStateOf(0L)
        private set
    var pageOpen by mutableStateOf(false)
    private var context: Context? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val unread: Int get() = notices.count { isNew(it, seenAt) }
    private val unreadUpdates: List<Release> get() = releases.filter { it.code > BuildConfig.VERSION_CODE && "release-${it.code}" !in seenUpdates }
    val releaseAlerts get() = releases.map {
        AppAlert("release-${it.code}", "Imaginary Market ${it.name}", it.notes, it.at, fresh = it in unreadUpdates)
    }
    val unreadUpdateCount: Int get() = unreadUpdates.size

    fun isNew(alert: AppAlert, since: Long): Boolean =
        alert.at > since

    fun attach(app: Context) {
        context = app.applicationContext
        seenAt = prefs()?.getLong(SEEN_AT, 0L) ?: 0L
        seenUpdates = prefs()?.getStringSet(SEEN_UPDATES, emptySet()).orEmpty().toSet()
        scope.launch(Dispatchers.IO) {
            app.cacheDir.listFiles()?.forEach { file ->
                val code = file.name.removePrefix("$UPDATE_PREFIX-").removeSuffix(".apk").toIntOrNull()
                if (file.name.startsWith(UPDATE_PREFIX) && (code == null || code <= BuildConfig.VERSION_CODE)) file.delete()
            }
        }
    }

    private fun prefs() = context?.getSharedPreferences(ALERT_PREFS, Context.MODE_PRIVATE)

    fun markSeen() {
        seenAt = maxOf(System.currentTimeMillis(), notices.maxOfOrNull { it.at } ?: 0L)
        prefs()?.edit()?.putLong(SEEN_AT, seenAt)?.apply()
    }

    fun markUpdatesSeen() {
        seenUpdates = (seenUpdates + unreadUpdates.map { "release-${it.code}" }).filterTo(mutableSetOf()) {
            (it.removePrefix("release-").toIntOrNull() ?: 0) > BuildConfig.VERSION_CODE
        }
        prefs()?.edit()?.putStringSet(SEEN_UPDATES, seenUpdates)?.apply()
    }

    fun showAnnouncement(code: Int): Boolean {
        val store = prefs() ?: return false
        if (code <= store.getInt(ANNOUNCED_VERSION, 0)) return false
        store.edit().putInt(ANNOUNCED_VERSION, code).apply()
        return true
    }

    private fun notices(current: String): List<Pair<String, Long>> {
        val store = prefs() ?: return emptyList()
        val saved = try {
            JSONArray(store.getString(NOTICES, "[]"))
        } catch (_: JSONException) {
            JSONArray()
        }
        val list = (0 until saved.length()).mapNotNull { index ->
            saved.optJSONObject(index)?.let { it.optString("text") to it.optLong("at") }
        }.toMutableList()
        if (current.isNotBlank() && list.none { it.first == current }) {
            list.add(current to System.currentTimeMillis())
            val out = JSONArray()
            list.takeLast(30).forEach { (text, at) -> out.put(JSONObject().put("text", text).put("at", at)) }
            store.edit().putString(NOTICES, out.toString()).apply()
        }
        return list.takeLast(30)
    }

    val available: Boolean get() = (latest?.code ?: 0) > BuildConfig.VERSION_CODE
    val notice: String get() = flags.optString("notice")

    fun enabled(feature: String): Boolean = flags.optBoolean(feature, true)

    private suspend fun versionJson(http: OkHttpClient, query: String = ""): JSONObject? = withContext(Dispatchers.IO) {
        try {
            val request = Request.Builder()
                .url("${BuildConfig.SITE_URL}/v1/app/version?platform=$APP_PLATFORM$query")
                .build()
            http.newCall(request).execute().use { response ->
                if (response.isSuccessful) response.body?.string()?.let(::JSONObject) else null
            }
        } catch (_: IOException) {
            null
        } catch (_: JSONException) {
            null
        }
    }

    private fun readRelease(json: JSONObject): Release = Release(
        code = json.optInt("versionCode"),
        name = json.optString("versionName"),
        notes = json.optString("notes"),
        downloadUrl = json.optString("downloadUrl"),
        playUrl = json.optString("playUrl"),
        at = json.optLong("createdAt"),
    )

    private fun readReleases(list: JSONArray): List<Release> = (0 until list.length())
        .mapNotNull { list.optJSONObject(it)?.let(::readRelease) }
        .distinctBy { it.code }
        .sortedByDescending { it.code }

    suspend fun loadHistory(http: OkHttpClient): List<Release>? =
        versionJson(http, "&history=1")?.optJSONArray("history")?.let(::readReleases)

    suspend fun check(http: OkHttpClient) {
        val json = versionJson(http)
        lastCheckSucceeded = json != null
        if (json == null) return
        val code = BuildConfig.VERSION_CODE
        val blocked = json.optJSONArray("blocked")
        val isBlocked = blocked != null && (0 until blocked.length()).any { blocked.optInt(it) == code }
        required = code < json.optInt("minVersion", 0) || isBlocked
        flags = json.optJSONObject("flags") ?: JSONObject()
        releases = json.optJSONArray("releases")?.let(::readReleases).orEmpty()
        notices = notices(flags.optString("notice")).map { (text, at) ->
            AppAlert(id = "notice-$at", title = "Message from Imaginary Market", body = text, at = at)
        }.sortedByDescending { it.at }
        latest = json.optJSONObject("latest")?.let(::readRelease)
        if (download == DownloadState.Ready && latest?.code != readyCode) {
            readyCode = 0
            download = DownloadState.Idle
        }
    }

    fun refresh(http: OkHttpClient) { scope.launch { check(http) } }

    private fun canInstall(context: Context): Boolean = context.packageManager.canRequestPackageInstalls()

    fun updateNow(context: Context, http: OkHttpClient) {
        scope.launch { start(context.applicationContext, http) }
    }

    fun fromPlayStore(context: Context): Boolean {
        val installer = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getInstallerPackageName(context.packageName)
            }
        } catch (_: Exception) {
            null
        }
        return installer == PLAY_STORE
    }

    fun openPlayStore(context: Context) {
        val release = latest
        val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(market)
        } catch (_: ActivityNotFoundException) {
            val web = release?.playUrl?.ifEmpty { null } ?: "https://play.google.com/store/apps/details?id=${context.packageName}"
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(web)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun updateFile(context: Context, code: Int) = File(context.cacheDir, "$UPDATE_PREFIX-$code.apk")

    private fun clearOldFiles(context: Context, keep: Int) {
        context.cacheDir.listFiles()?.forEach { file ->
            if (file.name.startsWith(UPDATE_PREFIX) && file.name != "$UPDATE_PREFIX-$keep.apk") file.delete()
        }
    }

    private fun signatures(info: PackageInfo?): Set<String>? {
        if (info == null) return null
        val list: Array<Signature>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.signingInfo?.apkContentsSigners
        } else {
            @Suppress("DEPRECATION")
            info.signatures
        }
        return list?.map { it.toCharsString() }?.toSet()?.ifEmpty { null }
    }

    private fun verified(context: Context, file: File, code: Int): Boolean {
        if (!file.isFile || file.length() == 0L) return false
        val manager = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            PackageManager.GET_SIGNING_CERTIFICATES
        } else {
            @Suppress("DEPRECATION")
            PackageManager.GET_SIGNATURES
        }
        val archive = manager.getPackageArchiveInfo(file.path, flags) ?: return false
        if (archive.packageName != context.packageName) return false
        val archiveCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) archive.longVersionCode else {
            @Suppress("DEPRECATION")
            archive.versionCode.toLong()
        }
        if (archiveCode != code.toLong() || archiveCode <= BuildConfig.VERSION_CODE) return false
        val installed = try {
            signatures(manager.getPackageInfo(context.packageName, flags))
        } catch (_: PackageManager.NameNotFoundException) {
            null
        }
        val incoming = signatures(archive)
        return installed != null && installed == incoming
    }

    private fun fetch(http: OkHttpClient, url: String, target: File): Boolean {
        val part = File(target.path + ".part")
        part.delete()
        return try {
            http.newCall(Request.Builder().url(url).header("Cache-Control", "no-cache").build()).execute().use { response ->
                val body = response.body
                if (!response.isSuccessful || body == null) return@use false
                val total = body.contentLength()
                part.outputStream().use { out ->
                    val input = body.byteStream()
                    val buffer = ByteArray(64 * 1024)
                    var done = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        out.write(buffer, 0, read)
                        done += read
                        if (total > 0) progress = done.toFloat() / total
                    }
                }
                if (total > 0 && part.length() != total) return@use false
                target.delete()
                part.renameTo(target)
            }
        } catch (_: IOException) {
            false
        } finally {
            part.delete()
        }
    }

    private suspend fun start(context: Context, http: OkHttpClient) {
        val release = latest
        if (download == DownloadState.Downloading || download == DownloadState.Installing || (!available && !required)) return
        if (fromPlayStore(context) || release == null || release.downloadUrl.isEmpty()) {
            openPlayStore(context)
            return
        }
        val file = updateFile(context, release.code)
        val cached = download == DownloadState.Ready && readyCode == release.code
        download = if (cached) DownloadState.Installing else DownloadState.Downloading
        progress = if (cached) 1f else 0f
        problem = ""
        val ok = withContext(Dispatchers.IO) {
            clearOldFiles(context, release.code)
            if (verified(context, file, release.code)) return@withContext true
            file.delete()
            repeat(DOWNLOAD_TRIES) { attempt ->
                val separator = if (release.downloadUrl.contains('?')) '&' else '?'
                val url = "${release.downloadUrl}${separator}try=${attempt + 1}-${System.currentTimeMillis()}"
                if (fetch(http, url, file) && verified(context, file, release.code)) return@withContext true
                file.delete()
            }
            false
        }
        readyCode = if (ok) release.code else 0
        download = if (ok) DownloadState.Ready else DownloadState.Failed
        if (!ok) report(context, "Download failed. Check your connection.")
        if (ok && latest?.code == release.code) install(context, file)
    }

    private fun freeBytes(context: Context): Long =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val storage = context.getSystemService(StorageManager::class.java)
            storage.getAllocatableBytes(storage.getUuidForPath(context.cacheDir))
        } else {
            context.cacheDir.usableSpace
        }

    private fun stage(context: Context, file: File): String? {
        val needed = file.length() * 2
        val free = try { freeBytes(context) } catch (_: IOException) { 0L }
        if (free < needed) {
            val missing = (needed - free + 1024 * 1024 - 1) / (1024 * 1024)
            return "Not enough storage. Free about ${maxOf(missing, 1)} MB on your phone and try again."
        }
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        params.setSize(file.length())
        val id = try { installer.createSession(params) } catch (_: Exception) { return "Could not start the install. Try again." }
        try {
            installer.openSession(id).use { session ->
                file.inputStream().use { input ->
                    session.openWrite("imaginary-market.apk", 0, file.length()).use { output ->
                        input.copyTo(output, 64 * 1024)
                        session.fsync(output)
                    }
                }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                val result = PendingIntent.getBroadcast(context, id, Intent(context, UpdateResult::class.java), flags)
                session.commit(result.intentSender)
            }
        } catch (e: Exception) {
            installer.abandonSession(id)
            return if (e is IOException && freeBytes(context) < needed) "Not enough storage. Free some space on your phone and try again."
            else "Could not install the update. Try again."
        }
        return null
    }

    internal fun finished(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
            context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        }
        scope.launch {
            if (status == PackageInstaller.STATUS_SUCCESS) return@launch
            download = DownloadState.Ready
            report(context, when (status) {
                PackageInstaller.STATUS_FAILURE_ABORTED -> ""
                PackageInstaller.STATUS_FAILURE_STORAGE -> "Not enough storage. Free some space on your phone and try again."
                PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
                    "This update cannot replace the Imaginary Market app on this phone."
                PackageInstaller.STATUS_FAILURE_BLOCKED -> "This phone blocked the install. Allow Imaginary Market to install apps and try again."
                else -> "Could not install the update. Try again."
            })
        }
    }

    private suspend fun install(context: Context, file: File) {
        if (!canInstall(context)) {
            val settings = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(settings)
            return
        }
        download = DownloadState.Installing
        problem = ""
        val failure = withContext(Dispatchers.IO) { stage(context, file) }
        if (failure != null) {
            download = DownloadState.Ready
            report(context, failure)
        }
    }
}

class UpdateResult : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        AppUpdate.finished(context, intent)
    }
}
