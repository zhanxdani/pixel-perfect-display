import Foundation
import Testing
@testable import Tourricon

/// The weather on «В походе» (Features/Hike/HikeWeather.swift): what is shown,
/// when it is asked again, and what stays on the phone.
@Suite struct HikeWeatherTests {
    private func snapshot(fetchedAt: Date) -> HikeWeatherSnapshot {
        HikeWeatherSnapshot(temperature: -3.4, high: 2.2, low: -8.6, symbol: "cloud.sun", fetchedAt: fetchedAt)
    }

    @Test func degreesWithARealMinus() {
        #expect(HikeWeatherSnapshot.degrees(-3.4) == "\u{2212}3°")
        #expect(HikeWeatherSnapshot.degrees(2.5) == "3°")
        #expect(HikeWeatherSnapshot.degrees(-0.2) == "0°")
    }

    @Test func freshForHalfADayAskedAgainAfterHalfAnHour() {
        let fetched = Date(timeIntervalSince1970: 1_000_000)
        let weather = snapshot(fetchedAt: fetched)
        #expect(weather.isShown(at: fetched.addingTimeInterval(11 * 3600)))
        #expect(!weather.isShown(at: fetched.addingTimeInterval(13 * 3600)))
        #expect(!weather.needsRefresh(at: fetched.addingTimeInterval(10 * 60)))
        #expect(weather.needsRefresh(at: fetched.addingTimeInterval(31 * 60)))
    }

    @MainActor @Test func theLastAnswerIsReadFromThePhone() throws {
        let defaults = try #require(UserDefaults(suiteName: "HikeWeatherTests"))
        defaults.removePersistentDomain(forName: "HikeWeatherTests")
        #expect(HikeWeather(defaults: defaults).snapshot == nil)
        let kept = snapshot(fetchedAt: .now)
        defaults.set(try JSONEncoder().encode(kept), forKey: "hike.weather")
        let weather = HikeWeather(defaults: defaults)
        #expect(weather.snapshot == kept)
        #expect(weather.shown() == kept)
    }
}
