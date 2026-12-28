package com.imaginarymarket.app

import android.app.Application
import com.imaginarymarket.app.security.AppIntegrity
import com.imaginarymarket.app.data.ApiClient
import com.imaginarymarket.app.data.AuthRepository
import com.imaginarymarket.app.data.ChannelRepository
import com.imaginarymarket.app.data.ChatRepository
import com.imaginarymarket.app.data.PostRepository
import com.imaginarymarket.app.data.RealtimeClient
import com.imaginarymarket.app.data.RoleRepository
import com.imaginarymarket.app.data.RoomRepository
import com.imaginarymarket.app.data.Session
import com.imaginarymarket.app.ui.theme.Appearance
import kotlinx.coroutines.flow.MutableSharedFlow

class MarketApp : Application() {
    override fun onCreate() {
        super.onCreate()
        if (!AppIntegrity.isClean(this)) {
            throw SecurityException("Integrity check failed")
        }
        Appearance.load(this)
        getExternalFilesDir(null)
    }

    val session by lazy { Session(this) }
    internal val api by lazy { ApiClient(session) }

    val walletOrderUpdates = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    val http get() = api.http
    val auth by lazy { AuthRepository(api, session) }
    val chats by lazy { ChatRepository(api) }
    val rooms by lazy { RoomRepository(api, chats) }
    val roles by lazy { RoleRepository(api) }
    val channels by lazy { ChannelRepository(api, getSharedPreferences("channels", MODE_PRIVATE)) }
    val posts by lazy { PostRepository(api) }

    fun newRealtime(background: Boolean = false) = RealtimeClient(api, session, background)
}
