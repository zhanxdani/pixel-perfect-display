import Foundation
import Testing
@testable import Tourricon

/// Sunrise and sunset over Bishkek (Features/Hike/HikeSky.swift), against the
/// published times, within ten minutes.
@Suite struct SunTimesTests {
    private func times(_ day: String) throws -> (sunrise: String, sunset: String) {
        let date = try #require(HikeDates.start(of: day))
        let sun = try #require(SunTimes.of(
            date, latitude: SunTimes.bishkek.latitude, longitude: SunTimes.bishkek.longitude, timeZone: HikeDates.bishkek
        ))
        return (HikeSkyHeader.clock(sun.sunrise), HikeSkyHeader.clock(sun.sunset))
    }

    private func minutes(_ clock: String) -> Int {
        let parts = clock.split(separator: ":").compactMap { Int($0) }
        return parts[0] * 60 + parts[1]
    }

    @Test func summerAndWinterInBishkek() throws {
        let june = try times("2026-06-21")
        #expect(abs(minutes(june.sunrise) - minutes("05:24")) <= 10)
        #expect(abs(minutes(june.sunset) - minutes("20:42")) <= 10)
        let december = try times("2026-12-21")
        #expect(abs(minutes(december.sunrise) - minutes("08:27")) <= 10)
        #expect(abs(minutes(december.sunset) - minutes("17:31")) <= 10)
    }

    @Test func dayFraction() {
        let rise = Date(timeIntervalSince1970: 0)
        let set = Date(timeIntervalSince1970: 1000)
        #expect(SunTimes.dayFraction(Date(timeIntervalSince1970: 500), sunrise: rise, sunset: set) == 0.5)
        #expect(SunTimes.dayFraction(Date(timeIntervalSince1970: -100), sunrise: rise, sunset: set) < 0)
    }

    @Test func polarNightHasNoSun() throws {
        let date = try #require(HikeDates.start(of: "2026-12-21"))
        #expect(SunTimes.of(date, latitude: 80, longitude: 15, timeZone: HikeDates.bishkek) == nil)
    }
}
