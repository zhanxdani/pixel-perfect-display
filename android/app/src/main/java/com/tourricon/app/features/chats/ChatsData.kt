package com.tourricon.app.features.chats

import com.tourricon.app.core.Moment
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

// The conversations, the bell and the notifications as the database gives
// them: the functions the site calls (src/lib/bookingChat.ts, friendChat.ts,
// teamChat.ts, chatReports.ts, social.ts) and the app's own (docs/booking-chat.md,
// «Приложение iOS»; docs/push.md).

/** Which conversation: the chat of a booking, the messages with a friend, or the chat with the Tourricon team. */
@Serializable
data class ChatKey(
    val kind: Kind,
    /** The booking's id, the friend's nickname, or "team". */
    val ref: String,
) {
    @Serializable
    enum class Kind {
        @SerialName("booking") BOOKING,
        @SerialName("friend") FRIEND,
        @SerialName("team") TEAM,
    }

    /** One name for everything kept or shown about it. */
    val id get() = "${kind.name.lowercase()}:$ref"

    companion object {
        /** `?with=team` on the site: nicknames are 5 characters or more. */
        private const val TEAM_REF = "team"
        val TEAM = ChatKey(Kind.TEAM, TEAM_REF)

        fun booking(id: String) = ChatKey(Kind.BOOKING, id.lowercase())

        /** Route.Chat: a nickname, or the team. */
        fun with(id: String) = if (id == TEAM_REF) TEAM else ChatKey(Kind.FRIEND, id)
    }
}

/** One message of any chat (ThreadMessage on the site). */
@Serializable
data class ChatMessage(
    val id: String,
    val mine: Boolean,
    val body: String,
    @SerialName("created_at") val at: Moment,
    /** What the database found risky in the other side's message (docs/chat-safety.md). */
    val flags: List<String> = emptyList(),
)

/** A person as the social functions give them (Person in src/lib/social.ts). */
@Serializable
data class ChatPerson(
    val id: String? = null,
    val username: String? = null,
    val name: String? = null,
    @SerialName("first_name") val firstName: String? = null,
    @SerialName("avatar_url") val avatar: String? = null,
) {
    private val nickname get() = username?.ifEmpty { null }?.let { "@$it" }

    /** nameOf() on the site. */
    val displayName get() = name?.ifBlank { null } ?: firstName?.ifBlank { null } ?: nickname

    /** firstName() on the site. */
    val shortName get() = firstName?.ifBlank { null } ?: name?.trim()?.substringBefore(' ')?.ifEmpty { null } ?: nickname
}

@Serializable
data class BookingChat(
    /** "tourist" or "organizer": the side of the person who asks. */
    val role: String,
    val open: Boolean,
    val blocked: Boolean = false,
    val other: Other = Other(),
    @SerialName("other_read_at") val otherReadAt: Moment? = null,
    val messages: List<ChatMessage> = emptyList(),
) {
    @Serializable
    data class Other(val name: String? = null, val avatar: String? = null)
}

@Serializable
data class LastMessage(val body: String = "", val mine: Boolean = false)

/** A row of my_booking_chats. */
@Serializable
data class BookingChatItem(
    @SerialName("booking_id") val bookingId: String,
    val role: String,
    val tour: Tour? = null,
    val other: BookingChat.Other? = null,
    val last: LastMessage? = null,
    @SerialName("last_at") val lastAt: Moment? = null,
    val unread: Int = 0,
) {
    @Serializable
    data class Tour(val slug: String? = null, val title: String? = null)
}

@Serializable
data class FriendChat(
    val other: ChatPerson = ChatPerson(),
    @SerialName("can_write") val canWrite: Boolean,
    @SerialName("other_read_at") val otherReadAt: Moment? = null,
    val messages: List<ChatMessage> = emptyList(),
)

@Serializable
data class FriendChatItem(
    val other: ChatPerson = ChatPerson(),
    val last: LastMessage? = null,
    @SerialName("last_at") val lastAt: Moment? = null,
    val unread: Int = 0,
)

@Serializable
data class TeamChat(
    @SerialName("team_read_at") val teamReadAt: Moment? = null,
    val messages: List<ChatMessage> = emptyList(),
)

@Serializable
data class TeamUnread(
    val unread: Int = 0,
    @SerialName("last_at") val lastAt: Moment? = null,
    val last: LastMessage? = null,
)

/** my_chat_safety(): whether reporting is open yet, and whether I may write. */
@Serializable
data class SafetyState(
    @SerialName("reports_from") val reportsFrom: Moment? = null,
    @SerialName("muted_until") val mutedUntil: Moment? = null,
    @SerialName("muted_auto") val mutedAuto: Boolean = false,
    @SerialName("warned_at") val warnedAt: Moment? = null,
)

/** Why a conversation can only be read. */
@Serializable
enum class ChatClosed {
    /** The booking is closed. */
    BOOKING,

    /** One of the two blocked the other. */
    BLOCKED,

    NOT_FRIENDS,
}

/** A conversation as the screen shows it, whatever its kind; also what is kept on the phone to read without a network. */
@Serializable
data class ChatThread(
    /** The other side's name; null for the team: the screen has its own words. */
    val title: String? = null,
    val avatar: String? = null,
    /** The friend's account, to block them after a report. */
    val otherId: String? = null,
    /** The booking's chat is read by the tour's organizer. */
    val organizerSide: Boolean = false,
    val closed: ChatClosed? = null,
    val otherReadAt: Moment? = null,
    val messages: List<ChatMessage> = emptyList(),
) {
    /** «Прочитано» under my last message: the other side read at or after it. */
    val isLastMineRead: Boolean
        get() {
            val mine = messages.lastOrNull { it.mine } ?: return false
            return otherReadAt != null && otherReadAt >= mine.at
        }

    /** The newest message of the other side: the read mark is sent again when it changes, as on the site. */
    val lastIncoming: String? get() = messages.lastOrNull { !it.mine }?.id

    companion object {
        fun of(chat: BookingChat) = ChatThread(
            title = chat.other.name,
            avatar = chat.other.avatar,
            organizerSide = chat.role == ORGANIZER,
            closed = if (chat.blocked) ChatClosed.BLOCKED else ChatClosed.BOOKING.takeIf { !chat.open },
            otherReadAt = chat.otherReadAt,
            messages = chat.messages,
        )

        fun of(chat: FriendChat) = ChatThread(
            title = chat.other.displayName,
            avatar = chat.other.avatar,
            otherId = chat.other.id,
            closed = ChatClosed.NOT_FRIENDS.takeIf { !chat.canWrite },
            otherReadAt = chat.otherReadAt,
            messages = chat.messages,
        )

        fun of(chat: TeamChat) = ChatThread(otherReadAt = chat.teamReadAt, messages = chat.messages)
    }
}

/** A row of the list of conversations. */
@Serializable
data class ChatRow(
    val key: ChatKey,
    val title: String? = null,
    /** The booking's chat: the tour. */
    val subtitle: String? = null,
    val avatar: String? = null,
    val last: LastMessage? = null,
    val lastAt: Moment? = null,
    val unread: Int = 0,
    /** The booking's chat seen by the tour's organizer. */
    val organizerSide: Boolean = false,
) {
    companion object {
        fun of(team: TeamUnread) = ChatRow(ChatKey.TEAM, last = team.last, lastAt = team.lastAt, unread = team.unread)

        /** Null: a conversation opens by nickname, as on the site, and this person has none. */
        fun of(item: FriendChatItem): ChatRow? {
            val username = item.other.username?.ifEmpty { null } ?: return null
            return ChatRow(
                ChatKey.with(username), item.other.displayName, null, item.other.avatar, item.last, item.lastAt, item.unread,
            )
        }

        fun of(item: BookingChatItem) = ChatRow(
            ChatKey.booking(item.bookingId), item.other?.name, item.tour?.title, item.other?.avatar, item.last, item.lastAt,
            item.unread, item.role == ORGANIZER,
        )
    }
}

const val ORGANIZER = "organizer"

// The bell

@Serializable
data class FeedItem(
    val id: String,
    val kind: String,
    @SerialName("created_at") val at: Moment,
    @SerialName("read_at") val readAt: Moment? = null,
    val actor: ChatPerson? = null,
    val tour: BookingChatItem.Tour? = null,
    val trip: Trip? = null,
    /** It differs by kind: read with [at], [text] and [number]. */
    val data: JsonElement? = null,
) {
    @Serializable
    data class Trip(val code: String? = null)
}

@Serializable
data class FeedPage(
    val items: List<FeedItem> = emptyList(),
    /** `p_before` of the next page. */
    val next: String? = null,
)

/** A field of loose JSON: one that is missing, or not where it was expected, is null and breaks nothing. */
fun JsonElement?.at(key: String): JsonElement? = (this as? JsonObject)?.get(key)

/** Never an empty one. */
val JsonElement?.text: String?
    get() = (this as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.ifEmpty { null }

val JsonElement?.number: Int? get() = (this as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull()?.toInt()

val JsonElement?.isTrue: Boolean get() = (this as? JsonPrimitive)?.booleanOrNull == true

// The unread

@Serializable
data class BookingUnread(val tourist: Int = 0, val organizer: Int = 0)

@Serializable
data class FriendUnread(val total: Int = 0)

@Serializable
data class SocialCounts(val unread: Int = 0)

/** What waits to be read: in the conversations, and in the bell. */
data class Unread(val messages: Int = 0, val bell: Int = 0) {
    val total get() = messages + bell
}

// The notifications (docs/push.md, «Договор с приложением»)

@Serializable
data class PushStatus(
    /** The account's switches by kind; a kind the person never touched may be missing. */
    val prefs: Map<String, Boolean?> = emptyMap(),
    @SerialName("xp_master") val xpMaster: Boolean = true,
    /** The kinds the server sends today; null on a database that does not say. */
    val sending: List<String>? = null,
    val devices: Int = 0,
    /** The server knows this phone under this account. */
    @SerialName("this_device") val thisDevice: Boolean = false,
    /** The server's own way to phones with Google's services works: the owner's key is there and was last taken. */
    @SerialName("android_ready") val androidReady: Boolean = false,
)

/** A request for a stay (my_hotel_requests), only what a notice needs. */
@Serializable
data class StayNews(
    val id: String,
    val status: String,
    /** yyyy-MM-dd */
    @SerialName("check_in") val checkIn: String = "",
    /** host or guest. */
    @SerialName("cancelled_by") val cancelledBy: String? = null,
    /** When it became what it is. */
    @SerialName("status_at") val at: Moment? = null,
    /** Null: the property is off the site; its name stays with the request. */
    val hotel: Hotel? = null,
    @SerialName("hotel_title") val hotelTitle: String? = null,
) {
    @Serializable
    data class Hotel(val title: String = "")

    /** What the server tells the guest about: what the guest did is known to them. */
    val isAnswer: Boolean
        get() = status == "accepted" || status == "rejected" || status == "expired" || (status == "cancelled" && cancelledBy == "host")
}

/** An answer to a booking, or its cancellation, as its history keeps it. */
@Serializable
data class BookingNews(
    @SerialName("to_status") val status: String,
    @SerialName("created_at") val at: Moment,
    @SerialName("bookings") val booking: Booking,
) {
    @Serializable
    data class Booking(
        val id: String,
        /** yyyy-MM-dd */
        @SerialName("desired_date") val date: String = "",
        @SerialName("tours") val tour: BookingChatItem.Tour? = null,
    )
}
