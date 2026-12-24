package com.tourricon.app.app

import android.net.Uri
import androidx.core.net.toUri
import com.tourricon.app.core.AppConfig
import kotlinx.serialization.Serializable

/** The five tabs of the app, the same as on the iPhone (docs/ios-native-plan.md, «Пять вкладок»). */
enum class AppTab(val rootPath: String) {
    TOURS("/tours"),
    BATTLE("/battle"),
    HIKE("/account/bookings"),
    CHATS("/account/messages"),
    PROFILE("/account"),
}

/** A part of the organizer's cabinet (the site's /organizer/…). */
@Serializable
sealed interface OrganizerPart {
    val path: String

    @Serializable data object Dashboard : OrganizerPart { override val path get() = "/organizer" }
    @Serializable data object Tours : OrganizerPart { override val path get() = "/organizer/tours" }
    @Serializable data object Bookings : OrganizerPart { override val path get() = "/organizer/bookings" }
    @Serializable data object Reviews : OrganizerPart { override val path get() = "/organizer/reviews" }
    @Serializable data object Messages : OrganizerPart { override val path get() = "/organizer/messages" }
    @Serializable data object Profile : OrganizerPart { override val path get() = "/organizer/profile" }
    @Serializable data class Tour(val id: String) : OrganizerPart {
        override val path get() = "/organizer/tours/$id"
    }
}

/**
 * Every place in the app one section can send a person to. A section never
 * shows another section's screen itself: it asks the navigator for a route.
 * The twin of `Route` in ios/Tourricon/App/Routes.swift.
 */
@Serializable
sealed interface Route {
    /** A tour's page; with a [departure] the booking form opens on it at once. */
    @Serializable data class Tour(val slug: String, val departure: String? = null) : Route
    @Serializable data class Booking(val id: String) : Route

    /** «Мои заявки»: every booking of the person. */
    @Serializable data object MyBookings : Route

    /** The tours kept on this phone. */
    @Serializable data object SavedTours : Route

    /** The ticket of a confirmed booking. */
    @Serializable data class Ticket(val bookingId: String) : Route

    /** An article of «В походе», kept on this phone. */
    @Serializable data class Article(val id: String) : Route
    @Serializable data class Chat(val id: String) : Route

    /** The chat of a booking; [organizer]: the side of the tour's organizer. */
    @Serializable data class BookingChat(val id: String, val organizer: Boolean) : Route

    /** The feed of notifications (the site's bell). */
    @Serializable data object Notifications : Route

    /** Which notifications come to this phone. */
    @Serializable data object NotificationSettings : Route
    /** «Опыт и награды». */
    @Serializable data object Xp : Route

    /** «Отметить поход»: the camera opens at once. */
    @Serializable data object Checkin : Route

    /** «Мои отметки»: the hikes sent to a moderator and the ones still in the phone. */
    @Serializable data object MyClaims : Route
    @Serializable data object Contests : Route
    @Serializable data class Contest(val slug: String) : Route

    /** A photo of a contest; [sort] and [seed]: the gallery it was opened from, for its neighbours. */
    @Serializable data class ContestEntry(
        val contest: String,
        val id: String,
        val sort: String = "popular",
        val seed: Int = 0,
    ) : Route

    /** «Мои работы» of the contests. */
    @Serializable data object MyEntries : Route
    @Serializable data class Organizer(val part: OrganizerPart) : Route

    /** «Паспорт путешественника»: the site's nearest page is «Опыт и награды». */
    @Serializable data object Passport : Route

    /** A page of the site without a screen of its own: path, query and fragment, no language prefix. */
    @Serializable data class Web(val path: String) : Route

    /** The site's page of this route: what is shown until the route has a screen, and what a shared link carries. */
    val webPath: String
        get() = when (this) {
            is Tour -> "/tours/${Uri.encode(slug)}" + departure?.let { "?departure=${Uri.encode(it)}" }.orEmpty()
            is Booking -> "/account/bookings?id=${Uri.encode(id)}"
            MyBookings -> "/account/bookings"
            // The site keeps no tours on the phone: the nearest page is the catalogue.
            SavedTours -> "/tours"
            // The site has no ticket page: the booking's own.
            is Ticket -> "/account/bookings?id=${Uri.encode(bookingId)}"
            // The site has no page of an article: the tab's own.
            is Article -> AppTab.HIKE.rootPath
            is Chat -> "/account/messages?with=${Uri.encode(id)}"
            is BookingChat -> "${if (organizer) "/organizer" else "/account"}/bookings?chat=${Uri.encode(id)}"
            Notifications -> "/account/notifications"
            NotificationSettings -> NOTIFICATION_SETTINGS
            Xp -> "/account/xp"
            Checkin -> "/account/xp/claim"
            MyClaims -> "/account/xp/claims"
            Contests -> "/contests"
            is Contest -> "/contests/${Uri.encode(slug)}"
            is ContestEntry -> "/contests/${Uri.encode(contest)}/entries/${Uri.encode(id)}"
            MyEntries -> "/account/contests"
            is Organizer -> part.path
            Passport -> "/account/xp"
            is Web -> path
        }

    /** The tab a route opens in. */
    val tab: AppTab
        get() = when (this) {
            is Tour, MyBookings, SavedTours -> AppTab.TOURS
            Xp, Checkin, MyClaims, Contests, is Contest, is ContestEntry, MyEntries -> AppTab.BATTLE
            is Article -> AppTab.HIKE
            is Chat, is BookingChat, Notifications -> AppTab.CHATS
            is Booking, is Ticket, is Organizer, NotificationSettings, Passport -> AppTab.PROFILE
            is Web -> {
                val page = path.substringBefore('?').substringBefore('#')
                fun under(vararg prefixes: String) = prefixes.any { page == it || page.startsWith("$it/") }
                when {
                    under("/battle", "/contests", "/account/xp", "/account/contests") -> AppTab.BATTLE
                    under("/account/messages", "/account/notifications") -> AppTab.CHATS
                    under("/account", "/organizer", "/checkin", "/u", "/login", "/register") -> AppTab.PROFILE
                    else -> AppTab.TOURS
                }
            }
        }
}

/** The site has one page of settings: the app tells its own screen by the mark. */
private const val NOTIFICATION_SETTINGS = "/account/settings#notifications"

/** What an address of the site means in the app: a tab's own page, or a route inside a tab. */
sealed interface RouteTarget {
    data class Tab(val tab: AppTab) : RouteTarget
    data class To(val route: Route) : RouteTarget
}

object RouteParser {
    /** «/en/tours/x» → «en» and «/tours/x»; a path without a prefix is Russian. */
    fun stripLanguage(path: String): Pair<String, String> {
        for (language in listOf("en", "ky")) {
            if (path == "/$language") return language to "/"
            if (path.startsWith("/$language/")) return language to path.drop(language.length + 1)
        }
        return "ru" to path
    }

    /** A path of the site, with or without a query: «/tours/horse-trek», «/en/account/bookings?id=…». */
    fun parse(raw: String): RouteTarget {
        // Behind an origin: a path that starts with «//» is not read as a host.
        val uri = ("https://site" + if (raw.startsWith("/")) raw else "/$raw").toUri()
        var path = stripLanguage(uri.encodedPath.orEmpty().ifEmpty { "/" }).second
        if (path.length > 1) path = path.removeSuffix("/")
        val query = uri.encodedQuery.orEmpty()
        val fragment = uri.encodedFragment.orEmpty()
        fun value(name: String) = uri.getQueryParameter(name)?.takeIf { it.isNotEmpty() }
        val segments = path.split("/").filter { it.isNotEmpty() }.map { Uri.decode(it) }

        if ("$path#$fragment" == NOTIFICATION_SETTINGS) return RouteTarget.To(Route.NotificationSettings)
        route(segments, query.isEmpty() && fragment.isEmpty(), ::value)?.let { return RouteTarget.To(it) }

        // A tab's own page, opened as it is: no screen on top of the tab.
        val plain = fragment.isEmpty() && uri.queryParameterNames.all { it == "source" }
        if (plain) {
            if (path == "/") return RouteTarget.Tab(AppTab.TOURS)
            AppTab.entries.firstOrNull { it.rootPath == path }?.let { return RouteTarget.Tab(it) }
        }

        val rest = buildString {
            append(path)
            if (query.isNotEmpty()) append('?').append(query)
            if (fragment.isNotEmpty()) append('#').append(fragment)
        }
        return RouteTarget.To(Route.Web(rest))
    }

    private fun route(segments: List<String>, bare: Boolean, value: (String) -> String?): Route? {
        val second = segments.getOrNull(1)
        return when (segments.firstOrNull()) {
            // «Что взять»: the list opens on the tour's page of the site.
            "tours" -> if (segments.size == 2 && value("pack") == null) Route.Tour(segments[1], value("departure")) else null
            "contests" -> when {
                segments.size == 1 && bare -> Route.Contests
                // The form to send a photo is a sheet of the contest's own screen.
                segments.size == 2 || (segments.size == 3 && segments[2] == "submit") -> Route.Contest(segments[1])
                segments.size == 4 && segments[2] == "entries" -> Route.ContestEntry(segments[1], segments[3])
                else -> null
            }
            "account" -> when {
                second == "xp" && bare -> when (segments.drop(2)) {
                    emptyList<String>() -> Route.Xp
                    listOf("claim") -> Route.Checkin
                    listOf("claims") -> Route.MyClaims
                    else -> null
                }
                segments.size == 2 && second == "contests" && bare -> Route.MyEntries
                segments.size != 2 -> null
                second == "bookings" ->
                    value("chat")?.let { Route.BookingChat(it, organizer = false) }
                        ?: value("id")?.let { Route.Booking(it) }
                second == "notifications" && bare -> Route.Notifications
                second == "messages" -> value("with")?.let { Route.Chat(it) }
                else -> null
            }
            "organizer" -> organizer(segments, value)
            else -> null
        }
    }

    private fun organizer(segments: List<String>, value: (String) -> String?): Route? {
        if (segments.size == 1) return Route.Organizer(OrganizerPart.Dashboard)
        if (segments.size == 3 && segments[1] == "tours" && segments[2] != "new") {
            return Route.Organizer(OrganizerPart.Tour(segments[2]))
        }
        if (segments.size != 2) return null
        return when (segments[1]) {
            "tours" -> Route.Organizer(OrganizerPart.Tours)
            "bookings" -> value("chat")?.let { Route.BookingChat(it, organizer = true) }
                // One request: the site's cabinet opens it, as from its notification (Notice.target).
                ?: if (value("id") == null) Route.Organizer(OrganizerPart.Bookings) else null
            "reviews" -> Route.Organizer(OrganizerPart.Reviews)
            "messages" -> Route.Organizer(OrganizerPart.Messages)
            "profile" -> Route.Organizer(OrganizerPart.Profile)
            else -> null
        }
    }

    /** A link the system handed to the app. Null: not a page of the site. */
    fun parse(uri: Uri): RouteTarget? {
        if (!AppConfig.isSite(uri)) return null
        return parse(
            buildString {
                append(uri.encodedPath.orEmpty().ifEmpty { "/" })
                uri.encodedQuery?.takeIf { it.isNotEmpty() }?.let { append('?').append(it) }
                uri.encodedFragment?.takeIf { it.isNotEmpty() }?.let { append('#').append(it) }
            },
        )
    }
}
