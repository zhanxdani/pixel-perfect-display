package com.tourricon.app.core.backend

import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Who is signed in. The app keeps the one session and is the only one to renew
 * it; the site's pages inside the app get it from here (docs/ios-app.md, «Одна
 * сессия»; the twin of ios/Tourricon/Core/Backend/SessionStore.swift).
 *
 * It is written by hand rather than taken from a library because of the
 * mountains: a person whose access token ran out without a network stays
 * signed in, and only the server's own «no» ends the session.
 */
class SessionStore(
    private val api: AuthApi,
    private val vault: SessionVault,
    private val scope: CoroutineScope,
    private val now: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    private val current = MutableStateFlow(vault.read())

    /** The session, or null for a guest. */
    val session: StateFlow<Session?> = current.asStateFlow()
    val isSignedIn: Boolean get() = current.value != null

    /** One change of the session at a time: a refresh token works once. */
    private val lock = Mutex()

    private val beforeSignOut = mutableListOf<suspend () -> Unit>()

    /**
     * Work to finish while the session still answers, before this phone
     * forgets it: a section's goodbye to the server (the push address of the
     * phone). Together it gets a moment, not more.
     */
    fun onSignOut(work: suspend () -> Unit) {
        beforeSignOut += work
    }

    suspend fun signIn(email: String, password: String) = lock.withLock {
        keep(api.signInWithPassword(email.trim(), password))
    }

    suspend fun signInWithGoogle(idToken: String, nonce: String) = lock.withLock {
        keep(api.signInWithGoogle(idToken, nonce))
    }

    /**
     * The session with an access token that still works. Null: nobody is signed
     * in. [IOException]: it has to be renewed and there is no network.
     */
    suspend fun fresh(): Session? {
        current.value.let { if (it == null || !it.isStale()) return it }
        return lock.withLock {
            val own = current.value
            // Renewed or signed out while this call waited.
            if (own == null || !own.isStale()) return@withLock own
            try {
                keep(api.refresh(own.refreshToken))
            } catch (_: AuthRejected) {
                forget()
                null
            }
        }
    }

    /** Signs this phone out; the person's other devices stay signed in. */
    suspend fun signOut() {
        if (current.value == null) return
        withTimeoutOrNull(1500) { for (work in beforeSignOut) quietly(work) }
        val ended = lock.withLock { current.value.also { forget() } } ?: return
        // Without a network the server is not told, but the phone has
        // forgotten the session all the same.
        scope.launch { quietly { api.signOut(ended.accessToken) } }
    }

    private suspend fun quietly(work: suspend () -> Unit) {
        try {
            work()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // The phone signs out whatever the server says.
        }
    }

    // The site's pages inside the app

    /** What the app answers a page of the site that asks «who is signed in?». */
    sealed interface WebAnswer {
        /** The page already has the app's session, or both have none. */
        data object Same : WebAnswer

        /** The page signed in (Telegram, WhatsApp, the site's form) and the app took its session. */
        data object Adopted : WebAnswer

        /** The page takes the app's session. */
        data class Use(val session: Session) : WebAnswer

        /** The page drops its session. */
        data object SignedOut : WebAnswer

        /** No network to decide: the page stays as it is and asks later. */
        data object Later : WebAnswer
    }

    /** A page of the site tells which session it holds, if any. */
    suspend fun sync(webAccessToken: String?, webRefreshToken: String?): WebAnswer {
        val webId = webAccessToken?.let(AccessToken::sessionId)
        val nobody = if (webAccessToken == null) WebAnswer.Same else WebAnswer.SignedOut
        current.value?.let { own ->
            if (webId != null && webId == AccessToken.sessionId(own.accessToken)) return WebAnswer.Same
            return try {
                fresh()?.let { WebAnswer.Use(it) } ?: nobody
            } catch (_: IOException) {
                WebAnswer.Later
            }
        }
        if (webAccessToken == null || webRefreshToken == null || webId == null) return nobody
        // A session this phone signed out of, or one the app used to hold (the
        // page has only the placeholder of its refresh token): it is over.
        if (webId in vault.ended() || webRefreshToken == REFRESH_PLACEHOLDER) return WebAnswer.SignedOut
        return try {
            lock.withLock { if (current.value == null) keep(adopt(webAccessToken, webRefreshToken)) }
            WebAnswer.Adopted
        } catch (_: AuthRejected) {
            WebAnswer.SignedOut
        } catch (_: IOException) {
            WebAnswer.Later
        }
    }

    private suspend fun adopt(accessToken: String, refreshToken: String): Session {
        val expiresAt = AccessToken.expiresAt(accessToken) ?: 0
        if (expiresAt <= now() + MARGIN) return api.refresh(refreshToken)
        return Session(accessToken, refreshToken, expiresAt = expiresAt, user = api.user(accessToken))
    }

    /**
     * The site's own «Выйти» was pressed on a page inside the app; the page has
     * told the server. Only the session the page had: a late message about an
     * old one must not end a sign-in made since.
     */
    suspend fun webSignedOut(sessionId: String?) {
        val own = current.value ?: return
        if (sessionId != null && AccessToken.sessionId(own.accessToken) == sessionId) signOut()
    }

    private fun Session.isStale() = expiresAt <= now() + MARGIN

    private fun keep(next: Session): Session {
        val expiresAt = next.expiresAt.takeIf { it > 0 } ?: AccessToken.expiresAt(next.accessToken) ?: 0
        val session = next.copy(expiresAt = expiresAt)
        vault.write(session)
        current.value = session
        return session
    }

    private fun forget() {
        current.value?.let { own -> AccessToken.sessionId(own.accessToken)?.let(vault::rememberEnded) }
        vault.write(null)
        current.value = null
    }

    companion object {
        /** What a page holds in place of the refresh token: it stays in the app. */
        const val REFRESH_PLACEHOLDER = "tourricon-app"

        /** An access token with less than a minute left is renewed first. */
        private const val MARGIN = 60
    }
}
