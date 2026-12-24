package com.tourricon.app.app

import android.net.Uri
import com.tourricon.app.core.AppConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** What an address of the site means in the app: the same cases as ios/TourriconTests/RouteParserTests.swift. */
@RunWith(RobolectricTestRunner::class)
class RouteParserTest {
    private fun tab(path: String, tab: AppTab) = assertEquals(path, RouteTarget.Tab(tab), RouteParser.parse(path))
    private fun to(path: String, route: Route) = assertEquals(path, RouteTarget.To(route), RouteParser.parse(path))
    private fun link(url: String) = RouteParser.parse(Uri.parse(url))

    @Test fun tabPages() {
        tab("/", AppTab.TOURS)
        tab("/tours", AppTab.TOURS)
        tab("/tours/", AppTab.TOURS)
        tab("/battle", AppTab.BATTLE)
        tab("/account/bookings", AppTab.HIKE)
        tab("/account/messages", AppTab.CHATS)
        tab("/account", AppTab.PROFILE)
        // The start address of the old shell.
        tab("/?source=android", AppTab.TOURS)
    }

    @Test fun languagePrefixIsDropped() {
        tab("/en", AppTab.TOURS)
        tab("/ky/tours", AppTab.TOURS)
        to("/en/tours/horse-trek", Route.Tour("horse-trek"))
        to("/ky/contests/best-photo", Route.Contest("best-photo"))
        // Not a prefix: a page whose name only starts like one.
        to("/enjoy", Route.Web("/enjoy"))
    }

    @Test fun routesOfSections() {
        to("/tours/horse-trek/", Route.Tour("horse-trek"))
        to("/account/bookings?id=42", Route.Booking("42"))
        to("/account/messages?with=abc", Route.Chat("abc"))
        to("/account/bookings?chat=42", Route.BookingChat("42", organizer = false))
        to("/organizer/bookings?chat=42", Route.BookingChat("42", organizer = true))
        to("/en/account/notifications", Route.Notifications)
        to("/account/xp", Route.Xp)
        to("/en/account/xp/claim", Route.Checkin)
        to("/account/xp/claims", Route.MyClaims)
        to("/contests", Route.Contests)
        to("/contests/best-photo/submit", Route.Contest("best-photo"))
        to("/contests/best-photo/entries/e1", Route.ContestEntry("best-photo", "e1"))
        to("/account/contests", Route.MyEntries)
        to("/organizer", Route.Organizer(OrganizerPart.Dashboard))
        to("/organizer/tours", Route.Organizer(OrganizerPart.Tours))
        to("/organizer/bookings", Route.Organizer(OrganizerPart.Bookings))
        to("/organizer/tours/7f3a", Route.Organizer(OrganizerPart.Tour("7f3a")))
    }

    /** The addresses of the bot and the letters (urls in supabase/functions/telegram-notify/templates.ts). */
    @Test fun aLinkKeepsWhatItIsAbout() {
        // «Освободилось место»: the form with that departure.
        to("/ky/tours/horse-trek?departure=d1", Route.Tour("horse-trek", "d1"))
        // «Что взять»: the list opens on the tour's page of the site.
        to("/en/tours/horse-trek?pack=1", Route.Web("/tours/horse-trek?pack=1"))
        // One request of the cabinet, as its notification opens it.
        to("/organizer/bookings?id=42", Route.Web("/organizer/bookings?id=42"))
        // Marks of a mailing change nothing.
        to("/tours/horse-trek?utm_source=mail", Route.Tour("horse-trek"))
    }

    @Test fun everythingElseIsAPageOfTheSite() {
        to("/account/reviews", Route.Web("/account/reviews"))
        to("/contests?tab=finished", Route.Web("/contests?tab=finished"))
        to("/account/xp/rules", Route.Web("/account/xp/rules"))
        to("/organizer/tours/new", Route.Web("/organizer/tours/new"))
        // A tab's page with something to show on it is not the bare tab.
        to("/account/bookings?tab=gear", Route.Web("/account/bookings?tab=gear"))
        // What the letters and notices about a stay open.
        to("/en/account/bookings?tab=hotels", Route.Web("/account/bookings?tab=hotels"))
        to("/hotels/yurt-son-kul", Route.Web("/hotels/yurt-son-kul"))
        to("/hotel-cabinet?tab=requests", Route.Web("/hotel-cabinet?tab=requests"))
        // The guide's page behind a ticket's code: the site's own.
        to("/checkin/b1", Route.Web("/checkin/b1"))
        assertEquals(AppTab.PROFILE, Route.Web("/checkin/b1").tab)
        to("/tours?region=naryn", Route.Web("/tours?region=naryn"))
        to("/account/profile#password", Route.Web("/account/profile#password"))
        to("/en/about", Route.Web("/about"))
        // Not a host.
        to("//evil.example/x", Route.Web("//evil.example/x"))
    }

    @Test fun links() {
        assertEquals(RouteTarget.To(Route.Tour("horse-trek")), link("https://tourricon.com/tours/horse-trek"))
        assertEquals(RouteTarget.Tab(AppTab.TOURS), link("https://tourricon.com"))
        assertEquals(RouteTarget.To(Route.Booking("9")), link("https://www.tourricon.com/account/bookings?id=9"))
        for (foreign in listOf(
            "https://example.com/tours/x",
            "http://tourricon.com/tours/x",
            "https://tourricon.com.evil.example/",
            "https://tourricon.com@evil.example/",
            "https://tourricon.com:8443/",
        )) assertNull(foreign, link(foreign))
    }

    @Test fun aRouteKnowsItsPageAndItsTab() {
        assertEquals("/tours/a%20b%2Fc", Route.Tour("a b/c").webPath)
        assertEquals("/account/bookings?id=42", Route.Ticket("42").webPath)
        assertEquals("/account/bookings", Route.Article("42").webPath)
        assertEquals(AppTab.BATTLE, Route.Web("/account/xp").tab)
        assertEquals(AppTab.CHATS, Route.Web("/account/notifications").tab)
        assertEquals(AppTab.PROFILE, Route.Web("/account/reviews").tab)
        assertEquals(AppTab.TOURS, Route.Web("/about").tab)
        assertEquals(AppTab.PROFILE, Route.NotificationSettings.tab)

        // Every route reads back from its own page.
        for (route in listOf(
            Route.Tour("a b/c"), Route.Booking("1"), Route.Chat("2&3"), Route.Contest("c"),
            Route.Organizer(OrganizerPart.Reviews), Route.BookingChat("3", organizer = false),
            Route.BookingChat("3", organizer = true), Route.Notifications, Route.Xp, Route.Checkin, Route.MyClaims,
            Route.Contests, Route.ContestEntry("c", "1"), Route.MyEntries,
        )) to(route.webPath, route)
    }

    @Test fun pagesOpenInTheAppsLanguage() {
        fun url(path: String, language: String) = AppConfig.siteUrl(path, language).removePrefix("https://tourricon.com")
        assertEquals("/tours", url("/tours", "ru"))
        assertEquals("/en/tours", url("/tours", "en"))
        assertEquals("/ky", url("/", "ky"))
        assertEquals("/en/account/bookings?id=4", url("/account/bookings?id=4", "en"))
        // The organizer's cabinet is in Russian only; «/organizers/…» is not it.
        assertEquals("/organizer/tours", url("/organizer/tours", "en"))
        // So is the cabinet of a stay's owner; its form and the stays are not.
        assertEquals("/hotel-cabinet?tab=requests", url("/hotel-cabinet?tab=requests", "en"))
        assertEquals("/en/hotel-business", url("/hotel-business", "en"))
        assertEquals("/ky/hotels/yurt-son-kul", url("/hotels/yurt-son-kul", "ky"))
        assertEquals("/en/organizers/altyn", url("/organizers/altyn", "en"))
        assertEquals("/en/tours", url("/en/tours", "en"))
        // The short links of a business card have no language: /en/g is «not found».
        assertEquals("/g", url("/g", "en"))
        assertEquals("/i?from=card", url("/i?from=card", "ky"))
        assertEquals("/en/guides", url("/guides", "en"))
    }

    @Test fun onlyTelegramsStepsOfASignInStayInside() {
        fun step(url: String) = AppConfig.isSignInStep(Uri.parse(url))
        assertTrue(step("https://oauth.telegram.org/auth?bot_id=1"))
        assertTrue(step("${AppConfig.SUPABASE_URL}/functions/v1/telegram-auth/callback"))
        assertFalse(step("https://other.supabase.co/functions/v1/telegram-auth/callback"))
        assertFalse(step("${AppConfig.SUPABASE_URL}/storage/v1/object"))
        assertFalse(step("https://accounts.google.com/"))
    }
}
