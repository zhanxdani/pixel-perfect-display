package com.tourricon.app.features.chats

import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.DatabaseError
import java.time.Instant
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.put

/** What a send function answered. */
sealed interface SendAnswer {
    /** The message as the database keeps it; null when it has a shape this version does not know. */
    data class Stored(val message: ChatMessage?) : SendAnswer

    /**
     * The filter's refusal: the category, or "mass" (docs/chat-safety.md, шаг 3).
     * It is an answer and not an error, so that the attempt is counted.
     */
    data class Blocked(val reason: String) : SendAnswer

    companion object {
        fun of(answer: JsonElement): SendAnswer = answer.at("blocked").text?.let(::Blocked)
            ?: Stored(runCatching { BackendJson.decodeFromJsonElement<ChatMessage>(answer) }.getOrNull())
    }
}

/** The database's side of «Чаты». */
class ChatsApi(private val backend: Backend) {
    // The conversations

    suspend fun thread(key: ChatKey): ChatThread = when (key.kind) {
        ChatKey.Kind.BOOKING -> ChatThread.of(backend.rpc<BookingChat>("booking_chat") { put("p_booking", key.ref) })
        ChatKey.Kind.FRIEND -> ChatThread.of(backend.rpc<FriendChat>("friend_chat") { put("p_username", key.ref) })
        ChatKey.Kind.TEAM -> ChatThread.of(backend.rpc<TeamChat>("my_team_chat"))
    }

    suspend fun markRead(key: ChatKey) = when (key.kind) {
        ChatKey.Kind.BOOKING -> backend.rpc<Unit>("booking_chat_read") { put("p_booking", key.ref) }
        ChatKey.Kind.FRIEND -> backend.rpc<Unit>("friend_chat_read") { put("p_username", key.ref) }
        ChatKey.Kind.TEAM -> backend.rpc<Unit>("team_chat_read")
    }

    /**
     * Sends a message once: a repeat with the same [id] after a lost answer
     * does not make a second one. A database without these functions yet takes
     * the site's plain ones.
     */
    suspend fun send(key: ChatKey, body: String, id: String): SendAnswer {
        val name = when (key.kind) {
            ChatKey.Kind.BOOKING -> "send_booking_message"
            ChatKey.Kind.FRIEND -> "send_friend_message"
            ChatKey.Kind.TEAM -> "send_team_message"
        }
        suspend fun ask(function: String, once: String?) = SendAnswer.of(
            backend.rpc(function) {
                when (key.kind) {
                    ChatKey.Kind.BOOKING -> put("p_booking", key.ref)
                    ChatKey.Kind.FRIEND -> put("p_username", key.ref)
                    ChatKey.Kind.TEAM -> Unit
                }
                put("p_body", body)
                if (once != null) put("p_client_id", once)
            },
        )
        return try {
            ask("${name}_once", id)
        } catch (e: DatabaseError) {
            if (!e.isMissingFunction) throw e
            ask(name, null)
        }
    }

    suspend fun bookingChats(language: String): List<BookingChatItem> =
        backend.rpc<List<BookingChatItem>?>("my_booking_chats") { put("p_lang", language) }.orEmpty()

    suspend fun friendChats(): List<FriendChatItem> = backend.rpc<List<FriendChatItem>?>("my_friend_chats").orEmpty()

    suspend fun team(): TeamUnread = backend.rpc<TeamUnread?>("my_team_unread") ?: TeamUnread()

    // The unread

    suspend fun bookingUnread(): Int =
        (backend.rpc<BookingUnread?>("my_chat_unread") ?: BookingUnread()).let { maxOf(0, it.tourist) + maxOf(0, it.organizer) }

    suspend fun friendUnread(): Int = maxOf(0, backend.rpc<FriendUnread?>("my_friend_unread")?.total ?: 0)

    suspend fun bellUnread(): Int = maxOf(0, backend.rpc<SocialCounts?>("social_badge_counts")?.unread ?: 0)

    // Safety

    suspend fun safety(): SafetyState? = backend.rpc("my_chat_safety")

    suspend fun report(key: ChatKey, reason: String, comment: String?) = backend.rpc<Unit>("report_chat") {
        put("p_kind", key.kind.name.lowercase())
        put("p_ref", key.ref)
        put("p_reason", reason)
        put("p_comment", comment)
    }

    suspend fun block(userId: String) = backend.rpc<Unit>("block_user") { put("other", userId) }

    // The bell

    suspend fun feed(before: String?, language: String): FeedPage = backend.rpc<FeedPage?>("my_notifications") {
        put("p_before", before)
        put("p_lang", language)
    } ?: FeedPage()

    /** Null: all of them. */
    suspend fun markFeedRead(ids: List<String>?) = backend.rpc<Unit>("mark_notifications_read") {
        put("p_ids", ids?.let { buildJsonArray { it.forEach { id -> add(JsonPrimitive(id)) } } } ?: JsonPrimitive(null as String?))
    }

    // The notifications

    /** [id]: this installation at Firebase (docs/push.md, «Приложение Android»). */
    suspend fun registerPhone(id: String, version: String, language: String) = backend.rpc<Unit>("register_push_device") {
        put("p_token", id)
        put("p_platform", "android")
        put("p_app_version", version)
        put("p_lang", language)
    }

    suspend fun forgetPhone(id: String) = backend.rpc<Unit>("unregister_push_device") { put("p_token", id) }

    suspend fun pushStatus(id: String?): PushStatus? = backend.rpc("my_app_push_status") { put("p_token", id) }

    suspend fun switchPush(kind: String, on: Boolean): PushStatus? = backend.rpc("set_app_push_prefs") { put("p_$kind", on) }

    /**
     * What happened to the person's own bookings after a moment, newest first:
     * the same events the server sends to phones (_bookings_push), without a
     * cancellation by the person's own hand.
     */
    suspend fun bookingNews(userId: String, after: Instant?): List<BookingNews> = backend.select(
        "booking_status_history",
        "select" to "to_status,created_at,bookings!inner(id,desired_date,tours(title,slug))",
        "bookings.tourist_id" to "eq.$userId",
        "to_status" to "in.(accepted,rejected,cancelled)",
        "or" to "(to_status.neq.cancelled,changed_by.neq.$userId)",
        "created_at" to "gt.${after ?: Instant.EPOCH}",
        "order" to "created_at.desc",
        "limit" to "20",
    )

    /** The person's requests for a stay; the names of the places in the app's language. */
    suspend fun stayNews(language: String): List<StayNews> =
        backend.rpc<List<StayNews>?>("my_hotel_requests") { put("p_lang", language) }.orEmpty()

    suspend fun testPush(): PushStatus? = backend.rpc("send_test_push")

    /** Starts one of the site's senders after an action that causes a notification (kickChatNotifications, kickPushNotifications). */
    suspend fun startSender(name: String) = backend.start(name)
}
