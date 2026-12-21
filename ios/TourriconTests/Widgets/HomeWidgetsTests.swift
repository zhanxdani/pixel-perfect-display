import Foundation
import Testing
@testable import Tourricon

/// The home-screen widgets (docs/ios-widgets.md): what the app hands them and
/// how they count the days.
@MainActor
@Suite struct HomeWidgetsTests {
    private static func at(_ text: String) -> Date {
        ISO8601DateFormatter().date(from: text)!
    }

    private func trip(day: String, meeting: String?, end: String?) -> HomeWidgetData.Trip {
        .init(bookingID: "b1", title: "Ала-Куль", place: "Бишкек", day: Self.at(day),
              meetingAt: meeting.map(Self.at), endsAt: end.map(Self.at))
    }

    // MARK: The trip

    @Test func countsDaysByBishkeksCalendar() {
        // The tour's day starts at midnight in Bishkek (18:00 UTC the day before).
        let ala = trip(day: "2026-12-24T18:00:00Z", meeting: "2026-12-25T01:30:00Z", end: "2026-12-25T11:30:00Z")
        // 23:30 in Bishkek on the 23rd: two days left.
        #expect(ala.moment(at: Self.at("2026-12-23T17:30:00Z")) == .inDays(2))
        // 00:30 in Bishkek on the 24th: tomorrow.
        #expect(ala.moment(at: Self.at("2026-12-23T18:30:00Z")) == .inDays(1))
        #expect(ala.moment(at: Self.at("2026-12-24T19:00:00Z")) == .meetingAt(Self.at("2026-12-25T01:30:00Z")))
        #expect(ala.moment(at: Self.at("2026-12-25T02:00:00Z")) == .onTour)
        #expect(ala.moment(at: Self.at("2026-12-25T11:30:00Z")) == .over)
    }

    @Test func aDayWithoutAnHourIsTodayUntilMidnight() {
        let day = trip(day: "2026-12-24T18:00:00Z", meeting: nil, end: nil)
        #expect(day.moment(at: Self.at("2026-12-25T06:00:00Z")) == .today)
        #expect(day.moment(at: Self.at("2026-12-25T18:00:00Z")) == .over)
    }

    @Test func theWidgetTakesTheFirstTripThatIsNotOver() {
        let now = Date.now
        let past = WalletTicket.sample(meetingIn: -24 * 60, now: now)
        var next = WalletTicket.sample(meetingIn: 3 * 24 * 60, now: now)
        next.booking_id = "next"
        #expect(HomeWidgets.trip(from: [next, past], now: now)?.bookingID == "next")
        #expect(HomeWidgets.trip(from: [past], now: now) == nil)
    }

    // MARK: The season

    @Test func theSeasonTellsTheRegionsPlaceNotThePersons() throws {
        // In the sample the person is 14th inside Chüy, and Chüy is 2nd.
        let season = try #require(HomeWidgets.season(from: BattleSamples.battle))
        #expect(season.region == "chui")
        #expect(season.place == 2)
        #expect(season.points == 17_050)
        #expect(season.leaders.map(\.code) == ["issyk_kul", "chui", "bishkek"])
        #expect(season.regionsCount == 9)
    }

    @Test func noSeasonNoCard() {
        #expect(HomeWidgets.season(from: .closed) == nil)
        var battle = BattleSamples.battle
        battle.me = BattleMe(joined: false, region: nil, banned_until: nil, points: nil, region_place: nil,
                             has_nick: nil, left_region: nil)
        let season = HomeWidgets.season(from: battle)
        #expect(season?.region == nil)
        #expect(season?.leaders.first?.code == "issyk_kul")
    }

    @Test func seasonDaysAsTheBattleTabCountsThem() {
        let season = HomeWidgetData.Season(name: "", endsAt: Self.at("2027-03-01T00:00:00+06:00"), region: nil,
                                           regionName: nil, place: nil, points: nil, regionsCount: 9, leaders: [])
        #expect(season.daysLeft(at: Self.at("2027-02-27T12:00:00+06:00")) == 1)
        #expect(season.daysLeft(at: Self.at("2027-02-28T23:00:00+06:00")) == 0)
    }

    // MARK: Words and keeping

    @Test func russianNumbersTakeTheirForm() {
        #expect([1, 2, 5, 11, 21, 22, 25].map { WidgetPlural.form($0, language: "ru") }
            == ["one", "few", "many", "many", "one", "few", "many"])
        #expect(WidgetPlural.form(1, language: "en") == "one")
        #expect(WidgetPlural.form(3, language: "en") == "many")
    }

    @Test func theWidgetsAreRedrawnOnlyWhenSomethingChanged() throws {
        let defaults = try #require(UserDefaults(suiteName: "HomeWidgetsTests"))
        defaults.removePersistentDomain(forName: "HomeWidgetsTests")
        let data = HomeWidgetData.signedOut(language: "ru")
        #expect(HomeWidgetStore.write(data, to: defaults))
        #expect(!HomeWidgetStore.write(data, to: defaults))
        #expect(HomeWidgetStore.read(from: defaults) == data)
    }

    @Test func redrawsAtMidnightsAndTheMeeting() {
        let now = Self.at("2026-12-23T10:00:00Z")
        let meeting = Self.at("2026-12-25T01:30:00Z")
        let moments = WidgetDays.redraws(from: now, until: Self.at("2026-12-24T18:00:00Z"), extra: [meeting])
        #expect(moments.first == now)
        #expect(moments.contains(Self.at("2026-12-23T18:00:00Z")))
        #expect(moments.contains(Self.at("2026-12-24T18:00:00Z")))
        #expect(moments.contains(meeting))
        #expect(moments == moments.sorted())
    }
}
