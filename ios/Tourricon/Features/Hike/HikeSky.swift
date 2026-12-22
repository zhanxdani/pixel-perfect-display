import Foundation
import SwiftUI

/// Sunrise and sunset, worked out on the phone (the NOAA sunrise equation,
/// within a few minutes): no network, like everything on «В походе».
enum SunTimes {
    /// Bishkek: the tours start from there, and its clock is the tours' clock.
    static let bishkek = (latitude: 42.8746, longitude: 74.5698)

    /// The sunrise and the sunset of the day that holds `day` in `timeZone`;
    /// nil on a polar day or night.
    static func of(
        _ day: Date, latitude: Double, longitude: Double, timeZone: TimeZone
    ) -> (sunrise: Date, sunset: Date)? {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        guard let noon = calendar.date(bySettingHour: 12, minute: 0, second: 0, of: day) else { return nil }
        let julian = noon.timeIntervalSince1970 / 86400 + 2_440_587.5
        let n = (julian - 2_451_545.0 + 0.0008).rounded()
        let meanNoon = n - longitude / 360
        let anomaly = (357.5291 + 0.985_600_28 * meanNoon).truncatingRemainder(dividingBy: 360)
        let m = anomaly * .pi / 180
        let center = 1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m)
        let ecliptic = (anomaly + center + 180 + 102.9372).truncatingRemainder(dividingBy: 360) * .pi / 180
        let transit = 2_451_545.0 + meanNoon + 0.0053 * sin(m) - 0.0069 * sin(2 * ecliptic)
        let declination = asin(sin(ecliptic) * sin(23.4397 * .pi / 180))
        let phi = latitude * .pi / 180
        let cosHour = (sin(-0.833 * .pi / 180) - sin(phi) * sin(declination)) / (cos(phi) * cos(declination))
        guard (-1...1).contains(cosHour) else { return nil }
        let hour = acos(cosHour) * 180 / .pi / 360
        func date(_ j: Double) -> Date { Date(timeIntervalSince1970: (j - 2_440_587.5) * 86400) }
        return (date(transit - hour), date(transit + hour))
    }

    /// 0 at sunrise, 1 at sunset; below 0 or above 1 at night.
    static func dayFraction(_ now: Date, sunrise: Date, sunset: Date) -> Double {
        now.timeIntervalSince(sunrise) / sunset.timeIntervalSince(sunrise)
    }
}

/// The head of «В походе»: the living mountains (MountainScene.swift) under
/// today's sky over Bishkek, and the times of sunrise and sunset. The sun
/// climbs to its place when the tab opens and again after a pull to refresh.
/// Today's weather, when there is one, falls over the mountains and is written
/// on the meadow, with Apple's mark under the card.
struct HikeSkyHeader: View {
    /// A change replays the climb (the tab's pull to refresh).
    var replay = 0
    /// Today's weather from WeatherKit (HikeWeather.swift), when fresh.
    var weather: HikeWeatherSnapshot?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var climb = 0.0

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            skyCard
                .overlay(alignment: .bottomLeading) {
                    if let weather { WeatherBadge(weather: weather).padding(Theme.Space.m) }
                }
            if let weather { WeatherAttribution(weather: weather) }
        }
        .animation(Motion.spring, value: weather)
    }

    private var skyCard: some View {
        TimelineView(.periodic(from: .now, by: 60)) { timeline in
            let now = timeline.date
            let times = SunTimes.of(
                now, latitude: SunTimes.bishkek.latitude, longitude: SunTimes.bishkek.longitude,
                timeZone: HikeDates.bishkek
            )
            let hour = times.map { MountainMoment.hour(at: now, sunrise: $0.sunrise, sunset: $0.sunset) } ?? 12
            MountainScene(
                moment: MountainMoment(
                    hour: hour, weather: MountainMoment.weather(symbol: weather?.symbol), isWinter: MountainMoment.isWinter(now)
                ),
                climb: climb
            )
            .overlay(alignment: .top) {
                if let times {
                    HStack {
                        label("sunrise", times.sunrise, symbol: "sunrise.fill")
                        Spacer()
                        label("sunset", times.sunset, symbol: "sunset.fill")
                    }
                    .padding(.horizontal, Theme.Space.m)
                    .padding(.top, Theme.Space.m)
                }
            }
            .accessibilityElement(children: .combine)
        }
        .frame(height: 224)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .onAppear { rise() }
        .onChange(of: replay) { _, _ in climb = 0; rise() }
    }

    private func rise() {
        if reduceMotion { climb = 1 } else {
            withAnimation(.spring(response: 1.4, dampingFraction: 0.8).delay(0.1)) { climb = 1 }
        }
    }

    private func label(_ key: String, _ date: Date, symbol: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: symbol).accessibilityHidden(true)
            Text(verbatim: "\(HikeText.string("sky.\(key)")) \(Self.clock(date))")
        }
        .font(.footnote.weight(.semibold))
        .foregroundStyle(.white)
        .skyPlate()
    }

    /// «06:12» in Bishkek.
    static func clock(_ date: Date) -> String {
        let parts = HikeDates.calendar.dateComponents([.hour, .minute], from: date)
        return HikeDates.clock((parts.hour ?? 0) * 60 + (parts.minute ?? 0))
    }
}

private extension View {
    /// Keeps white words readable over a bright sky and over snow.
    func skyPlate() -> some View {
        padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(.black.opacity(0.38), in: Capsule())
    }
}

/// «☁ −3°  ↑2° ↓−8°» on the meadow.
private struct WeatherBadge: View {
    let weather: HikeWeatherSnapshot

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: weather.symbol)
                .symbolRenderingMode(.multicolor)
                .accessibilityHidden(true)
            Text(verbatim: HikeWeatherSnapshot.degrees(weather.temperature)).font(.title3.weight(.bold))
            Text(verbatim: "↑\(HikeWeatherSnapshot.degrees(weather.high)) ↓\(HikeWeatherSnapshot.degrees(weather.low))")
                .font(.caption.weight(.semibold))
                .opacity(0.9)
        }
        .foregroundStyle(.white)
        .skyPlate()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: HikeText.string("sky.weather", [
            "now": HikeWeatherSnapshot.degrees(weather.temperature),
            "high": HikeWeatherSnapshot.degrees(weather.high),
            "low": HikeWeatherSnapshot.degrees(weather.low),
        ])))
    }
}

/// Apple's mark and the link to its data sources: WeatherKit asks for both
/// wherever its data is shown. Without a network, the mark is its name.
private struct WeatherAttribution: View {
    let weather: HikeWeatherSnapshot
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        HStack(spacing: Theme.Space.s) {
            AsyncImage(url: scheme == .dark ? weather.markDark : weather.markLight) { image in
                image.resizable().scaledToFit()
            } placeholder: {
                Text(verbatim: "Apple Weather").font(.caption2.weight(.semibold))
            }
            .frame(height: 12)
            .accessibilityLabel(Text(verbatim: "Apple Weather"))
            if let legal = weather.legal {
                Link(destination: legal) {
                    Text("sky.weather.sources", tableName: HikeText.table).font(.caption2)
                }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.secondary)
        .padding(.horizontal, Theme.Space.xs)
    }
}
