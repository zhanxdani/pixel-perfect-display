package com.tourricon.app.features.chats

import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.offline.Outbox
import com.tourricon.app.core.offline.OutboxItem
import com.tourricon.app.core.offline.OutboxRejected
import java.io.IOException
import java.time.Instant
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.serialization.Serializable

/** A message as it waits in the app's queue. */
@Serializable
data class ChatDraft(
    val chat: ChatKey,
    val body: String,
    /** The account that wrote it: it is never sent from another one. */
    val author: String,
)

/** A message that waits to be sent, or was refused. */
data class PendingMessage(
    /** Its place in the queue, and what the database tells a repeat by. */
    val id: String,
    val draft: ChatDraft,
    val at: Instant,
    /** The server refused it for good: the word of the refusal. */
    val refusal: String?,
) {
    companion object {
        fun of(item: OutboxItem): PendingMessage? = runCatching { BackendJson.decodeFromString<ChatDraft>(item.payload) }.getOrNull()
            ?.let { PendingMessage(item.id, it, Instant.ofEpochMilli(item.createdAt), item.lastError.takeIf { item.failedAt != null }) }
    }
}

/** A message the server took: the conversation shows it before it asks again. */
class SentMessage(val chat: ChatKey, val pendingId: String, val message: ChatMessage?)

/**
 * Sending messages through the app's queue: with a network or without one, a
 * message is kept on the phone first, and leaves once, in the order it was
 * written.
 */
class ChatOutbox(private val outbox: Outbox, private val api: ChatsApi, private val sessions: SessionStore, scope: CoroutineScope) {
    private val user get() = sessions.session.value?.user?.id

    /** What waits or was refused of the person signed in, oldest first. */
    val pending: StateFlow<List<PendingMessage>> = combine(outbox.watch(KIND), sessions.session) { items, session ->
        items.mapNotNull(PendingMessage::of).filter { it.draft.author == session?.user?.id }
    }.stateIn(scope, SharingStarted.Eagerly, emptyList())

    /** Called once, when the app starts; [onSent] comes before the message leaves [pending]. */
    fun register(onSent: suspend (SentMessage) -> Unit) = outbox.register(KIND) { operation ->
        val draft = operation.decode<ChatDraft>()
        // The queue is cleared when the person signs out; until then it waits.
        val user = user ?: throw IOException("nobody is signed in")
        if (user != draft.author) throw OutboxRejected(ChatRules.OTHER_ACCOUNT)
        val answer = try {
            api.send(draft.chat, draft.body, operation.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw ChatRules.refusal(e, operation.attempt)?.let(::OutboxRejected) ?: e
        }
        when (answer) {
            is SendAnswer.Blocked -> throw OutboxRejected(ChatRules.BLOCKED + answer.reason)
            is SendAnswer.Stored -> onSent(SentMessage(draft.chat, operation.id, answer.message))
        }
    }

    suspend fun send(body: String, chat: ChatKey) {
        outbox.enqueue(KIND, ChatDraft(chat, body, user ?: return))
    }

    /** «Повторить»: a refused message goes to the end of the queue as a new one. */
    suspend fun retry(message: PendingMessage) {
        outbox.remove(message.id)
        send(message.draft.body, message.draft.chat)
    }

    suspend fun remove(message: PendingMessage) = outbox.remove(message.id)

    /** Nothing another account wrote on this phone is kept. */
    suspend fun forgetOthers(user: String?) {
        for (item in outbox.operations(KIND)) {
            if (PendingMessage.of(item)?.draft?.author != user) outbox.remove(item.id)
        }
    }

    private companion object {
        /** One kind for all conversations: the queue keeps the order of a kind. */
        const val KIND = "chat.message"
    }
}
