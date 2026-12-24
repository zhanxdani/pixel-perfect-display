package com.tourricon.app.features.chats

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.tourricon.app.R
import com.tourricon.app.app.Route
import com.tourricon.app.app.RouteParser
import com.tourricon.app.app.RouteTarget
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.words
import kotlinx.serialization.json.JsonElement

/** The words of the bell's items, the same as on the site (src/components/social/Notifications.tsx). */
fun Context.feedText(item: FeedItem): String {
    val data = item.data
    if (item.kind == "xp") return xpText(data)
    val text = when (item.kind) {
        "friend_request" -> R.string.chats_feed_kind_friend_request
        "friend_accepted" -> R.string.chats_feed_kind_friend_accepted
        "go_with_you" -> R.string.chats_feed_kind_go_with_you
        "wish_match" -> R.string.chats_feed_kind_wish_match
        "trip_invite" -> R.string.chats_feed_kind_trip_invite
        "trip_join_request" -> R.string.chats_feed_kind_trip_join_request
        "trip_member_joined" -> R.string.chats_feed_kind_trip_member_joined
        "trip_member_left" ->
            if (data.at("ask").isTrue) R.string.chats_feed_kind_trip_member_ask else R.string.chats_feed_kind_trip_member_left
        "trip_booking_sent" -> R.string.chats_feed_kind_trip_booking_sent
        "seat_free" -> R.string.chats_feed_kind_seat_free
        "trip_status" -> when (data.at("status").text) {
            "rejected" -> R.string.chats_feed_status_rejected
            "completed" -> R.string.chats_feed_status_completed
            "cancelled" ->
                if (data.at("tour_deleted").isTrue) R.string.chats_feed_status_cancelledTourDeleted else R.string.chats_feed_status_cancelled
            "approved" -> R.string.chats_feed_status_approved
            "dropped" -> R.string.chats_feed_status_dropped
            else -> R.string.chats_feed_status_accepted
        }
        // A kind that came to the site after this version.
        else -> return getString(R.string.chats_feed_other)
    }
    val day = data.at("starts_on").text?.let(ToursFormat::day)
    return words(
        text,
        "name" to (item.actor?.shortName ?: getString(R.string.chats_feed_someone)),
        "tour" to item.tour?.title.orEmpty(),
        "date" to day?.let { ToursFormat(AppConfig.language(this)).dayAndMonth(it) }.orEmpty(),
    )
}

/** An event of the experience (xpBellText in src/lib/xpSocial.ts). */
private fun Context.xpText(data: JsonElement?): String {
    /** A name the database gives in three languages. */
    fun name(key: String): String? = data.at(key).let { it.at(AppConfig.language(this)).text ?: it.at("ru").text }
    fun number(key: String): Int = data.at(key).number ?: 0
    val region = "region" to name("region_names").orEmpty()
    return when (data.at("event").text) {
        "achievement_unlocked" -> {
            val name = "name" to (name("achievement") ?: data.at("code").text.orEmpty())
            val bonus = number("bonus")
            if (bonus == 0) words(R.string.chats_feed_xp_achievement, name) else words(R.string.chats_feed_xp_achievementBonus, name, "xp" to bonus)
        }
        "league_up" -> words(R.string.chats_feed_xp_leagueUp, "league" to (name("league") ?: data.at("to").text.orEmpty()))
        "league_down" -> words(R.string.chats_feed_xp_leagueDown, "league" to (name("league") ?: data.at("to").text.orEmpty()))
        "claim_decided" -> when (data.at("status").text) {
            "approved" -> words(R.string.chats_feed_xp_claimApproved, "xp" to number("xp"))
            "info_requested" -> getString(R.string.chats_feed_xp_claimInfo)
            // The moderator's decision was undone (docs/xp-claims.md).
            "pending" -> getString(R.string.chats_feed_xp_claimReopened)
            else -> getString(R.string.chats_feed_xp_claimRejected)
        }
        "battle_region_place" -> words(R.string.chats_feed_xp_battlePlace, region, "place" to number("place"))
        "battle_season_ending" -> words(
            // Nothing to catch up: the region leads.
            if (number("points_needed") == 0) R.string.chats_feed_xp_battleLeading else R.string.chats_feed_xp_battleEnding,
            region, "days" to number("days_left"), "points" to number("points_needed"),
        )
        "season_result" -> words(R.string.chats_feed_xp_seasonResult, region, "place" to number("place"))
        else -> getString(R.string.chats_feed_xp_battleOther)
    }
}

/** Where an item of the bell leads (`target` in Notifications.tsx); null: nowhere. */
val FeedItem.target: RouteTarget?
    get() {
        val code = trip?.code?.ifEmpty { null }
        val username = actor?.username?.ifEmpty { null }
        val slug = tour?.slug?.ifEmpty { null }
        return when {
            // The event's own page: /battle or /account/xp (xpBellHref).
            kind == "xp" -> RouteParser.parse(data.at("path").text?.takeIf(::isSitePath) ?: "/account")
            code != null -> RouteTarget.To(Route.Web("/trips/${Uri.encode(code)}"))
            kind == "friend_request" -> RouteTarget.To(Route.Web("/account/friends?tab=friends"))
            kind == "friend_accepted" && username != null -> RouteTarget.To(Route.Web("/u/${Uri.encode(username)}"))
            slug == null -> null
            // «Освободилось место»: the booking form opens on that departure.
            kind == "seat_free" -> RouteTarget.To(Route.Tour(slug, data.at("departure_id").text))
            else -> RouteTarget.To(Route.Tour(slug))
        }
    }

/** A path on the site, and not an address elsewhere. */
fun isSitePath(path: String) = path.startsWith("/") && !path.startsWith("//")

/** The bell. */
class FeedModel(private val chats: ChatsSection) : ViewModel() {
    /** Null: nothing was read yet. */
    var items by mutableStateOf<List<FeedItem>?>(null)
        private set

    /** What the next page begins before; null: there is none. */
    var next by mutableStateOf<String?>(null)
        private set
    var isOffline by mutableStateOf(false)
        private set
    var isLoadingMore by mutableStateOf(false)
        private set
    private var account: String? = null

    val hasUnread: Boolean get() = items.orEmpty().any { it.readAt == null }

    fun open(user: String?) {
        if (user == account) return
        account = user
        items = null
        next = null
        isOffline = false
    }

    /** The first page again; the pages read after it stay under it. True: the server answered. */
    suspend fun refresh(): Boolean {
        val owner = account ?: return true
        val answer = quietly { chats.api.feed(null, chats.language) }
        if (account != owner) return true
        val page = answer.getOrElse { error ->
            isOffline = error.isOffline
            items = items.orEmpty()
            return !isOffline
        }
        isOffline = false
        val shown = items.orEmpty()
        val older = if (shown.size > page.items.size) shown.filter { old -> page.items.none { it.id == old.id } } else emptyList()
        if (older.isEmpty()) next = page.next
        items = page.items + older
        return true
    }

    suspend fun loadMore() {
        val before = next ?: return
        val owner = account ?: return
        if (isLoadingMore) return
        isLoadingMore = true
        val answer = quietly { chats.api.feed(before, chats.language) }
        isLoadingMore = false
        val page = answer.getOrNull() ?: return
        if (account != owner) return
        val shown = items.orEmpty()
        items = shown + page.items.filter { new -> shown.none { it.id == new.id } }
        next = page.next
    }

    /** Null: all of them. The screen does not wait for the server. */
    suspend fun markRead(item: FeedItem?) {
        val now = chats.now()
        items = items?.map { if (it.readAt == null && (item == null || it.id == item.id)) it.copy(readAt = now) else it }
        if (item == null) chats.bellRead()
        quietly { chats.api.markFeedRead(item?.let { listOf(it.id) }) }
        chats.countSoon()
    }
}
