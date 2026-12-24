import Foundation
import Observation

/// The five tabs of the app (docs/ios-native-plan.md, «Пять вкладок»).
enum AppTab: String, CaseIterable, Hashable, Identifiable {
    case tours, battle, hike, chats, profile

    var id: String { rawValue }

    /// The page of the site this tab stands for.
    var rootPath: String {
        switch self {
        case .tours: "/tours"
        case .battle: "/battle"
        case .hike: "/account/bookings"
        case .chats: "/account/messages"
        case .profile: "/account"
        }
    }

    /// A key of Localizable.strings.
    var titleKey: String { "tab.\(rawValue)" }

    var symbol: String {
        switch self {
        case .tours: "map"
        case .battle: "trophy"
        case .hike: "figure.hiking"
        case .chats: "bubble.left.and.bubble.right"
        case .profile: "person.crop.circle"
        }
    }
}

/// A part of the organizer's cabinet (the site's /organizer/…).
enum OrganizerRoute: Hashable {
    case dashboard, tours, bookings, reviews, messages, profile
    case tour(id: String)

    var path: String {
        switch self {
        case .dashboard: "/organizer"
        case .tours: "/organizer/tours"
        case .bookings: "/organizer/bookings"
        case .reviews: "/organizer/reviews"
        case .messages: "/organizer/messages"
        case .profile: "/organizer/profile"
        case .tour(let id): "/organizer/tours/\(id)"
        }
    }
}

/// A part of the person's own account (docs/ios-profile.md). The site keeps
/// most of them as sections of one page.
enum AccountRoute: Hashable, CaseIterable {
    case bookings, reviews, friends, blocked, details, settings, password, privacy, messengers, deletion

    var path: String {
        switch self {
        // Bare, this address is the tab «В походе»: it does not read back to this route.
        case .bookings: "/account/bookings"
        case .reviews: "/account/reviews"
        case .friends: "/account/friends"
        case .blocked: "/account/friends?tab=blocked"
        case .details: "/account/profile"
        case .settings: "/account/settings"
        case .password: "/account/profile#password"
        // The site has a sheet for it on the public profile, not a page.
        case .privacy: "/account/settings"
        case .messengers: "/account/profile#telegram"
        case .deletion: "/account/profile#delete-account"
        }
    }
}

/// Every place in the app one section can send a person to. A section never
/// shows another section's view itself: it asks the navigator for a route
/// (docs/ios-native-plan.md, rule 5).
enum Route: Hashable {
    case tour(slug: String)
    case booking(id: String)
    /// The ticket of a confirmed booking: Apple Wallet and the tour-day Live
    /// Activity (docs/ios-wallet.md).
    case ticket(bookingID: String)
    case chat(id: String)
    /// The chat of a booking (docs/booking-chat.md); `organizer`: the side of
    /// the tour's organizer, whose bookings live in the cabinet.
    case bookingChat(id: String, organizer: Bool)
    /// The feed of notifications (the site's bell).
    case notifications
    /// Which notifications come to this iPhone (docs/push.md, «Приложение iOS»).
    case notificationSettings
    case contest(slug: String)
    case organizer(OrganizerRoute)
    case account(AccountRoute)
    /// «Паспорт путешественника» (docs/ios-passport.md): the app's own screen;
    /// the site has none, its nearest page is «Опыт и награды».
    case passport
    /// «Какой вы путешественник?» (docs/ios-quiz.md).
    case quiz
    /// A page of the site that has no screen of its own yet: path, query and
    /// fragment, without the language prefix.
    case web(path: String)

    /// The site's page of this route: what WebScreen shows until the route has
    /// a screen of its own, and what a shared link carries.
    var webPath: String {
        switch self {
        case .tour(let slug): "/tours/\(Route.escaped(slug))"
        case .booking(let id): "/account/bookings?id=\(Route.escaped(id))"
        // The site has no ticket page: the booking's own. No address reads back to this route.
        case .ticket(let id): "/account/bookings?id=\(Route.escaped(id))"
        case .chat(let id): "/account/messages?with=\(Route.escaped(id))"
        case .bookingChat(let id, let organizer):
            "\(organizer ? "/organizer" : "/account")/bookings?chat=\(Route.escaped(id))"
        case .notifications: "/account/notifications"
        // The site keeps them among the settings; no address reads back to this route.
        case .notificationSettings: "/account/settings"
        case .contest(let slug): "/contests/\(Route.escaped(slug))"
        case .organizer(let part): part.path
        case .account(let part): part.path
        case .passport: "/account/xp"
        case .quiz: "/quiz"
        case .web(let path): path
        }
    }

    /// The tab a route opens in.
    var tab: AppTab {
        switch self {
        case .tour, .quiz: return .tours
        case .contest: return .battle
        case .chat, .bookingChat, .notifications: return .chats
        case .booking, .ticket, .organizer, .account, .notificationSettings, .passport: return .profile
        case .web(let path):
            let page = String(path.prefix { $0 != "?" && $0 != "#" })
            func under(_ prefixes: String...) -> Bool {
                prefixes.contains { page == $0 || page.hasPrefix($0 + "/") }
            }
            if under("/battle", "/contests", "/account/xp", "/account/contests") { return .battle }
            if under("/account/messages", "/account/notifications") { return .chats }
            if under("/account", "/organizer", "/u", "/login", "/register") { return .profile }
            return .tours
        }
    }

    private static func escaped(_ part: String) -> String {
        var allowed = CharacterSet.urlPathAllowed
        allowed.remove(charactersIn: "/?#&=+")
        return part.addingPercentEncoding(withAllowedCharacters: allowed) ?? part
    }
}

// MARK: - Reading an address of the site

/// What an address of the site means in the app: a tab's own page, or a route
/// inside a tab.
enum RouteTarget: Equatable {
    case tab(AppTab)
    case route(Route)
}

enum RouteParser {
    /// "/en/tours/x" → ("en", "/tours/x"); a path without a prefix is Russian.
    static func stripLanguage(_ path: String) -> (language: String, path: String) {
        for language in ["en", "ky"] {
            let prefix = "/" + language
            if path == prefix { return (language, "/") }
            if path.hasPrefix(prefix + "/") { return (language, String(path.dropFirst(prefix.count))) }
        }
        return ("ru", path)
    }

    /// A path of the site, with or without a query: «/tours/horse-trek»,
    /// «/en/account/bookings?id=…».
    static func parse(path raw: String) -> RouteTarget {
        guard let parts = URLComponents(string: raw.hasPrefix("/") ? raw : "/" + raw) else {
            return .route(.web(path: raw))
        }
        var path = stripLanguage(parts.path).path
        if path.count > 1, path.hasSuffix("/") { path.removeLast() }
        let query = parts.queryItems ?? []
        func value(_ name: String) -> String? {
            query.first { $0.name == name }?.value.flatMap { $0.isEmpty ? nil : $0 }
        }
        let segments = path.split(separator: "/").map(String.init)

        let first = segments.first, second = segments.dropFirst().first
        switch (segments.count, first, second) {
        case (2, "tours", let slug?):
            // «Освободилось место» and «Что взять»: the form with that departure and the
            // packing list are on the tour's page of the site; the route has no place for them.
            if value("departure") == nil, value("pack") == nil { return .route(.tour(slug: slug)) }
        case (2, "contests", let slug?):
            return .route(.contest(slug: slug))
        case (2, "account", "bookings"):
            if let id = value("chat") { return .route(.bookingChat(id: id, organizer: false)) }
            if let id = value("id") { return .route(.booking(id: id)) }
        case (2, "account", "notifications"):
            if query.isEmpty, parts.fragment == nil { return .route(.notifications) }
        case (2, "account", "messages"):
            if let id = value("with") { return .route(.chat(id: id)) }
        case (2, "account", "reviews"):
            return .route(.account(.reviews))
        case (2, "account", "friends"):
            // Which of its two parts to show, the screen chooses by what waits there.
            return .route(.account(value("tab") == "blocked" ? .blocked : .friends))
        case (2, "account", "settings"):
            return .route(.account(.settings))
        case (2, "account", "complete"):
            return .route(.account(.details))
        case (2, "account", "profile"):
            switch parts.fragment {
            case "password": return .route(.account(.password))
            case "telegram": return .route(.account(.messengers))
            case "delete-account": return .route(.account(.deletion))
            case "push": return .route(.notificationSettings)
            // Notifications about XP are kept on the site's page.
            case "xp-notify": break
            default: return .route(.account(.details))
            }
        case (1, "quiz", _):
            return .route(.quiz)
        case (1, "organizer", _):
            return .route(.organizer(.dashboard))
        case (2, "organizer", "tours"):
            return .route(.organizer(.tours))
        case (2, "organizer", "bookings"):
            if let id = value("chat") { return .route(.bookingChat(id: id, organizer: true)) }
            // One request: the site's cabinet opens it, as from its notification (PushRoutes).
            if value("id") == nil { return .route(.organizer(.bookings)) }
        case (2, "organizer", "reviews"):
            return .route(.organizer(.reviews))
        case (2, "organizer", "messages"):
            return .route(.organizer(.messages))
        case (2, "organizer", "profile"):
            return .route(.organizer(.profile))
        case (3, "organizer", "tours") where segments[2] != "new":
            return .route(.organizer(.tour(id: segments[2])))
        default:
            break
        }

        // A tab's own page, opened as it is: no screen on top of the tab.
        let plain = query.allSatisfy { $0.name == "source" } && parts.fragment == nil
        if plain {
            if path == "/" { return .tab(.tours) }
            if let tab = AppTab.allCases.first(where: { $0.rootPath == path }) { return .tab(tab) }
        }

        var rest = path
        if let query = parts.percentEncodedQuery, !query.isEmpty { rest += "?" + query }
        if let fragment = parts.percentEncodedFragment, !fragment.isEmpty { rest += "#" + fragment }
        return .route(.web(path: rest))
    }

    /// A link the system handed to the app. Nil: not a page of the site.
    static func parse(url: URL, isSite: (URL) -> Bool = AppConfig.isSite) -> RouteTarget? {
        guard isSite(url), let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        var path = parts.percentEncodedPath.isEmpty ? "/" : parts.percentEncodedPath
        if let query = parts.percentEncodedQuery, !query.isEmpty { path += "?" + query }
        if let fragment = parts.percentEncodedFragment, !fragment.isEmpty { path += "#" + fragment }
        return parse(path: path)
    }
}

// MARK: - The navigator

/// Where the app is: the chosen tab and what is open on top of each tab.
/// Sections move people around only through it:
///
///     @Environment(Navigator.self) private var navigator
///     navigator.open(.tour(slug: "horse-trek"))
@MainActor
@Observable
final class Navigator {
    var selectedTab: AppTab = .tours
    var paths: [AppTab: [Route]] = [:]
    /// Grows when the person taps the tab they are on: a tab's own page
    /// returns to its start (WebScreen listens).
    private(set) var reselected: [AppTab: Int] = [:]

    /// The number on a tab's icon (unread messages on «Чаты»); the section sets it.
    private(set) var badges: [AppTab: Int] = [:]

    func setBadge(_ count: Int, for tab: AppTab) {
        let count = max(0, count)
        if (badges[tab] ?? 0) != count { badges[tab] = count }
    }

    /// What another screen asks «Туры» to show.
    enum ToursWish: Equatable {
        case map
        /// The tours of one kind, by its id; nil: all of them.
        case category(String?)
    }

    /// The tab takes the wish when it sees it.
    var toursWish: ToursWish?

    func showTours(_ wish: ToursWish) {
        toursWish = wish
        show(.tours)
    }

    @ObservationIgnored private var lastOpened: (url: URL, at: Date)?

    func path(of tab: AppTab) -> [Route] { paths[tab] ?? [] }

    /// Opens a route in its tab, on top of what is open there.
    func open(_ route: Route) {
        selectedTab = route.tab
        paths[route.tab, default: []].append(route)
    }

    /// Shows a tab's own page.
    func show(_ tab: AppTab) {
        selectedTab = tab
        paths[tab] = []
    }

    /// Closes the top screen of the current tab. False: nothing was open.
    @discardableResult
    func back() -> Bool {
        guard !(paths[selectedTab] ?? []).isEmpty else { return false }
        paths[selectedTab]?.removeLast()
        return true
    }

    /// The tab bar: a tap on the current tab returns it to its start.
    func select(_ tab: AppTab) {
        if tab == selectedTab {
            paths[tab] = []
            reselected[tab, default: 0] += 1
        } else {
            selectedTab = tab
        }
    }

    func reselectCount(_ tab: AppTab) -> Int { reselected[tab] ?? 0 }

    /// A https://tourricon.com/… link from a letter or a messenger (universal link).
    func open(url: URL) {
        // SwiftUI may deliver one link twice (onOpenURL and the user activity).
        if let last = lastOpened, last.url == url, Date().timeIntervalSince(last.at) < 2 { return }
        lastOpened = (url, Date())
        switch RouteParser.parse(url: url) {
        case .tab(let tab): show(tab)
        case .route(let route): open(route)
        case nil: break
        }
    }
}
