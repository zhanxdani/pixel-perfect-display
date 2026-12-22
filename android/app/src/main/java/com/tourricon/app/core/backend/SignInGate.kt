package com.tourricon.app.core.backend

import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * «Sign in when an action needs it»: a guest looks at everything, and is asked
 * to sign in at the moment they book, write, vote or mark a hike.
 *
 *     gate.require(R.string.auth_reason_booking) { submitBooking() }
 *
 * Signed in: the action runs at once. A guest: the sign-in screen opens, and
 * the action runs after a sign-in; closing the screen drops it.
 */
class SignInGate(private val sessions: SessionStore) {
    class Request(@param:StringRes val reason: Int?, val action: (() -> Unit)?)

    /** The sign-in screen is open while this is set (RootView). */
    var request by mutableStateOf<Request?>(null)
        private set

    fun require(@StringRes reason: Int? = null, action: () -> Unit) {
        if (sessions.isSignedIn) action() else request = Request(reason, action)
    }

    /** Opens the screen with nothing to do after it («Войти» in the profile). */
    fun signIn(@StringRes reason: Int? = null) {
        if (!sessions.isSignedIn) request = Request(reason, null)
    }

    fun dismiss() {
        request = null
    }

    /** Signed in, here or on a page of the site: what the person came for goes on. */
    fun signedIn() {
        val action = request?.action
        request = null
        action?.invoke()
    }
}
