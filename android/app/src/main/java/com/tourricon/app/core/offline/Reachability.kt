package com.tourricon.app.core.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Whether the phone has a network right now. «Online» means there is a way
 * out, not that the site answers: a request can still fail, and the outbox
 * retries it.
 */
class Reachability(context: Context) {
    private val manager = context.getSystemService(ConnectivityManager::class.java)
    private val online = MutableStateFlow(current()?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true)

    val isOnline: StateFlow<Boolean> = online.asStateFlow()

    /** Mobile data or a hotspot: a section may put off a large upload. */
    val isExpensive: Boolean
        get() = current()?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) != true

    init {
        manager.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                online.value = true
            }

            override fun onLost(network: Network) {
                online.value = false
            }
        })
    }

    private fun current(): NetworkCapabilities? = manager.getNetworkCapabilities(manager.activeNetwork)
}
