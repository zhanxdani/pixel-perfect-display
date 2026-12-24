package com.tourricon.app.app

import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** When two screens stand side by side, and what a list does with the page beside it. */
@RunWith(RobolectricTestRunner::class)
class PanesTest {
    private val navigator = Navigator(SavedStateHandle())

    @Test fun aPhoneShowsOneScreen() {
        assertNull(panes(411.dp, 800.dp))
        // On its side it is wide, but low.
        assertNull(panes(860.dp, 380.dp))
        // A small tablet on end.
        assertNull(panes(600.dp, 900.dp))
    }

    @Test fun aTabletGivesTheListItsWidth() {
        assertEquals(Panes(360.dp), panes(900.dp, 700.dp))
        assertEquals(Panes(320.dp), panes(740.dp, 1000.dp))
        assertEquals(Panes(412.dp), panes(1400.dp, 900.dp))
    }

    @Test fun anOpenFoldableIsSharedEvenly() {
        assertEquals(Panes(300.dp), panes(600.dp, 780.dp, start = 80.dp, isFoldable = true))
        // Bent like a book: nothing lies on the hinge.
        assertEquals(Panes(270.dp, 20.dp), panes(620.dp, 780.dp, start = 80.dp, isFoldable = true, hinge = 350.dp..370.dp))
        // The hinge is where one side would be too narrow.
        assertEquals(Panes(310.dp), panes(620.dp, 780.dp, start = 80.dp, isFoldable = true, hinge = 200.dp..200.dp))
    }

    @Test fun anotherRowTakesThePlaceOfWhatIsOpen() {
        val list = navigator.from(navigator.stack(AppTab.TOURS).first())
        list.push(Route.Tour("a"))
        assertEquals(Route.Tour("a"), list.opened)
        val page = navigator.from(navigator.stack(AppTab.TOURS)[1])
        page.push(Route.Web("/organizers/ala-too"))
        assertEquals(2, navigator.routes(AppTab.TOURS).size)
        list.push(Route.Tour("b"))
        assertEquals(listOf(Route.Tour("b")), navigator.routes(AppTab.TOURS))
        // The row that is open already stays as it is.
        val open = navigator.stack(AppTab.TOURS)[1]
        list.push(Route.Tour("b"))
        assertEquals(open, navigator.stack(AppTab.TOURS)[1])
    }

    @Test fun anotherTabKeepsWhatIsOpenThere() {
        navigator.open(Route.Chat("1"))
        navigator.select(AppTab.TOURS)
        navigator.from(navigator.stack(AppTab.TOURS).first()).open(Route.Chat("2"))
        assertEquals(AppTab.CHATS, navigator.selectedTab)
        assertEquals(listOf(Route.Chat("1"), Route.Chat("2")), navigator.routes(AppTab.CHATS))
        navigator.from(navigator.stack(AppTab.CHATS).last()).open(RouteTarget.Tab(AppTab.HIKE))
        assertEquals(AppTab.HIKE, navigator.selectedTab)
    }

    @Test fun listsKeepTheirPlaceAndTheCameraTakesItAll() {
        assertTrue(AppTab.entries.all { Screen(it).pane == Pane.LIST })
        assertEquals(Pane.LIST, Screen(AppTab.TOURS, Route.MyBookings, 1).pane)
        assertEquals(Pane.PAGE, Screen(AppTab.TOURS, Route.Tour("a"), 1).pane)
        assertEquals(Pane.WHOLE, Screen(AppTab.BATTLE, Route.Checkin, 1).pane)
    }
}
