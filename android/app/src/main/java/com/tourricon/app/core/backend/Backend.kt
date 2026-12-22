package com.tourricon.app.core.backend

import java.io.IOException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.serializer
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** The database said no: its code, words and hint, like the site's `rpc` gives them (src/lib/rpc.ts). */
class DatabaseError(
    val status: Int,
    val code: String?,
    message: String,
    val details: String? = null,
    val hint: String? = null,
) : Exception(message) {
    /** The function is missing: its migration is not applied yet (isMissingFunction in src/lib/rpc.ts). */
    val isMissingFunction get() = code == "PGRST202" || code == "42883"

    /** The word before the colon: «departure_full: На этот выезд мест больше нет» (docs/i18n.md, «Коды ошибок»). */
    val word: String? = CODE.find(message)?.groupValues?.get(1)

    /** What tells one refusal from another: the word and the hint. */
    val codes: List<String> get() = listOfNotNull(word, hint?.takeIf { it.isNotEmpty() })

    private companion object {
        val CODE = Regex("^([a-z0-9_]+):")
    }
}

/** The server answered, but not with an answer: it is not the phone's connection. */
class ServerDown(message: String, cause: Throwable? = null) : IOException(message, cause)

/** The request got no answer because the phone has no way to the server. */
val Throwable.isOffline: Boolean get() = this is IOException && this !is ServerDown

/** A request whose failure is a value: the screen keeps what it showed. */
inline fun <T> quietly(ask: () -> T): Result<T> = try {
    Result.success(ask())
} catch (e: IOException) {
    Result.failure(e)
} catch (e: DatabaseError) {
    Result.failure(e)
}

/**
 * The app's one connection to the site's database. The rules live in the
 * database's functions, so sections call them and read what the person may
 * read:
 *
 *     val friends: List<Friend> = backend.rpc("my_friends") { put("p_q", query) }
 *
 * Without an answer it throws [IOException] ([ServerDown] when the server is
 * at fault); an answer that says no is a [DatabaseError].
 */
class Backend(
    private val http: OkHttpClient,
    private val url: String,
    private val key: String,
    private val sessions: SessionStore,
) {
    suspend inline fun <reified A> rpc(name: String, noinline args: JsonObjectBuilder.() -> Unit = {}): A {
        val answer = post("/rest/v1/rpc/$name", buildJsonObject(args))
        // For a function that answers nothing the app reads.
        return if (A::class == Unit::class) Unit as A else decode(answer)
    }

    /** Rows of a table the person may read: `select("profiles", "select" to "id,name", "id" to "eq.$id")`. */
    suspend inline fun <reified A> select(table: String, vararg query: Pair<String, String>): A =
        decode(get("/rest/v1/$table", query.toList()))

    /** Starts one of the site's functions (supabase/functions); what it answers is not read. */
    suspend fun start(function: String) {
        post("/functions/v1/$function", JsonObject(emptyMap()))
    }

    @PublishedApi
    internal suspend fun post(path: String, body: JsonObject): String =
        send(Request.Builder().url(url + path).post(body.toString().toRequestBody(JSON_TYPE)))

    @PublishedApi
    internal suspend fun get(path: String, query: List<Pair<String, String>>): String {
        val address = (url + path).toHttpUrl().newBuilder()
        for ((name, value) in query) address.addQueryParameter(name, value)
        return send(Request.Builder().url(address.build()))
    }

    @PublishedApi
    internal inline fun <reified A> decode(text: String): A =
        try {
            BackendJson.decodeFromString(serializer<A>(), text)
        } catch (e: IllegalArgumentException) {
            throw ServerDown("not an answer of the database", e)
        }

    private suspend fun send(request: Request.Builder): String {
        request.header("apikey", key)
        // A guest sends no token: the publishable key is not one.
        sessions.fresh()?.let { request.header("Authorization", "Bearer ${it.accessToken}") }
        val answer = http.send(request.build())
        if (answer.status in 200..299) return answer.body
        val problem = runCatching { BackendJson.decodeFromString<Problem>(answer.body) }.getOrNull()
        if (problem?.message == null || answer.status >= 500) throw ServerDown("database: ${answer.status}")
        throw DatabaseError(answer.status, problem.code, problem.message, problem.details, problem.hint)
    }

    @Serializable
    private data class Problem(
        val code: String? = null,
        val message: String? = null,
        val details: String? = null,
        val hint: String? = null,
    )
}
