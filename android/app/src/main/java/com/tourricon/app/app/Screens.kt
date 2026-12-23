package com.tourricon.app.app

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tourricon.app.R
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.web.WebScreen
import com.tourricon.app.features.battle.BattleRoot
import com.tourricon.app.features.battle.CheckinScreen
import com.tourricon.app.features.battle.ContestScreen
import com.tourricon.app.features.battle.ContestsScreen
import com.tourricon.app.features.battle.EntryScreen
import com.tourricon.app.features.battle.MyClaimsScreen
import com.tourricon.app.features.battle.MyEntriesScreen
import com.tourricon.app.features.battle.XpScreen
import com.tourricon.app.features.chats.ChatKey
import com.tourricon.app.features.chats.ChatsRoot
import com.tourricon.app.features.chats.ConversationScreen
import com.tourricon.app.features.chats.FeedScreen
import com.tourricon.app.features.chats.NotificationSettingsScreen
import com.tourricon.app.features.hike.ArticleScreen
import com.tourricon.app.features.hike.HikeRoot
import com.tourricon.app.features.hike.TicketScreen
import com.tourricon.app.features.passport.PassportScreen
import com.tourricon.app.features.profile.ProfileRoot
import com.tourricon.app.features.tours.BookingScreen
import com.tourricon.app.features.tours.MyBookingsScreen
import com.tourricon.app.features.tours.SavedToursScreen
import com.tourricon.app.features.tours.TourPageScreen
import com.tourricon.app.features.tours.ToursRoot

/**
 * The screen of a place in the app. A section replaces the site's page with
 * its own screen here, one line at a time.
 */
@Composable
fun Screen(screen: Screen) {
    val navigator = LocalNavigator.current
    val route = screen.route
    val close: () -> Unit = { navigator.close(screen) }
    when (route) {
        null -> TabRoot(screen.tab)
        is Route.Tour -> TourPageScreen(route.slug, route.departure, close)
        is Route.Booking -> BookingScreen(route.id, close)
        Route.MyBookings -> MyBookingsScreen(close)
        Route.SavedTours -> SavedToursScreen(close)
        is Route.Ticket -> TicketScreen(route.bookingId, close)
        is Route.Article -> ArticleScreen(route.id, close)
        is Route.Chat -> Account(R.string.tab_chats, close) { ConversationScreen(ChatKey.with(route.id), close, onGone = close) }
        is Route.BookingChat -> Account(R.string.tab_chats, close) { ConversationScreen(ChatKey.booking(route.id), close, onGone = close) }
        Route.Notifications -> Account(R.string.chats_tab_notifications, close) { FeedScreen(close) }
        Route.NotificationSettings -> Account(R.string.chats_settings_title, close) { NotificationSettingsScreen(close) }
        Route.Xp -> XpScreen(close)
        Route.Passport -> PassportScreen(close)
        Route.Checkin -> CheckinScreen(close)
        Route.MyClaims -> MyClaimsScreen(close)
        Route.Contests -> ContestsScreen(close)
        is Route.Contest -> ContestScreen(route.slug, close)
        is Route.ContestEntry -> EntryScreen(route, close)
        Route.MyEntries -> MyEntriesScreen(close)
        else -> WebScreen(route.webPath, onClose = { navigator.close(screen) })
    }
}

@Composable
private fun TabRoot(tab: AppTab) {
    when (tab) {
        AppTab.HIKE -> HikeRoot()
        AppTab.CHATS -> SignedIn { ChatsRoot() }
        AppTab.PROFILE -> ProfileRoot()
        AppTab.TOURS -> ToursRoot()
        AppTab.BATTLE -> BattleRoot()
    }
}

/** A screen of «Чаты» opened from a link: a guest signs in first. */
@Composable
private fun Account(title: Int, onBack: () -> Unit, content: @Composable () -> Unit) {
    val session by LocalGraph.current.sessions.session.collectAsStateWithLifecycle()
    if (session != null) return content()
    Page(stringResource(title), onBack) { insets -> SignedIn(Modifier.padding(insets), content) }
}

/** «Чаты» have nothing to show a guest: the screen says why and offers to sign in. */
@Composable
private fun SignedIn(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val graph = LocalGraph.current
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    if (session != null) return content()
    ErrorState(
        Icons.Rounded.Forum,
        stringResource(R.string.chats_guest_title),
        stringResource(R.string.chats_guest_text),
        modifier,
        action = stringResource(R.string.auth_submit),
        onAction = { graph.gate.signIn(R.string.auth_reason_chat) },
    )
}
