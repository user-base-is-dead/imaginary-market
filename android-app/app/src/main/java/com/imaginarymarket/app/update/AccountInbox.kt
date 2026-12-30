package com.imaginarymarket.app.update

import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.imaginarymarket.app.data.ApiClient
import com.imaginarymarket.app.data.ApiError
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.time.Instant

enum class InboxTab(val label: String) { Actions("Actions"), Stores("Stores"), Updates("Updates") }

internal class AccountInbox(private val api: ApiClient) {
    var notices by mutableStateOf(emptyList<AppAlert>())
        private set
    var failed by mutableStateOf(false)
        private set
    private val lock = Mutex()

    fun entries(): List<AppAlert> = (notices + AppUpdate.notices.map {
        it.copy(fresh = AppUpdate.isNew(it, AppUpdate.seenAt))
    } + AppUpdate.releaseAlerts).sortedByDescending { it.at }

    val unread get() = notices.count { it.fresh } + AppUpdate.unread + AppUpdate.unreadUpdateCount

    suspend fun refresh() = lock.withLock {
        try {
            val rows = api.market("/notices")?.getJSONArray("rows") ?: return@withLock
            notices = List(rows.length()) { parse(rows.getJSONObject(it)) }
            failed = false
        } catch (_: ApiError) {
            failed = true
        } catch (_: org.json.JSONException) {
            failed = true
        }
    }

    suspend fun read(tab: InboxTab) = lock.withLock {
        val latest = notices.firstOrNull { it.tab == tab }
        try {
            if (latest != null) {
                api.market("/notices", "POST", JSONObject().put("section", tab.name.lowercase()).put("through", latest.id))
                notices = notices.map { if (it.tab == tab) it.copy(fresh = false) else it }
            }
            if (tab == InboxTab.Updates) {
                AppUpdate.markSeen()
                AppUpdate.markUpdatesSeen()
            }
            failed = false
        } catch (_: ApiError) {
            failed = true
        }
    }

    private fun parse(row: JSONObject): AppAlert {
        val tab = when (row.optString("section")) {
            "actions" -> InboxTab.Actions
            "stores" -> InboxTab.Stores
            else -> InboxTab.Updates
        }
        val path = when {
            !row.isNull("product_slug") -> "/p/" + Uri.encode(row.getString("product_slug"))
            !row.isNull("store_id") -> "/sell/products/" + Uri.encode(row.getString("target")) + "?store=" + Uri.encode(row.getString("store_id"))
            !row.isNull("own_store") -> {
                val page = if (row.optBoolean("store_chat")) "/sell/chat?store=" else "/sell?store="
                page + Uri.encode(row.getString("own_store"))
            }
            else -> null
        }
        return AppAlert(
            id = row.getString("id"),
            title = (if (tab == InboxTab.Stores) "New from " else "") + row.getString("subject"),
            body = row.getString("detail"),
            at = runCatching { Instant.parse(row.getString("at")).toEpochMilli() }.getOrDefault(0L),
            fresh = !row.getBoolean("seen"),
            tab = tab,
            path = path,
        )
    }
}
