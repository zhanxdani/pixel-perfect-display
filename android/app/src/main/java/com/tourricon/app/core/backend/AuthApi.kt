package com.tourricon.app.core.backend

import java.io.IOException
import java.util.Base64
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable
data class SessionUser(val id: String, val email: String? = null)

/** A session of Supabase Auth, as its token answer describes it. */
@Serializable
data class Session(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String,
    @SerialName("token_type") val tokenType: String = "bearer",
    /** Seconds since 1970; 0 when the server did not say. */
    @SerialName("expires_at") val expiresAt: Long = 0,
    val user: SessionUser,
) {
    /** Tokens stay out of logs. */
    override fun toString() = "Session(user=${user.id})"
}

/** Supabase Auth said no, in its own words. No answer at all is an [IOException]. */
class AuthRejected(val status: Int, val code: String?) : Exception("auth: $status $code")

/** The few calls of Supabase Auth the app makes. */
class AuthApi(private val http: OkHttpClient, private val url: String, private val key: String) {
    suspend fun signInWithPassword(email: String, password: String): Session =
        token("password") { put("email", email); put("password", password) }

    /** [nonce] is the one whose SHA-256 went to Google with the request. */
    suspend fun signInWithGoogle(idToken: String, nonce: String): Session =
        token("id_token") { put("provider", "google"); put("id_token", idToken); put("nonce", nonce) }

    suspend fun refresh(refreshToken: String): Session =
        token("refresh_token") { put("refresh_token", refreshToken) }

    /** Whose access token it is. */
    suspend fun user(accessToken: String): SessionUser {
        val request = request("/auth/v1/user").header("Authorization", "Bearer $accessToken").build()
        return decode(send(request))
    }

    /** Ends this one session on the server; the person's other devices stay signed in. */
    suspend fun signOut(accessToken: String) {
        val address = "$url/auth/v1/logout".toHttpUrl().newBuilder().addQueryParameter("scope", "local").build()
        send(request("/auth/v1/logout").url(address).header("Authorization", "Bearer $accessToken").post(EMPTY).build())
    }

    private suspend fun token(grant: String, body: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit): Session {
        val address = "$url/auth/v1/token".toHttpUrl().newBuilder().addQueryParameter("grant_type", grant).build()
        val json = buildJsonObject(body).toString().toRequestBody(JSON_TYPE)
        return decode(send(request("/auth/v1/token").url(address).post(json).build()))
    }

    private fun request(path: String) = Request.Builder().url(url + path).header("apikey", key)

    private suspend fun send(request: Request): String {
        val answer = http.send(request)
        if (answer.status in 200..299) return answer.body
        val error = runCatching { BackendJson.parseToJsonElement(answer.body).jsonObject }.getOrNull()
        val code = error?.text("error_code") ?: error?.text("error") ?: error?.text("code")
        // Only the server's own «no» is a refusal. A page of a hotel's Wi-Fi, a
        // limit or a failure of the server says nothing about the session.
        if (code == null || answer.status == 429 || answer.status >= 500) {
            throw IOException("auth: ${answer.status}")
        }
        throw AuthRejected(answer.status, code)
    }

    private inline fun <reified T> decode(text: String): T =
        try {
            BackendJson.decodeFromString<T>(text)
        } catch (e: IllegalArgumentException) {
            throw IOException("auth: not an answer", e)
        }

    private companion object {
        val EMPTY = ByteArray(0).toRequestBody()
    }
}

internal val JSON_TYPE = "application/json".toMediaType()
internal val JPEG_TYPE = "image/jpeg".toMediaType()

internal fun JsonObject.text(name: String): String? = (this[name] as? JsonPrimitive)?.contentOrNull

/** The few claims the app reads from an access token. They only tell two sessions apart: nothing is trusted on their word. */
object AccessToken {
    fun claims(token: String): JsonObject? = runCatching {
        val parts = token.split(".")
        require(parts.size == 3)
        BackendJson.parseToJsonElement(String(Base64.getUrlDecoder().decode(parts[1].trimEnd('=')))).jsonObject
    }.getOrNull()

    fun sessionId(token: String): String? = claims(token)?.text("session_id")

    fun expiresAt(token: String): Long? = claims(token)?.get("exp")?.jsonPrimitive?.contentOrNull?.toLongOrNull()
}
