import Foundation
import Testing
@testable import Tourricon

/// Which season goes on (Features/Battle/Data/BattleAPI.swift). Between the
/// seasons get_battle answers with the last one, before the first with the one
/// to come: neither is running.
@MainActor
@Suite struct SeasonTests {
    /// The answer of get_battle (supabase/migrations/20261207160000_cc_battle.sql).
    static func battle(_ status: String) throws -> Battle {
        try JSONDecoder().decode(Battle.self, from: Data("""
        {"open":true,
         "season":{"id":"s1","names":{"ru":"Осень 2026"},"starts_at":"2026-09-01T00:00:00+06:00",
           "ends_at":"2026-12-01T00:00:00+06:00","status":"\(status)"},
         "next":{"id":"s2","names":{"ru":"Зима 2027"},"starts_at":"2027-01-10T00:00:00+06:00","ends_at":"2027-03-01T00:00:00+06:00"},
         "regions":[{"code":"naryn","names":{"ru":"Нарынская область"},"points":470,"place":1,"participants":3}],
         "top":[],"me":{"joined":true,"region":"naryn","points":470,"region_place":1}}
        """.utf8))
    }

    @Test func onlyAnActiveSeasonGoesOn() throws {
        #expect(try Self.battle("active").running)
        #expect(try !Self.battle("finished").running)
        #expect(try !Self.battle("upcoming").running)
        #expect(!Battle.closed.running)
    }

    @Test func aSeasonThatHasNotBegunHasNoPlaces() throws {
        #expect(try Self.battle("active").hasPlaces)
        #expect(try Self.battle("finished").hasPlaces)
        #expect(try !Self.battle("upcoming").hasPlaces)
        #expect(!Battle(open: true).hasPlaces)
    }

    /// The points and the place are of the season that ended: beside «no season
    /// goes on» they would read as today's.
    @Test func betweenTheSeasonsAParticipantHasNoPlace() throws {
        #expect(try Self.battle("active").standing?.region_place == 1)
        #expect(try Self.battle("finished").standing == nil)
        #expect(try Self.battle("upcoming").standing == nil)
    }

    /// Until the battle is open to the person the app says nothing of experience,
    /// as the site (docs/xp.md, «Что видит путешественник»); between the seasons it does.
    @Test func experienceWaitsForTheBattle() throws {
        func home(_ battle: Battle) -> BattleHomeModel {
            BattleHomeModel(battle: battle, feed: .closed, xp: nil, catalog: nil, contest: nil, claimsOpen: true)
        }
        #expect(!home(.closed).showsExperience)
        #expect(home(try Self.battle("active")).showsExperience)
        #expect(home(try Self.battle("finished")).showsExperience)
        #expect(!BattleHomeModel().showsExperience)
    }

    @Test func theWidgetShowsOnlyARunningSeason() throws {
        #expect(HomeWidgets.season(from: try Self.battle("active"))?.region == "naryn")
        #expect(HomeWidgets.season(from: try Self.battle("finished")) == nil)
        #expect(HomeWidgets.season(from: try Self.battle("upcoming")) == nil)
    }

    /// The friend who opens it is invited; the battle's page is not there while
    /// the battle is closed, the home page always is.
    @Test func aSharedMedalInvites() {
        #expect(XpView.inviteURL(nick: "aibek") == FriendsRules.inviteURL("aibek"))
        #expect(XpView.inviteURL(nick: nil) == AppConfig.siteURL(path: "/"))
        #expect(XpView.inviteURL(nick: "") == AppConfig.siteURL(path: "/"))
    }
}
