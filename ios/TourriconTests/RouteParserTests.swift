import Foundation
import Testing
@testable import Tourricon

/// What an address of the site means in the app (App/Routes.swift).
@Suite struct RouteParserTests {
    private func parse(_ path: String) -> RouteTarget { RouteParser.parse(path: path) }

    @Test func tabPages() {
        #expect(parse("/") == .tab(.tours))
        #expect(parse("/tours") == .tab(.tours))
        #expect(parse("/tours/") == .tab(.tours))
        #expect(parse("/battle") == .tab(.battle))
        #expect(parse("/account/bookings") == .tab(.hike))
        #expect(parse("/account/messages") == .tab(.chats))
        #expect(parse("/account") == .tab(.profile))
        // The start address of the old shell.
        #expect(parse("/?source=ios") == .tab(.tours))
    }

    @Test func languagePrefixIsDropped() {
        #expect(parse("/en") == .tab(.tours))
        #expect(parse("/ky/tours") == .tab(.tours))
        #expect(parse("/en/tours/horse-trek") == .route(.tour(slug: "horse-trek")))
        #expect(parse("/ky/contests/best-photo") == .route(.contest(slug: "best-photo")))
        // Not a prefix: a page whose name only starts like one.
        #expect(parse("/enjoy") == .route(.web(path: "/enjoy")))
    }

    @Test func routesOfSections() {
        #expect(parse("/tours/horse-trek") == .route(.tour(slug: "horse-trek")))
        #expect(parse("/tours/horse-trek/") == .route(.tour(slug: "horse-trek")))
        #expect(parse("/contests/best-photo") == .route(.contest(slug: "best-photo")))
        #expect(parse("/account/bookings?id=42") == .route(.booking(id: "42")))
        #expect(parse("/account/messages?with=abc") == .route(.chat(id: "abc")))
        #expect(parse("/account/bookings?chat=42") == .route(.bookingChat(id: "42", organizer: false)))
        #expect(parse("/organizer/bookings?chat=42") == .route(.bookingChat(id: "42", organizer: true)))
        #expect(parse("/en/account/notifications") == .route(.notifications))
        #expect(parse("/ky/quiz?utm_source=story") == .route(.quiz))
        #expect(Route.quiz.tab == .tours)
        #expect(parse("/organizer") == .route(.organizer(.dashboard)))
        #expect(parse("/organizer/tours") == .route(.organizer(.tours)))
        #expect(parse("/organizer/bookings") == .route(.organizer(.bookings)))
        #expect(parse("/organizer/tours/7f3a") == .route(.organizer(.tour(id: "7f3a"))))
    }

    /// The addresses of the bot and the letters (urls in supabase/functions/telegram-notify/templates.ts):
    /// the same screen as a notification about the same thing opens (PushRoutes).
    @Test func aLinkKeepsWhatItIsAbout() {
        // «Освободилось место»: the form with that departure is on the tour's page of the site.
        #expect(parse("/ky/tours/horse-trek?departure=d1") == .route(.web(path: "/tours/horse-trek?departure=d1")))
        // «Что взять»: the ram opens the list there.
        #expect(parse("/en/tours/horse-trek?pack=1") == .route(.web(path: "/tours/horse-trek?pack=1")))
        // One request of the cabinet.
        #expect(parse("/organizer/bookings?id=42") == .route(.web(path: "/organizer/bookings?id=42")))
        // Marks of a mailing change nothing.
        #expect(parse("/tours/horse-trek?utm_source=mail") == .route(.tour(slug: "horse-trek")))
    }

    /// The person's own account: the site keeps most of it on one page, by its sections.
    @Test func partsOfTheAccount() {
        #expect(parse("/account/profile") == .route(.account(.details)))
        #expect(parse("/ky/account/profile#info") == .route(.account(.details)))
        #expect(parse("/account/complete?from=booking") == .route(.account(.details)))
        #expect(parse("/account/profile#password") == .route(.account(.password)))
        #expect(parse("/account/profile#telegram") == .route(.account(.messengers)))
        #expect(parse("/account/profile#delete-account") == .route(.account(.deletion)))
        #expect(parse("/account/profile#push") == .route(.notificationSettings))
        #expect(parse("/account/reviews") == .route(.account(.reviews)))
        #expect(parse("/en/account/settings") == .route(.account(.settings)))
        #expect(parse("/account/friends?tab=friends") == .route(.account(.friends)))
        #expect(parse("/ky/account/friends?tab=feed") == .route(.account(.friends)))
        #expect(parse("/account/friends?tab=blocked") == .route(.account(.blocked)))
        for part in AccountRoute.allCases {
            #expect(Route.account(part).tab == .profile)
            // Two of them have no page of their own on the site.
            if part != .bookings, part != .privacy { #expect(parse(part.path) == .route(.account(part))) }
        }
    }

    @Test func everythingElseIsAPageOfTheSite() {
        #expect(parse("/contests/best-photo/submit") == .route(.web(path: "/contests/best-photo/submit")))
        #expect(parse("/organizer/tours/new") == .route(.web(path: "/organizer/tours/new")))
        // A tab's page with something to show on it is not the bare tab.
        #expect(parse("/account/bookings?tab=gear") == .route(.web(path: "/account/bookings?tab=gear")))
        #expect(parse("/tours?region=naryn") == .route(.web(path: "/tours?region=naryn")))
        #expect(parse("/account/profile#xp-notify") == .route(.web(path: "/account/profile#xp-notify")))
        // The prefix is dropped from a page of the site too: WebScreen adds the phone's language.
        #expect(parse("/en/about") == .route(.web(path: "/about")))
    }

    @Test func links() {
        let site: (URL) -> Bool = { $0.host == "tourricon.com" }
        #expect(RouteParser.parse(url: URL(string: "https://tourricon.com/tours/horse-trek")!, isSite: site)
            == .route(.tour(slug: "horse-trek")))
        #expect(RouteParser.parse(url: URL(string: "https://tourricon.com")!, isSite: site) == .tab(.tours))
        #expect(RouteParser.parse(url: URL(string: "https://tourricon.com/account/bookings?id=9")!, isSite: site)
            == .route(.booking(id: "9")))
        #expect(RouteParser.parse(url: URL(string: "https://example.com/tours/x")!, isSite: site) == nil)
    }

    @Test func aRouteKnowsItsPageAndItsTab() {
        #expect(Route.tour(slug: "horse-trek").webPath == "/tours/horse-trek")
        #expect(Route.booking(id: "42").webPath == "/account/bookings?id=42")
        // The ticket has no page of its own on the site: the booking's.
        #expect(Route.ticket(bookingID: "42").webPath == "/account/bookings?id=42")
        #expect(Route.chat(id: "abc").webPath == "/account/messages?with=abc")
        #expect(Route.organizer(.bookings).webPath == "/organizer/bookings")
        #expect(Route.tour(slug: "a b/c").webPath == "/tours/a%20b%2Fc")

        #expect(Route.tour(slug: "x").tab == .tours)
        #expect(Route.contest(slug: "x").tab == .battle)
        #expect(Route.chat(id: "x").tab == .chats)
        #expect(Route.booking(id: "x").tab == .profile)
        #expect(Route.ticket(bookingID: "x").tab == .profile)
        #expect(Route.bookingChat(id: "x", organizer: true).tab == .chats)
        #expect(Route.notifications.tab == .chats)
        // Opened from the profile, so it stays there.
        #expect(Route.notificationSettings.tab == .profile)
        #expect(Route.web(path: "/account/xp").tab == .battle)
        #expect(Route.web(path: "/account/notifications").tab == .chats)
        #expect(Route.web(path: "/account/reviews").tab == .profile)
        #expect(Route.web(path: "/about").tab == .tours)

        // Every route reads back from its own page.
        let routes: [Route] = [
            .tour(slug: "t"), .booking(id: "1"), .chat(id: "2"), .contest(slug: "c"), .organizer(.reviews),
            .bookingChat(id: "3", organizer: false), .bookingChat(id: "3", organizer: true), .notifications,
        ]
        for route in routes {
            #expect(parse(route.webPath) == .route(route))
        }
    }

    @Test func pagesOpenInThePhonesLanguage() {
        #expect(AppConfig.siteURL(path: "/tours", language: "ru").path == "/tours")
        #expect(AppConfig.siteURL(path: "/tours", language: "en").path == "/en/tours")
        #expect(AppConfig.siteURL(path: "/", language: "ky").path == "/ky")
        #expect(AppConfig.siteURL(path: "/account/bookings?id=4", language: "en").absoluteString.hasSuffix("/en/account/bookings?id=4"))
        // The short links of a business card have no language: /en/g is «not found».
        #expect(AppConfig.siteURL(path: "/g", language: "en").path == "/g")
        #expect(AppConfig.siteURL(path: "/i?from=card", language: "ky").path == "/i")
        #expect(AppConfig.siteURL(path: "/guides", language: "en").path == "/en/guides")
        // The organizer's cabinet is in Russian only; «/organizers/…» is not it.
        #expect(AppConfig.siteURL(path: "/organizer/tours", language: "en").path == "/organizer/tours")
        // So is the cabinet of a stay's owner; its form and the stays are not.
        #expect(AppConfig.siteURL(path: "/hotel-cabinet?tab=requests", language: "en").path == "/hotel-cabinet")
        #expect(AppConfig.siteURL(path: "/hotel-business", language: "en").path == "/en/hotel-business")
        #expect(AppConfig.siteURL(path: "/hotels/yurt-son-kul", language: "ky").path == "/ky/hotels/yurt-son-kul")
        #expect(AppConfig.siteURL(path: "/organizers/altyn", language: "en").path == "/en/organizers/altyn")
        #expect(AppConfig.siteURL(path: "/en/tours", language: "en").path == "/en/tours")
    }
}

/// The navigator: tabs and what is open on top of them.
@MainActor
@Suite struct NavigatorTests {
    @Test func aRouteOpensInItsTab() {
        let navigator = Navigator()
        navigator.open(.chat(id: "1"))
        #expect(navigator.selectedTab == .chats)
        #expect(navigator.path(of: .chats) == [.chat(id: "1")])
        #expect(navigator.back())
        #expect(navigator.path(of: .chats).isEmpty)
        #expect(!navigator.back())
    }

    @Test func aTapOnTheCurrentTabReturnsItToItsStart() {
        let navigator = Navigator()
        navigator.open(.tour(slug: "a"))
        navigator.select(.profile)
        #expect(navigator.path(of: .tours) == [.tour(slug: "a")])
        navigator.select(.tours)
        #expect(navigator.path(of: .tours) == [.tour(slug: "a")])
        navigator.select(.tours)
        #expect(navigator.path(of: .tours).isEmpty)
        #expect(navigator.reselectCount(.tours) == 1)
    }

    @Test func aTabCarriesItsBadge() {
        let navigator = Navigator()
        navigator.setBadge(3, for: .chats)
        #expect(navigator.badges[.chats] == 3)
        navigator.setBadge(-1, for: .chats)
        #expect(navigator.badges[.chats] == 0)
    }
}
