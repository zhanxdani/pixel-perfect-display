package com.tourricon.app.features.chats

import android.content.Context
import android.net.Uri
import androidx.annotation.StringRes
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.app.RouteParser
import com.tourricon.app.app.RouteTarget
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.words
import kotlinx.serialization.json.JsonElement

/**
 * What a person may want to hear about. The same kinds are switches of the
 * account on the server, rows of the app's settings and channels in the
 * phone's own settings of the app.
 */
enum class NewsKind(
    /** Its name in the database (set_app_push_prefs). */
    val key: String,
    @param:StringRes val title: Int,
    @param:StringRes val text: Int,
    val byDefault: Boolean = false,
) {
    BOOKINGS("bookings", R.string.chats_settings_kind_bookings, R.string.chats_settings_kind_bookings_text, true),
    CHAT("chat", R.string.chats_settings_kind_chat, R.string.chats_settings_kind_chat_text, true),
    TRIPS("trips", R.string.chats_settings_kind_trips, R.string.chats_settings_kind_trips_text, true),
    XP("xp", R.string.chats_settings_kind_xp, R.string.chats_settings_kind_xp_text),
    BATTLE("battle", R.string.chats_settings_kind_battle, R.string.chats_settings_kind_battle_text),
    CONTESTS("contests", R.string.chats_settings_kind_contests, R.string.chats_settings_kind_contests_text),
    NEW_TOURS("new_tours", R.string.chats_settings_kind_new_tours, R.string.chats_settings_kind_new_tours_text);

    /** Someone waits for an answer: it comes with a sound and over the screen. */
    val isUrgent get() = this == BOOKINGS || this == CHAT

    fun isOn(status: PushStatus?): Boolean = status?.prefs?.get(key) ?: byDefault

    /**
     * «Батл и опыт» is off on the site (/account/profile#xp-notify): it sends
     * nothing of experience and nothing of the battle, whatever is chosen here.
     */
    fun isHeld(status: PushStatus?): Boolean = status?.xpMaster == false && (this == XP || this == BATTLE)

    companion object {
        /** The kinds with something behind them: the phone's own reminders and what the server sends. */
        fun shown(status: PushStatus?): List<NewsKind> {
            val sending = status?.sending ?: listOf(BOOKINGS.key, CHAT.key)
            return entries.filter { it == TRIPS || it.key in sending }
        }
    }
}

/** One notification on the phone. */
data class Notice(
    val kind: NewsKind,
    val title: String,
    val text: String,
    /** A new notice about the same thing takes the place of the old one. */
    val tag: String,
    val target: RouteTarget,
) {
    /** The conversation it is about. */
    val chat: ChatKey? get() = ((target as? RouteTarget.To)?.route as? Route.BookingChat)?.let { ChatKey.booking(it.id) }

    /** What a tap opens, as an address of the site. */
    val path: String
        get() = when (target) {
            is RouteTarget.Tab -> target.tab.rootPath
            is RouteTarget.To -> target.route.webPath
        }

    companion object {
        fun chatTag(bookingId: String) = "chat:$bookingId"

        /**
         * What the server sent to this phone (buildFcmRequest in
         * supabase/functions/_shared/fcm.ts). Null: there is nothing to say.
         */
        fun of(data: Map<String, String>): Notice? {
            val title = data["title"]?.ifBlank { null } ?: return null
            val route = data["route"]?.let { runCatching { BackendJson.parseToJsonElement(it) }.getOrNull() }
            val kind = data["kind"].orEmpty()
            val name = route.at("name").text
            return Notice(
                when {
                    kind == "chat_message" -> NewsKind.CHAT
                    kind == "xp" -> if (name == "battle") NewsKind.BATTLE else NewsKind.XP
                    kind == "seat_free" -> NewsKind.TRIPS
                    else -> NewsKind.BOOKINGS
                },
                title,
                data["body"].orEmpty(),
                data["thread"]?.ifEmpty { null } ?: kind,
                target(route, data["path"]),
            )
        }

        /**
         * The route names a screen of the app; the path is the site's page for
         * everything else, and for the names this version does not know
         * (PushRoutes on the iPhone).
         */
        private fun target(route: JsonElement?, path: String?): RouteTarget {
            val page = path?.takeIf(::isSitePath)?.let(RouteParser::parse)
            val booking = route.at("booking_id").text
            val slug = route.at("slug").text
            return when (route.at("name").text) {
                "chat" -> booking?.let { Route.BookingChat(it, organizer = route.at("role").text == ORGANIZER) }
                "booking" -> booking?.let(Route::Booking)
                "organizer_booking" -> booking?.let { Route.Web("/organizer/bookings?id=${Uri.encode(it)}") }
                "tour" -> slug?.let { Route.Tour(it, route.at("departure_id").text) }
                "settings" -> Route.NotificationSettings
                "battle" -> return page ?: RouteTarget.Tab(AppTab.BATTLE)
                "xp" -> return page ?: RouteTarget.To(Route.Passport)
                else -> null
            }?.let { RouteTarget.To(it) } ?: page ?: RouteTarget.Tab(AppTab.CHATS)
        }
    }
}

// The same words for the phone that asks by itself (supabase/functions/push-notify/templates.ts)

fun Context.notice(chat: BookingChatItem): Notice {
    val organizer = chat.role == ORGANIZER
    return Notice(
        NewsKind.CHAT,
        getString(R.string.push_chat_title),
        words(
            R.string.push_chat,
            "who" to (chat.other?.name?.ifBlank { null } ?: getString(if (organizer) R.string.push_traveller else R.string.push_operator)),
            "tour" to (chat.tour?.title?.ifBlank { null } ?: getString(R.string.chats_chat_title_booking)),
        ),
        Notice.chatTag(chat.bookingId),
        RouteTarget.To(Route.BookingChat(chat.bookingId, organizer)),
    )
}

/** STAY_TEXTS in supabase/functions/_shared/stay-texts.ts and STAY in push-notify/templates.ts. */
fun Context.notice(stay: StayNews): Notice {
    val (title, after) = when (stay.status) {
        "accepted" -> R.string.push_stay_accepted_title to R.string.push_stay_accepted
        "rejected" -> R.string.push_stay_rejected_title to R.string.push_stay_other
        "expired" -> R.string.push_stay_expired_title to R.string.push_stay_expired
        else -> R.string.push_stay_cancelled_title to R.string.push_stay_other
    }
    val hotel = stay.hotel?.title?.ifBlank { null } ?: stay.hotelTitle.orEmpty()
    return Notice(
        NewsKind.BOOKINGS,
        getString(title),
        words(R.string.push_stay, "hotel" to hotel, "date" to dayOf(stay.checkIn), "after" to getString(after)),
        "stay:${stay.id}",
        RouteTarget.To(Route.Web("/account/bookings?tab=hotels")),
    )
}

fun Context.notice(news: BookingNews): Notice {
    val (title, text) = when (news.status) {
        "accepted" -> R.string.push_accepted_title to R.string.push_accepted
        "rejected" -> R.string.push_rejected_title to R.string.push_rejected
        else -> R.string.push_cancelled_title to R.string.push_cancelled
    }
    val booking = news.booking
    return Notice(
        NewsKind.BOOKINGS,
        getString(title),
        words(text, "tour" to booking.tour?.title.orEmpty(), "date" to dayOf(booking.date)),
        "booking:${booking.id}",
        RouteTarget.To(Route.Booking(booking.id)),
    )
}

/** A thing of the bell that phones hear of too; null for the rest of it. */
fun Context.notice(item: FeedItem): Notice? = when (item.kind) {
    "seat_free" -> Notice(
        NewsKind.TRIPS,
        getString(R.string.push_seat_title),
        words(R.string.push_seat, "tour" to item.tour?.title.orEmpty(), "date" to dayOf(item.data.at("starts_on").text)),
        "tour:${item.tour?.slug}",
        item.target ?: RouteTarget.To(Route.Notifications),
    )
    "xp" -> {
        val event = item.data.at("event").text.orEmpty()
        val kind = if (event.startsWith("battle_") || event == "season_result") NewsKind.BATTLE else NewsKind.XP
        // Each thing by itself, as the server names it (noticeThread in fcm.ts).
        Notice(kind, getString(kind.title), feedText(item), "${kind.key}:${item.id}", item.target ?: RouteTarget.To(Route.Notifications))
    }
    else -> null
}

fun Context.testNotice() = Notice(
    NewsKind.BOOKINGS, getString(R.string.push_test_title), getString(R.string.push_test), "settings",
    RouteTarget.To(Route.NotificationSettings),
)

/** «5 декабря». */
private fun Context.dayOf(iso: String?): String =
    iso?.let(ToursFormat::day)?.let { ToursFormat(AppConfig.language(this)).dayAndMonth(it) }.orEmpty()
