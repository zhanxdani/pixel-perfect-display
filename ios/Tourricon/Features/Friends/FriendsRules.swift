import Foundation
import SwiftUI

enum FriendAction: Hashable, Sendable {
    case send, accept, decline, cancel, remove, block, unblock
}

/// The person's friends and requests: what is known and how an action changes it.
struct FriendBook: Equatable, Sendable {
    var incoming: [FriendPerson] = []
    var outgoing: [FriendPerson] = []
    var friends: [FriendPerson] = []
    var suggestions: [FriendPerson] = []

    enum Relation: Equatable { case friend, sent, received, none }

    /// The lists are whole, so they say it better than an earlier search did.
    func relation(of person: FriendPerson) -> Relation {
        if friends.contains(where: { $0.id == person.id }) { return .friend }
        if incoming.contains(where: { $0.id == person.id }) { return .received }
        if outgoing.contains(where: { $0.id == person.id }) { return .sent }
        return .none
    }

    /// Nobody yet and nobody asked: the invitation goes first.
    var isLonely: Bool { incoming.isEmpty && outgoing.isEmpty && friends.isEmpty && suggestions.isEmpty }

    /// What the lists look like after an action the server has agreed to; the
    /// whole of them is read again right after.
    mutating func apply(_ action: FriendAction, status: String?, to person: FriendPerson) {
        let isFriend = action == .accept || (action == .send && status == "accepted")
        for list in [\FriendBook.incoming, \.outgoing, \.friends, \.suggestions] {
            self[keyPath: list].removeAll { $0.id == person.id }
        }
        if isFriend {
            friends.append(person)
            friends.sort { $0.displayName.localizedCaseInsensitiveCompare($1.displayName) == .orderedAscending }
        } else if action == .send {
            outgoing.insert(person, at: 0)
        }
    }
}

enum FriendsTab: String, CaseIterable, Hashable {
    case feed, friends
}

enum FriendsRules {
    /// Requests waiting or nobody yet: «Друзья» first, otherwise the feed
    /// (FriendsPage.tsx). Chosen once: the last request accepted does not move the page.
    static func firstTab(friends: Int, requests: Int) -> FriendsTab {
        friends == 0 || requests > 0 ? .friends : .feed
    }

    /// «@Айгуль » → «Айгуль»; nil: too short to search by.
    static func term(_ typed: String) -> String? {
        var term = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if term.hasPrefix("@") { term.removeFirst() }
        return term.count >= 2 ? term : nil
    }

    static func profilePath(_ username: String) -> String {
        "/u/" + (username.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? username)
    }

    /// The link that invites: whoever signs up by it is asked «Добавить в друзья?».
    static func inviteURL(_ username: String) -> URL { AppConfig.siteURL(path: profilePath(username) + "?ref=1") }

    /// «общих друзей: 3», or the nickname when the person hides their friends.
    static func requestLine(_ person: FriendPerson) -> String? {
        if let mutual = person.mutual, mutual > 0 { return FriendsText.s("mutual", ["n": String(mutual)]) }
        return nick(person)
    }

    static func friendLine(_ person: FriendPerson) -> String? {
        joined([nick(person), person.city])
    }

    static func suggestionLine(_ person: FriendPerson) -> String? {
        joined([person.tour?.title, FriendsText.month(person.month)])
    }

    static func joined(_ parts: [String?]) -> String? {
        let line = parts.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
        return line.isEmpty ? nil : line
    }

    private static func nick(_ person: FriendPerson) -> String? {
        person.username.flatMap { $0.isEmpty ? nil : "@" + $0 }
    }

    /// The sentence of an event; nil: a kind added to the site after this
    /// build, or one without what it is about.
    static func sentence(_ event: FriendEvent) -> AttributedString? {
        let name = event.actor.shortName
        switch event.kind {
        case "completed", "trip", "review":
            guard let tour = event.tour?.title else { return nil }
            return FriendsText.rich("feed.\(event.kind)", ["name": name, "tour": tour])
        case "wish":
            let tours = event.tours ?? []
            guard let first = tours.first else { return nil }
            let count = event.count ?? tours.count
            if count == 1 { return FriendsText.rich("feed.wishOne", ["name": name, "tour": first.title ?? ""]) }
            return FriendsText.rich("feed.wishMany", ["name": name, "count": FriendsText.tours(count)])
        case "friends":
            guard let other = event.other else { return nil }
            return FriendsText.rich("feed.friends", ["a": name, "b": other.shortName])
        default:
            return nil
        }
    }
}

/// The words of «Друзья»: Friends.strings.
enum FriendsText {
    static let table = "Friends"

    static func s(_ key: String, _ values: [String: String] = [:]) -> String {
        ChatsText.fill(Bundle.main.localizedString(forKey: key, value: nil, table: table), values)
    }

    /// A sentence whose names and titles stand out from it.
    static func rich(_ key: String, _ values: [String: String]) -> AttributedString {
        var out = AttributedString()
        var rest = Substring(s(key))
        while let open = rest.firstIndex(of: "{"), let close = rest[open...].firstIndex(of: "}") {
            out += AttributedString(String(rest[..<open]))
            let blank = String(rest[rest.index(after: open)..<close])
            var part = AttributedString(values[blank] ?? "")
            part.inlinePresentationIntent = .stronglyEmphasized
            part.foregroundColor = .primary
            out += part
            rest = rest[rest.index(after: close)...]
        }
        return out + AttributedString(String(rest))
    }

    /// «2 тура» in «Нурлан хочет на 2 тура».
    static func tours(_ n: Int) -> String {
        s("feed.tours.\(PluralForm.of(n, language: AppConfig.language).rawValue)", ["n": String(n)])
    }

    /// «август 2026» from yyyy-MM (monthLabel on the site).
    static func month(_ text: String?) -> String? {
        let parts = (text ?? "").split(separator: "-").compactMap { Int($0) }
        guard parts.count >= 2, (1...12).contains(parts[1]) else { return nil }
        return s("month", ["month": s("month.\(parts[1])"), "year": String(parts[0])])
    }

    /// The words for a refusal of the database, by its code or its hint.
    static func failure(_ error: Error) -> String {
        for code in ToursFailure.codes(error) {
            let key = "error.\(code)"
            let text = s(key)
            if text != key { return text }
        }
        return AccountText.failure(error)
    }
}
