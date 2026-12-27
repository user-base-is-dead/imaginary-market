package com.imaginarymarket.app.ui.main

import android.net.ConnectivityManager
import android.net.Network
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val AGAIN_AFTER = 8_000L

/** While something could not be reached: asks again by itself, every few seconds and as soon as the phone is online again. */
@Composable
fun Reconnect(needed: Boolean, again: () -> Unit) {
    if (!needed) return
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val scope = rememberCoroutineScope()
    val now by rememberUpdatedState(again)
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(AGAIN_AFTER)
                now()
            }
        }
    }
    DisposableEffect(context) {
        val networks = context.getSystemService(ConnectivityManager::class.java)
        // A network that is there from the start is told at once, and has just been tried.
        val before = networks.activeNetwork
        val heard = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (network != before) scope.launch { now() }
            }
        }
        networks.registerDefaultNetworkCallback(heard)
        onDispose { networks.unregisterNetworkCallback(heard) }
    }
}
