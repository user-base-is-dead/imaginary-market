package com.imaginarymarket.app.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.imaginarymarket.app.MarketApp
import com.imaginarymarket.app.alerts.MessageAlerts
import com.imaginarymarket.app.data.ApiError
import com.imaginarymarket.app.data.User
import com.imaginarymarket.app.ui.chats.SearchHistory
import com.imaginarymarket.app.ui.main.Route
import com.imaginarymarket.app.ui.main.Section
import com.imaginarymarket.app.ui.main.Shop
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

sealed interface SessionState {
    data object Loading : SessionState
    data object LoggedOut : SessionState
    data object Offline : SessionState
    data class LoggedIn(val user: User) : SessionState
}

class SessionViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as MarketApp
    private val auth = app.auth
    private val current = MutableStateFlow<SessionState>(SessionState.Loading)
    val state: StateFlow<SessionState> = current
    var notice by mutableStateOf<String?>(null)
    private var check: Job? = null
    private var leaving = false

    init {
        viewModelScope.launch {
            app.session.ended.collect {
                signedOut()
                Shop.checkAccount()
            }
        }
        viewModelScope.launch {
            Shop.account.collect { account ->
                if (account != null) {
                    app.session.keep()
                    restore()
                } else if (!leaving) {
                    signedOut()
                }
            }
        }
        restore()
    }

    /** `quiet`: asked again by itself, so the message stays until there is an answer. */
    fun restore(quiet: Boolean = false) {
        check?.cancel()
        if (!auth.hasSession) {
            signedOut()
            return
        }
        if (!quiet && current.value !is SessionState.LoggedIn) current.value = SessionState.Loading
        check = viewModelScope.launch {
            try {
                signedIn(auth.currentUser())
            } catch (error: ApiError) {
                when {
                    error.status == 401 || !auth.hasSession -> signedOut()
                    current.value !is SessionState.LoggedIn -> current.value = SessionState.Offline
                }
            }
        }
    }

    fun logout(everywhere: Boolean) {
        if (leaving) return
        leaving = true
        viewModelScope.launch {
            try {
                auth.logout(everywhere)
                Route.show(Section.Shop)
                signedOut()
                Shop.leave()
            } catch (error: ApiError) {
                notice = error.message
            } finally {
                leaving = false
            }
        }
    }

    private fun signedIn(user: User) {
        val before = (current.value as? SessionState.LoggedIn)?.user
        if (before != null && before.id != user.id) forget()
        current.value = SessionState.LoggedIn(user)
    }

    private fun signedOut() {
        check?.cancel()
        if (current.value != SessionState.LoggedOut) forget()
        current.value = SessionState.LoggedOut
    }

    private fun forget() {
        MessageAlerts.stop(app)
        SearchHistory.clear(app)
    }
}
