package com.tourricon.app.core

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/**
 * When a screen asks the server again. The site's chats ask, they do not
 * listen (docs/booking-chat.md, docs/friend-chat.md), and so does the app,
 * with the site's pauses.
 */
enum class PollPlan(private val every: Duration) {
    CONVERSATION(5.seconds),

    /** The list of conversations and the bell. */
    LIST(15.seconds),

    /** The live feed of the battle (BATTLE_FEED_INTERVAL_MS in src/lib/battleFeed.ts). */
    FEED(45.seconds),

    /** The unread, whatever screen is open. */
    COUNTERS(60.seconds);

    /** After questions without an answer the pause doubles, up to a minute: a phone without a network does not knock every 5 seconds. */
    fun pause(failures: Int): Duration = minOf(60.seconds, every * (1 shl failures.coerceIn(0, 6)))
}

/**
 * Asks at once, and again after every pause, while the screen is seen; in the
 * background nothing is asked. [changes] cuts a pause short, and other [keys]
 * begin anew. [ask] says whether the server answered.
 */
@Composable
fun Polling(plan: PollPlan, changes: Flow<*>, vararg keys: Any?, ask: suspend () -> Boolean) {
    val question by rememberUpdatedState(ask)
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle, *keys) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            var failures = 0
            while (true) {
                failures = if (question()) 0 else failures + 1
                withTimeoutOrNull(plan.pause(failures)) { changes.first() }
            }
        }
    }
}
