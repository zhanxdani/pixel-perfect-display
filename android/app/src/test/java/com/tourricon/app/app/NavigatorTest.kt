package com.tourricon.app.app

import android.net.Uri
import androidx.lifecycle.SavedStateHandle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The tabs and what is open on top of them. */
@RunWith(RobolectricTestRunner::class)
class NavigatorTest {
    private val navigator = Navigator(SavedStateHandle())

    @Test fun aRouteOpensInItsTab() {
        navigator.open(Route.Chat("1"))
        assertEquals(AppTab.CHATS, navigator.selectedTab)
        assertEquals(listOf(Route.Chat("1")), navigator.routes(AppTab.CHATS))
        assertTrue(navigator.back())
        assertTrue(navigator.routes(AppTab.CHATS).isEmpty())
        assertFalse(navigator.back())
    }

    @Test fun aTapOnTheCurrentTabReturnsItToItsStart() {
        navigator.open(Route.Tour("a"))
        navigator.select(AppTab.PROFILE)
        navigator.select(AppTab.TOURS)
        assertEquals(listOf(Route.Tour("a")), navigator.routes(AppTab.TOURS))
        navigator.select(AppTab.TOURS)
        assertTrue(navigator.routes(AppTab.TOURS).isEmpty())
        assertEquals(1, navigator.reselectCount(AppTab.TOURS))
    }

    @Test fun oneRouteOpenedTwiceIsTwoScreens() {
        navigator.open(Route.Tour("a"))
        navigator.open(Route.Tour("a"))
        val (_, first, second) = navigator.stack(AppTab.TOURS).toList()
        assertFalse(first == second)
        // A page closes its own screen, also from under another one, and once.
        assertTrue(navigator.close(first))
        assertFalse(navigator.close(first))
        assertEquals(listOf(second), navigator.stack(AppTab.TOURS).drop(1))
        assertFalse(navigator.close(navigator.stack(AppTab.TOURS).first()))
    }

    @Test fun aLinkOpensItsScreen() {
        navigator.open(Uri.parse("https://tourricon.com/en/contests/best-photo"))
        assertEquals(listOf(Route.Contest("best-photo")), navigator.routes(AppTab.BATTLE))
        navigator.open(Uri.parse("https://tourricon.com/battle"))
        assertTrue(navigator.routes(AppTab.BATTLE).isEmpty())
        navigator.open(Uri.parse("https://example.com/tours"))
        assertEquals(AppTab.BATTLE, navigator.selectedTab)
    }

    @Test fun itSurvivesAKillInTheBackground() {
        val saved = SavedStateHandle()
        Navigator(saved).apply {
            open(Route.Tour("a"))
            open(Route.Organizer(OrganizerPart.Tour("7")))
        }
        val next = Navigator(SavedStateHandle(mapOf("navigator" to saved.get<String>("navigator"))))
        assertEquals(AppTab.PROFILE, next.selectedTab)
        assertEquals(listOf(Route.Tour("a")), next.routes(AppTab.TOURS))
        assertEquals(listOf(Route.Organizer(OrganizerPart.Tour("7"))), next.routes(AppTab.PROFILE))
        // New screens do not take the ids of the old ones.
        next.open(Route.Organizer(OrganizerPart.Tour("7")))
        assertEquals(3, next.stack(AppTab.PROFILE).map { it.id }.toSet().size)
        // What another version of the app wrote is not a crash.
        assertEquals(AppTab.TOURS, Navigator(SavedStateHandle(mapOf("navigator" to "{\"tab\":\"X\"}"))).selectedTab)
    }

    @Test fun aTabCarriesItsBadge() {
        navigator.setBadge(3, AppTab.CHATS)
        assertEquals(3, navigator.badge(AppTab.CHATS))
        navigator.setBadge(-1, AppTab.CHATS)
        assertEquals(0, navigator.badge(AppTab.CHATS))
    }
}
