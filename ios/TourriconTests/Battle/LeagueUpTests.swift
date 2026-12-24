import Foundation
import Testing
@testable import Tourricon

/// «Новая лига» (Features/Battle/Xp/XpMotion.swift): when the app cheers.
@Suite struct LeagueUpTests {
    private let leagues = [
        XpLeague(code: "bronze", threshold: 0, names: LangText(ru: "Бронза")),
        XpLeague(code: "silver", threshold: 500, names: LangText(ru: "Серебро")),
        XpLeague(code: "gold", threshold: 2000, names: LangText(ru: "Золото")),
    ]

    @Test func higherLeagueIsAPromotion() {
        #expect(LeagueUp.isPromotion(seen: "bronze", current: "silver", leagues: leagues))
        #expect(LeagueUp.isPromotion(seen: "bronze", current: "gold", leagues: leagues))
    }

    @Test func firstLookSameOrLowerIsNot() {
        #expect(!LeagueUp.isPromotion(seen: nil, current: "gold", leagues: leagues))
        #expect(!LeagueUp.isPromotion(seen: "silver", current: "silver", leagues: leagues))
        #expect(!LeagueUp.isPromotion(seen: "gold", current: "silver", leagues: leagues))
        #expect(!LeagueUp.isPromotion(seen: "wood", current: "silver", leagues: leagues))
    }

    @Test func cheersOncePerAccount() throws {
        let defaults = try #require(UserDefaults(suiteName: "LeagueUpTests"))
        defaults.removePersistentDomain(forName: "LeagueUpTests")
        #expect(!LeagueUp.check(account: "a", current: "bronze", leagues: leagues, defaults: defaults))
        #expect(LeagueUp.check(account: "a", current: "silver", leagues: leagues, defaults: defaults))
        #expect(!LeagueUp.check(account: "a", current: "silver", leagues: leagues, defaults: defaults))
        // Another account on the same phone starts from its own first look.
        #expect(!LeagueUp.check(account: "b", current: "gold", leagues: leagues, defaults: defaults))
    }

    private func experience(_ events: String?) throws -> MyXp {
        let more = events.map { ", \"unseen_events\": [\($0)]" } ?? ""
        let json = """
        {"total": 600, "league": "silver", "threshold": 500, "next_league": "gold", "next_threshold": 2000, "achievements": []\(more)}
        """
        return try JSONDecoder().decode(MyXp.self, from: Data(json.utf8))
    }

    /// One congratulation for the site and the app: whoever is first marks the event as seen (mark_xp_events_seen).
    @Test func theSiteAndTheAppCheerOnceTogether() throws {
        let xp = try experience(#"{"id": 7, "kind": "league_up"}, {"id": 8, "kind": "achievement_unlocked"}, {"id": 9, "kind": "league_down"}"#)
        #expect(LeagueUp.isNew(xp))
        // The achievement is still the site's to say.
        #expect(LeagueUp.seen(xp) == [7, 9])
        // The site has said it already.
        #expect(!LeagueUp.isNew(try experience("")))
        // A server that names no events: by the league alone, as before.
        #expect(LeagueUp.isNew(try experience(nil)))
        #expect(LeagueUp.seen(try experience(nil)).isEmpty)
    }

    @Test func withoutTheCatalogNothingIsForgotten() throws {
        let defaults = try #require(UserDefaults(suiteName: "LeagueUpTests2"))
        defaults.removePersistentDomain(forName: "LeagueUpTests2")
        _ = LeagueUp.check(account: "a", current: "bronze", leagues: leagues, defaults: defaults)
        #expect(!LeagueUp.check(account: "a", current: "silver", leagues: [], defaults: defaults))
        #expect(LeagueUp.check(account: "a", current: "silver", leagues: leagues, defaults: defaults))
    }
}
