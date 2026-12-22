package com.tourricon.app.core.backend

import android.app.Activity
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.browser.auth.AuthTabIntent
import androidx.core.net.toUri
import com.tourricon.app.core.AppConfig
import java.security.MessageDigest
import java.security.SecureRandom
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Sign-in with Google. Google refuses to sign people in inside an app's web
 * view, so its page opens in the browser's sign-in tab (Auth Tab).
 *
 * Google answers to the site's own address, https://tourricon.com/auth/google
 * (the one registered in Google Cloud, src/lib/oauth.ts), and the tab hands
 * that address to the app. It is an https address of the app's own domain,
 * named in public/.well-known/assetlinks.json, not a custom scheme: another
 * app cannot claim it and take the answer. A build whose key is not in that
 * file gets [Outcome.Failed].
 */
class GoogleSignIn {
    sealed interface Outcome {
        data class Returned(val address: Uri) : Outcome
        data object Cancelled : Outcome
        data object Failed : Outcome
    }

    private var launcher: ActivityResultLauncher<android.content.Intent>? = null
    private var waiting: CompletableDeferred<Outcome>? = null
    private var linked: CompletableDeferred<Uri>? = null

    /** Called by the activity when it is created. */
    fun attach(activity: ComponentActivity) {
        launcher = AuthTabIntent.registerActivityResultLauncher(activity) { result ->
            val address = result.resultUri
            waiting?.complete(
                when {
                    result.resultCode == AuthTabIntent.RESULT_OK && address != null -> Outcome.Returned(address)
                    result.resultCode == Activity.RESULT_CANCELED -> Outcome.Cancelled
                    else -> Outcome.Failed
                },
            )
        }
    }

    /** Opens Google's page and waits for its answer. */
    suspend fun start(url: Uri): Outcome {
        waiting?.complete(Outcome.Cancelled)
        val launcher = launcher ?: return Outcome.Failed
        val answer = CompletableDeferred<Outcome>().also { waiting = it }
        val link = CompletableDeferred<Uri>().also { linked = it }
        try {
            AuthTabIntent.Builder().build()
                .launch(launcher, url, AppConfig.GOOGLE_RETURN_HOST, AppConfig.GOOGLE_RETURN_PATH)
        } catch (_: android.content.ActivityNotFoundException) {
            return Outcome.Failed
        }
        val outcome = answer.await()
        if (outcome != Outcome.Cancelled) return outcome
        // A browser without Auth Tab opens an ordinary tab: it closes as if the
        // person did it, and the answer comes as a link of the site.
        return withTimeoutOrNull(700) { link.await() }?.let { Outcome.Returned(it) } ?: Outcome.Cancelled
    }

    /** A link the system handed to the app. True: it was Google's answer the app waits for. */
    fun takes(uri: Uri): Boolean {
        val link = linked
        if (link == null || link.isCompleted || !AppConfig.isSite(uri) || uri.path != AppConfig.GOOGLE_RETURN_PATH) {
            return false
        }
        link.complete(uri)
        return true
    }

    /**
     * One request to Google, as the site builds it (signInWithGoogle in
     * src/lib/oauth.ts): the ID token comes back in the fragment of the site's
     * /auth/google. Google is given the SHA-256 of the nonce, Supabase Auth the
     * nonce itself.
     */
    class Request(random: SecureRandom = SecureRandom()) {
        val nonce = random.token()
        private val state = random.token()

        val url: Uri = AppConfig.GOOGLE_ADDRESS.toUri().buildUpon()
            .appendQueryParameter("client_id", AppConfig.GOOGLE_CLIENT_ID)
            .appendQueryParameter("redirect_uri", AppConfig.GOOGLE_RETURN)
            .appendQueryParameter("response_type", "id_token")
            .appendQueryParameter("scope", "openid email profile")
            .appendQueryParameter("nonce", hex(MessageDigest.getInstance("SHA-256").digest(nonce.toByteArray())))
            .appendQueryParameter("state", state)
            .build()

        /** Google's ID token from the address it answered to; null when the answer is not for this request. */
        fun idToken(address: Uri): String? {
            val answer = "https://answer/?${address.encodedFragment.orEmpty()}".toUri()
            if (answer.getQueryParameter("state") != state) return null
            return answer.getQueryParameter("id_token")?.takeIf { it.isNotEmpty() }
        }

        private fun SecureRandom.token() = hex(ByteArray(24).also(::nextBytes))

        private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
    }

    companion object {
        /** Only Google's sign-in address that answers to the site's return page. */
        fun accepts(url: Uri): Boolean =
            url.scheme == "https" && url.host == AppConfig.GOOGLE_HOST && url.port == -1 && url.userInfo == null &&
                url.getQueryParameters("redirect_uri") == listOf(AppConfig.GOOGLE_RETURN)
    }
}
