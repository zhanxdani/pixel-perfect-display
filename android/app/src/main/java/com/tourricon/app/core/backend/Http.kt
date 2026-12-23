package com.tourricon.app.core.backend

import com.tourricon.app.BuildConfig
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/** New fields of the server never break an installed app; a null where a value was expected is its default. */
val BackendJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
}

class HttpAnswer(val status: Int, val body: String)

fun backendHttp(): OkHttpClient = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(30, TimeUnit.SECONDS)
    .addInterceptor { chain ->
        chain.proceed(
            chain.request().newBuilder().header("User-Agent", "TourriconAndroid/${BuildConfig.VERSION_NAME}").build(),
        )
    }
    .build()

/** Sends a request without holding a thread; cancelling the coroutine cancels the call. */
suspend fun OkHttpClient.send(request: Request): HttpAnswer = suspendCancellableCoroutine { done ->
    val call = newCall(request)
    done.invokeOnCancellation { call.cancel() }
    call.enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) = done.resumeWithException(e)

        override fun onResponse(call: Call, response: Response) {
            val answer = runCatching { response.use { HttpAnswer(it.code, it.body.string()) } }
            answer.fold({ done.resume(it) }, { done.resumeWithException(it) })
        }
    })
}
