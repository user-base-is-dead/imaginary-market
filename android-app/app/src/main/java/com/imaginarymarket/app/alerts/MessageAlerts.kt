package com.imaginarymarket.app.alerts

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.imaginarymarket.app.MainActivity
import com.imaginarymarket.app.MarketApp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.data.ApiError
import com.imaginarymarket.app.data.Chat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

private val OLD_STATUS_CHANNELS = listOf("connection", "connection_quiet")
private const val MESSAGE_CHANNEL = "messages"
private const val STORE_CHANNEL = "store_updates"
private const val MESSAGE_ID = 2
private const val STORE_ID = 3
private const val PREFS = "alerts"
private const val BASELINE = "baseline"
private const val SETTINGS = "alert_settings"
private const val ENABLED = "enabled"
private const val SYNC_JOB_ID = 4102
private const val SYNC_INTERVAL_MS = 15 * 60_000L
const val EXTRA_CHAT_ID = "chatId"
const val EXTRA_OPEN_PATH = "openPath"

object AppState {
    var visible = false
}

object MessageAlerts {
    fun stop(context: Context) {
        context.getSystemService(JobScheduler::class.java)?.cancel(SYNC_JOB_ID)
        NotificationManagerCompat.from(context).cancelAll()
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }

    fun scheduleBackgroundSync(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        if (!enabled(context) || scheduler.getPendingJob(SYNC_JOB_ID) != null) return
        val job = JobInfo.Builder(SYNC_JOB_ID, ComponentName(context, AlertSyncJob::class.java))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(SYNC_INTERVAL_MS)
            .setPersisted(true)
            .build()
        scheduler.schedule(job)
    }

    fun enabled(context: Context) =
        context.getSharedPreferences(SETTINGS, Context.MODE_PRIVATE).getBoolean(ENABLED, true)

    fun setEnabled(context: Context, on: Boolean) {
        context.getSharedPreferences(SETTINGS, Context.MODE_PRIVATE).edit().putBoolean(ENABLED, on).apply()
        if (!on) {
            context.getSystemService(JobScheduler::class.java)?.cancel(SYNC_JOB_ID)
            NotificationManagerCompat.from(context).cancelAll()
        } else {
            scheduleBackgroundSync(context)
        }
    }
}

class AlertSyncJob : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var running: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val app = applicationContext as? MarketApp ?: return false
        if (!app.auth.hasSession || !MessageAlerts.enabled(this)) return false
        running?.cancel()
        running = scope.launch {
            val ok = MessageNotifier(this@AlertSyncJob).sync(needBaseline = true)
            jobFinished(params, !ok)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        running?.cancel()
        return true
    }
}

class MessageNotifier(private val context: Context) {
    private val app get() = context.applicationContext as MarketApp
    private val seen = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    init {
        createChannels(context)
    }

    suspend fun sync(needBaseline: Boolean): Boolean {
        return try {
            val chats = app.chats.list()
            val baseline = !needBaseline || seen.getBoolean(BASELINE, false)
            val editor = seen.edit()
            chats.forEach { chat ->
                val last = chat.lastAt ?: return@forEach
                if (chat.unreadCount == 0) NotificationManagerCompat.from(context).cancel(chat.id, MESSAGE_ID)
                if (baseline && last > seen.getLong(chat.id, 0L) && shouldAlert(chat)) post(chat, titleOf(chat))
                editor.putLong(chat.id, last)
            }
            editor.putBoolean(BASELINE, true).apply()
            true
        } catch (error: ApiError) {
            !(error.status == 401 && !app.auth.hasSession)
        }
    }

    private fun shouldAlert(chat: Chat) =
        !AppState.visible && !chat.muted && chat.status != "restricted" && chat.unreadCount > 0 &&
            !(chat.isRoom && chat.status == "request")

    private suspend fun titleOf(chat: Chat): String {
        if (chat.kind != "group" || chat.isOrder || chat.lastChatId.isEmpty()) return chat.name
        return try {
            val channel = app.channels.list(chat.id).channels.firstOrNull { it.id == chat.lastChatId }
            if (channel != null) "${chat.name} › #${channel.name}" else chat.name
        } catch (_: ApiError) {
            chat.name
        }
    }

    private fun post(chat: Chat, title: String) {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled() || !MessageAlerts.enabled(context)) return
        val open = Intent(context, MainActivity::class.java)
            .putExtra(EXTRA_CHAT_ID, chat.id)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(
            context,
            chat.id.hashCode(),
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val text = if (chat.kind == "group" && chat.lastSender.isNotEmpty()) "${chat.lastSender}: ${chat.lastText}" else chat.lastText.orEmpty()
        val notification = NotificationCompat.Builder(context, MESSAGE_CHANNEL)
            .setSmallIcon(R.drawable.ic_chats)
            .setContentTitle(title)
            .setContentText(text)
            .setSubText(if (chat.unreadCount > 1) "${chat.unreadCount} new messages" else null)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(tap)
            .build()
        try {
            manager.notify(chat.id, MESSAGE_ID, notification)
        } catch (_: SecurityException) {
        }
    }

    companion object {
        fun createChannels(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java)
            OLD_STATUS_CHANNELS.forEach(manager::deleteNotificationChannel)
            manager.createNotificationChannel(
                NotificationChannel(MESSAGE_CHANNEL, "Messages", NotificationManager.IMPORTANCE_HIGH),
            )
            manager.createNotificationChannel(
                NotificationChannel(STORE_CHANNEL, "Store updates", NotificationManager.IMPORTANCE_HIGH),
            )
        }

        /** Each store has one notification of its own, which opens what it is about. */
        fun postStoreAlert(context: Context, storeId: String, title: String, body: String, path: String) {
            createChannels(context)
            val manager = NotificationManagerCompat.from(context)
            if (!manager.areNotificationsEnabled() || !MessageAlerts.enabled(context)) return
            val open = Intent(context, MainActivity::class.java)
                .putExtra(EXTRA_OPEN_PATH, path)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            val tap = PendingIntent.getActivity(
                context,
                "store:$storeId".hashCode(),
                open,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = NotificationCompat.Builder(context, STORE_CHANNEL)
                .setSmallIcon(R.drawable.ic_row_store)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(tap)
                .build()
            try {
                manager.notify("store:$storeId", STORE_ID, notification)
            } catch (_: SecurityException) {
            }
        }
    }
}
