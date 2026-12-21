import CoreLocation
import Foundation
import Observation
import WeatherKit

/// Today's weather over Bishkek for the head of «В походе», from Apple
/// WeatherKit. The last answer is kept on the phone, so the tab opens with it
/// without a network; Apple's mark and its legal page are shown beside it, as
/// WeatherKit requires (docs/ios-app.md, «Погода»).
struct HikeWeatherSnapshot: Codable, Equatable, Sendable {
    /// °C now, today's highest and lowest.
    var temperature: Double
    var high: Double
    var low: Double
    /// SF Symbol of the sky now («cloud.sun»).
    var symbol: String
    var fetchedAt: Date
    /// Apple's mark (light and dark) and the page of data sources.
    var markLight: URL?
    var markDark: URL?
    var legal: URL?

    /// Older than this, the forecast says too little to show.
    static let shownFor: TimeInterval = 12 * 3600
    /// Asked again on opening the tab only after this.
    static let askedEvery: TimeInterval = 30 * 60

    func isShown(at now: Date) -> Bool { now.timeIntervalSince(fetchedAt) < Self.shownFor }
    func needsRefresh(at now: Date) -> Bool { now.timeIntervalSince(fetchedAt) >= Self.askedEvery }

    /// «−3°»: a real minus, no decimals.
    static func degrees(_ value: Double) -> String {
        let whole = Int(value.rounded())
        return whole < 0 ? "\u{2212}\(-whole)°" : "\(whole)°"
    }
}

@MainActor @Observable
final class HikeWeather {
    static let shared = HikeWeather()

    private(set) var snapshot: HikeWeatherSnapshot?
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var asking = false
    private static let key = "hike.weather"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        snapshot = defaults.data(forKey: Self.key).flatMap { try? JSONDecoder().decode(HikeWeatherSnapshot.self, from: $0) }
    }

    /// The forecast to show now, if it is fresh enough.
    func shown(at now: Date = .now) -> HikeWeatherSnapshot? {
        snapshot.flatMap { $0.isShown(at: now) ? $0 : nil }
    }

    /// Asks WeatherKit; `force` — a pull to refresh. A failure keeps the last
    /// answer: no network, or a build without the WeatherKit capability (the
    /// simulator, a phone before the App ID has it).
    func refresh(force: Bool) async {
        if asking { return }
        if !force, let snapshot, !snapshot.needsRefresh(at: .now) { return }
        asking = true
        defer { asking = false }
        do {
            let place = CLLocation(latitude: SunTimes.bishkek.latitude, longitude: SunTimes.bishkek.longitude)
            let (current, daily) = try await WeatherService.shared.weather(for: place, including: .current, .daily)
            let attribution = try await WeatherService.shared.attribution
            let today = daily.forecast.first
            let found = HikeWeatherSnapshot(
                temperature: current.temperature.converted(to: .celsius).value,
                high: today?.highTemperature.converted(to: .celsius).value ?? current.temperature.converted(to: .celsius).value,
                low: today?.lowTemperature.converted(to: .celsius).value ?? current.temperature.converted(to: .celsius).value,
                symbol: current.symbolName,
                fetchedAt: .now,
                markLight: attribution.combinedMarkLightURL,
                markDark: attribution.combinedMarkDarkURL,
                legal: attribution.legalPageURL
            )
            snapshot = found
            if let data = try? JSONEncoder().encode(found) { defaults.set(data, forKey: Self.key) }
        } catch {
            // Nothing new to show; the header keeps what it had.
        }
    }
}
