import Foundation
import QuartzCore
import Testing
import UIKit
@testable import Tourricon

/// Stage 4b (docs/ios-living-look.md): the mountains' hour and weather, the
/// new stamps and the turning medal.
@Suite struct MountainMomentTests {
    private let rise = Date(timeIntervalSince1970: 1_000_000)
    private var set: Date { rise.addingTimeInterval(9 * 3600) }

    private func hour(_ hoursAfterSunrise: Double) -> Double {
        MountainMoment.hour(at: rise.addingTimeInterval(hoursAfterSunrise * 3600), sunrise: rise, sunset: set)
    }

    @Test func theDayIsStretchedOverTheDrawing() {
        #expect(abs(hour(0) - MountainMoment.dawn) < 0.001)
        #expect(abs(hour(4.5) - 12.7) < 0.001)
        #expect(abs(hour(9) - MountainMoment.dusk) < 0.001)
    }

    @Test func theNightGoesOverMidnight() {
        // 15 hours of night over 11: a third of it is still the evening.
        #expect(hour(10) > MountainMoment.dusk)
        #expect(hour(23.9) < MountainMoment.dawn)
        // Two hours before sunrise is the same whichever day's sunrise is asked.
        #expect(abs(hour(-2) - hour(22)) < 0.001)
        for step in stride(from: -15.0, through: 24, by: 0.5) { #expect((0..<24).contains(hour(step))) }
    }

    @Test func theWeatherByAppleSymbol() {
        #expect(MountainMoment.weather(symbol: nil) == .clear)
        #expect(MountainMoment.weather(symbol: "sun.max") == .clear)
        #expect(MountainMoment.weather(symbol: "cloud.sun") == .clear)
        #expect(MountainMoment.weather(symbol: "cloud") == .cloudy)
        #expect(MountainMoment.weather(symbol: "cloud.snow") == .snow)
        #expect(MountainMoment.weather(symbol: "cloud.sleet") == .snow)
        #expect(MountainMoment.weather(symbol: "cloud.sun.rain") == .rain)
        #expect(MountainMoment.weather(symbol: "cloud.bolt.rain") == .rain)
        #expect(MountainMoment.weather(symbol: "cloud.fog") == .fog)
    }

    @Test func snowLiesFromNovemberToMarch() throws {
        for (day, winter) in [("2026-12-21", true), ("2026-03-31", true), ("2026-04-01", false), ("2026-07-10", false), ("2026-11-01", true)] {
            #expect(MountainMoment.isWinter(try #require(HikeDates.start(of: day))) == winter)
        }
    }

    @Test func everyHourHasItsColours() {
        #expect(MountainPalette(MountainMoment(hour: 0)).dark > 0.7)
        #expect(MountainPalette(MountainMoment(hour: 13)).dark == 0)
        #expect(MountainPalette(MountainMoment(hour: 24)).dark > 0.7)
        #expect(MountainPalette(MountainMoment(hour: 13)).grey == 0)
        #expect(MountainPalette(MountainMoment(hour: 13, weather: .rain)).grey > 0)
    }

    @Test func theDrawingIsTheSameEveryTime() {
        var a = SeededRandom(4), b = SeededRandom(4), c = SeededRandom(5)
        let first = (0..<50).map { _ in a.next() }
        #expect(first == (0..<50).map { _ in b.next() })
        #expect(first != (0..<50).map { _ in c.next() })
        #expect(first.allSatisfy { (0..<1).contains($0) })
    }
}

@Suite struct StampStrikeTests {
    private func stamp(_ key: String, kind: String? = nil) -> PassportStamp {
        PassportStamp(key: key, location_id: nil, name: key, region: "naryn", first_at: "2026-07-10", visits: 1, tours: 1, hikes: 0, kind: kind)
    }

    private func defaults(_ name: String) throws -> UserDefaults {
        let defaults = try #require(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    @Test func theFirstLookOnlyRemembers() throws {
        let store = try defaults("StampSeen1")
        #expect(StampSeen.fresh([stamp("a"), stamp("b")], account: "1", defaults: store).isEmpty)
        #expect(StampSeen.fresh([stamp("a"), stamp("b"), stamp("c")], account: "1", defaults: store) == ["c"])
        // Another account on the same phone has its own first look.
        #expect(StampSeen.fresh([stamp("z")], account: "2", defaults: store).isEmpty)
    }

    @Test func anEmptyPassportsFirstStampIsNews() throws {
        let store = try defaults("StampSeen2")
        #expect(StampSeen.fresh([], account: "1", defaults: store).isEmpty)
        #expect(StampSeen.fresh([stamp("a")], account: "1", defaults: store) == ["a"])
    }

    @Test func aStampIsNewUntilStruckAndToldOfOnce() throws {
        let store = try defaults("StampSeen3")
        _ = StampSeen.fresh([], account: "1", defaults: store)
        let fresh = StampSeen.fresh([stamp("a"), stamp("b")], account: "1", defaults: store)
        #expect(StampSeen.announce(fresh, account: "1", defaults: store) == ["a", "b"])
        #expect(StampSeen.announce(fresh, account: "1", defaults: store).isEmpty)
        StampSeen.mark(["a"], account: "1", defaults: store)
        #expect(StampSeen.fresh([stamp("a"), stamp("b")], account: "1", defaults: store) == ["b"])
    }

    @MainActor @Test func theBlowsWaitForEachOther() {
        let queue = StampQueue()
        let now = Date(timeIntervalSince1970: 100)
        #expect(queue.turn(now: now) == 0)
        #expect(abs(queue.turn(now: now) - StampTool.duration) < 0.001)
        #expect(queue.turn(now: now.addingTimeInterval(60)) == 0)
    }

    @Test func thePictureByTheKindOfTheVisit() {
        #expect(StampMotif(stamp("a")) == .yurt)
        #expect(StampMotif(stamp("a", kind: "peak")) == .peak)
        #expect(StampMotif(stamp("a", kind: "winter")) == .symbol("snowflake"))
        #expect(PassportDates.short("2026-07-10") == "10.07.26")
        #expect(PassportDates.short("скоро") == "скоро")
    }

    @Test func theNameGoesAroundTheRing() throws {
        let short = RingText.layout("Сон-Куль", size: 14, radius: 58)
        #expect(short.letters.map(\.text).joined() == "СОН-КУЛЬ")
        #expect(short.size == 14)
        // The middle of the word is at the top.
        let first = try #require(short.letters.first), last = try #require(short.letters.last)
        #expect(abs(first.angle + last.angle) < 6)
        #expect(short.letters.map(\.angle) == short.letters.map(\.angle).sorted())

        let long = RingText.layout("Государственный природный парк Ала-Арча имени кого-нибудь", size: 14, radius: 58)
        #expect(long.letters.last?.text == "…")
        #expect(try #require(long.letters.last).angle <= 126)
        #expect(try #require(long.letters.first).angle >= -126)
    }
}

@Suite struct MedalTests {
    @Test func aPushedMedalSpinsAndSettlesFaceUp() {
        var motion = MedalMotion()
        motion.spin()
        var most = 0.0
        for _ in 0..<600 {
            motion.step(1 / 60)
            most = max(most, motion.turn)
        }
        #expect(most > 180)
        #expect(abs(motion.speed) < 1.6)
        #expect(MedalMotion.showsFace(turn: motion.turn, nod: motion.nod))
    }

    @Test func theFingerHoldsTheMedal() {
        var motion = MedalMotion()
        motion.isHeld = true
        motion.drag(100)
        let turn = motion.turn
        motion.step(1 / 60)
        #expect(motion.turn == turn)
        #expect(turn == MedalMotion.restTurn + 70)
    }

    @Test func aLongPauseIsNotAJump() {
        var motion = MedalMotion()
        motion.spin()
        let before = motion.turn
        motion.step(3600)
        #expect(motion.turn - before < 60)
    }

    @Test func theFaceIsSeenOnlyFromTheFront() {
        #expect(MedalMotion.showsFace(turn: 0, nod: -8))
        #expect(!MedalMotion.showsFace(turn: 180, nod: -8))
        #expect(MedalMotion.showsFace(turn: 360, nod: 0))
    }

    @Test func theMiddleOfTheMedalStaysInItsPlace() {
        for turn in [0.0, 40, 90, 200] {
            let t = MedalBody.transform(size: 200, turn: turn, nod: -8, depth: 0)
            // The point (100, 100, 0) through the matrix, with its perspective.
            let x = 100 * t.m11 + 100 * t.m21 + t.m41
            let y = 100 * t.m12 + 100 * t.m22 + t.m42
            let w = 100 * t.m14 + 100 * t.m24 + t.m44
            #expect(abs(x / w - 100) < 0.001)
            #expect(abs(y / w - 100) < 0.001)
        }
    }

    @Test func eachLeagueHasItsMetalAndALockedOneIsStone() {
        let leagues = ["bronze", "silver", "gold", "platinum", "diamond", "legend"].map { MedalStyle.league($0).metal }
        for (index, metal) in leagues.enumerated() { #expect(!leagues[(index + 1)...].contains(metal)) }
        #expect(MedalStyle.achievement("tent", rarity: "rare", isUnlocked: false).metal == .stone)
        #expect(MedalStyle.achievement("tent", rarity: "rare", isUnlocked: true).metal == .silver)
        #expect(MedalStyle.achievement("someday", rarity: "common", isUnlocked: true).relief == .symbol("rosette"))
    }

    @Test func everyPictureExists() {
        #expect(MedalStyle.symbols.count == 24)
        for name in MedalStyle.symbols.values { #expect(UIImage(systemName: name) != nil, "\(name)") }
    }
}
