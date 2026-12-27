package com.imaginarymarket.app.ui.main

import android.net.Uri
import android.os.Bundle
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

enum class Section(val path: String) { Shop("/"), Chats("/chats"), Wallet("/wallet") }

sealed interface ChatLink {
    data class Join(val key: String) : ChatLink
    data class Message(val chatId: String, val messageId: String) : ChatLink
    data class Open(val chatId: String) : ChatLink
    data class Person(val username: String) : ChatLink
}

object Route {
    private const val SECTION = "section"
    private const val ADDRESS = "address"
    private val joinPath = Regex("^/join/([A-Za-z0-9_]+)/?$")
    private val messagePath = Regex("^/m/([0-9]+)/([0-9]+)/?$")

    var section by mutableStateOf(Section.Shop)
        private set
    var link by mutableStateOf<ChatLink?>(null)
    var settings by mutableStateOf<String?>(null)
    var settingsFromShop = false
        private set
    var asked = Section.Chats.path
        private set
    private var cameFrom = Section.Chats

    fun show(next: Section) {
        settingsFromShop = false
        asked = next.path
        section = next
    }

    fun follow(address: String) {
        val uri = Uri.parse(address)
        val path = uri.path.orEmpty()
        val wallet = path.startsWith("/wallet")
        if (!wallet) {
            link = linkOf(path, uri)
            settings = uri.getQueryParameter("settings")
        }
        settingsFromShop = section == Section.Shop && settings != null
        asked = address
        section = if (wallet) Section.Wallet else Section.Chats
    }

    fun openChat(chatId: String) = follow("/chats?chat=" + Uri.encode(chatId))

    fun visitShop() {
        if (section != Section.Shop) cameFrom = section
        section = Section.Shop
    }

    fun returnFromShop() = show(cameFrom)

    fun openSettings() = follow("/chats?settings=Main")

    private fun linkOf(path: String, uri: Uri): ChatLink? {
        joinPath.find(path)?.let { return ChatLink.Join(it.groupValues[1]) }
        messagePath.find(path)?.let { return ChatLink.Message(it.groupValues[1], it.groupValues[2]) }
        uri.getQueryParameter("chat")?.takeIf { it.isNotEmpty() }?.let { return ChatLink.Open(it) }
        return uri.getQueryParameter("to")?.takeIf { it.isNotEmpty() }?.let { ChatLink.Person(it) }
    }

    fun save(state: Bundle) {
        state.putString(SECTION, section.name)
        state.putString(ADDRESS, Shop.address)
    }

    fun restore(state: Bundle) {
        section = Section.entries.firstOrNull { it.name == state.getString(SECTION) } ?: Section.Shop
        Shop.address = state.getString(ADDRESS) ?: "/"
    }
}
