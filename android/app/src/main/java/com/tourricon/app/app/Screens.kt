package com.tourricon.app.app

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tourricon.app.R
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.web.WebScreen
import com.tourricon.app.features.hike.ArticleScreen
import com.tourricon.app.features.hike.HikeRoot
import com.tourricon.app.features.hike.TicketScreen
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
        is Route.Tour -> TourPageScreen(route.slug, close)
        is Route.Booking -> BookingScreen(route.id, close)
        Route.MyBookings -> MyBookingsScreen(close)
        Route.SavedTours -> SavedToursScreen(close)
        is Route.Ticket -> TicketScreen(route.bookingId, close)
        is Route.Article -> ArticleScreen(route.id, close)
        else -> WebScreen(route.webPath, onClose = { navigator.close(screen) })
    }
}

@Composable
private fun TabRoot(tab: AppTab) {
    when (tab) {
        AppTab.HIKE -> HikeRoot()
        AppTab.CHATS -> SignedIn(Icons.Rounded.Forum, R.string.tab_chats, R.string.auth_reason_chat) { TabPage(tab) }
        AppTab.PROFILE -> ProfileRoot()
        AppTab.TOURS -> ToursRoot()
        AppTab.BATTLE -> TabPage(tab)
    }
}

/** The start of a tab as the site's page. */
@Composable
private fun TabPage(tab: AppTab) {
    WebScreen(tab.rootPath, returnSignal = LocalNavigator.current.reselectCount(tab))
}

/** A tab with nothing to show a guest: it says why and offers to sign in. */
@Composable
private fun SignedIn(icon: ImageVector, title: Int, reason: Int, content: @Composable () -> Unit) {
    val graph = LocalGraph.current
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    if (session != null) return content()
    ErrorState(
        icon = icon,
        title = stringResource(title),
        text = stringResource(reason),
        action = stringResource(R.string.auth_submit),
        onAction = { graph.gate.signIn(reason) },
    )
}
