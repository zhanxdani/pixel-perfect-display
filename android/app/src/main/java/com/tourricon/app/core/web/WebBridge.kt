package com.tourricon.app.core.web

import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.text
import java.io.IOException
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/** What a screen with a page of the site does for the page. */
interface WebHost {
    /** The site's «Назад» with no page of its own to go back to. False: the screen is a tab's own and stays. */
    fun closeScreen(): Boolean

    /** The page asks for Google's sign-in at this address (iosAppGoogleSignIn in src/lib/iosApp.ts). */
    fun googleSignIn(url: String)

    /** The phone's «Поделиться»: a web view has none of its own. */
    fun share(title: String?, text: String?, url: String?)
}

/**
 * What the site's pages ask the app for. The questions are the ones the iPhone
 * app answers (src/lib/iosApp.ts, src/lib/iosAppSession.ts), so the site needs
 * no code of its own for Android: a script put into every page of the site
 * before its own ones gives it `window.webkit.messageHandlers.tourricon`, whose
 * `postMessage` returns a promise, as WebKit's does.
 */
class WebBridge(private val sessions: SessionStore, private val host: WebHost) {
    /** The reply to one message of the page: `{id, value}` or `{id, error}`. */
    suspend fun answer(message: String): String? {
        val body = runCatching { BackendJson.parseToJsonElement(message).jsonObject }.getOrNull() ?: return null
        val id = body["id"] as? JsonPrimitive ?: return null
        val question = body["body"] as? JsonObject
        return buildJsonObject {
            put("id", id)
            try {
                put("value", reply(question ?: JsonObject(emptyMap())))
            } catch (_: IOException) {
                put("error", "offline")
            } catch (_: UnknownQuestion) {
                put("error", "unknown")
            }
        }.toString()
    }

    private class UnknownQuestion : Exception()

    private suspend fun reply(body: JsonObject): JsonElement = when (body.text("type")) {
        "back" -> JsonPrimitive(host.closeScreen())
        "googleSignIn" -> {
            host.googleSignIn(body.text("url").orEmpty())
            JsonNull
        }
        "share" -> {
            host.share(body.text("title"), body.text("text"), body.text("url"))
            JsonNull
        }
        "sessionSync" -> when (val answer = sessions.sync(body.text("access_token"), body.text("refresh_token"))) {
            SessionStore.WebAnswer.Same -> status("same")
            SessionStore.WebAnswer.Adopted -> status("adopted")
            SessionStore.WebAnswer.SignedOut -> status("signedOut")
            SessionStore.WebAnswer.Later -> status("later")
            is SessionStore.WebAnswer.Use -> buildJsonObject {
                put("status", "use")
                put("session", payload(answer.session))
            }
        }
        "sessionRefresh" -> sessions.fresh()?.let(::payload) ?: JsonNull
        "signedOut" -> {
            sessions.webSignedOut(body.text("session_id"))
            JsonPrimitive(true)
        }
        else -> throw UnknownQuestion()
    }

    private fun status(value: String) = buildJsonObject { put("status", value) }

    /** The fields of Supabase Auth's token answer the page needs. The refresh token stays in the app. */
    private fun payload(session: Session) = buildJsonObject {
        put("access_token", session.accessToken)
        put("refresh_token", SessionStore.REFRESH_PLACEHOLDER)
        put("token_type", session.tokenType)
        put("expires_at", session.expiresAt)
        put("expires_in", maxOf(0, session.expiresAt - System.currentTimeMillis() / 1000))
    }

    companion object {
        /** The object the web view gives the page; the page's own code never calls it. */
        const val PORT = "tourriconAndroid"

        /** The app signed in or out: every open page asks again who is signed in. */
        const val SESSION_CHANGED = "window.dispatchEvent(new CustomEvent('tourricon:session'))"

        /** The page waits for this when Google's window closed without a sign-in. */
        fun googleAnswer(status: String) =
            "window.dispatchEvent(new CustomEvent('tourricon:google-sign-in',{detail:'$status'}))"

        /** Runs in every page of the site before its own scripts. */
        val SCRIPT = """
            (() => {
              const port = window.$PORT;
              if (!port || window.top !== window || window.webkit?.messageHandlers?.tourricon) return;
              const waiting = new Map();
              let last = 0;
              port.onmessage = (event) => {
                const answer = JSON.parse(event.data);
                const promise = waiting.get(answer.id);
                if (!promise) return;
                waiting.delete(answer.id);
                if ("error" in answer) promise.reject(new Error(answer.error));
                else promise.resolve(answer.value);
              };
              const postMessage = (body) =>
                new Promise((resolve, reject) => {
                  const id = ++last;
                  waiting.set(id, { resolve, reject });
                  port.postMessage(JSON.stringify({ id, body }));
                });
              window.webkit = { messageHandlers: { tourricon: { postMessage } } };
              if (!navigator.share) {
                navigator.share = (data) =>
                  postMessage({ type: "share", title: data?.title, text: data?.text, url: data?.url && new URL(data.url, location.href).href });
              }
            })();
        """.trimIndent()
    }
}
