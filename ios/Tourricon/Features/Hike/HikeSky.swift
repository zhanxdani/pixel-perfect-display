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

/// The head of «В походе»: today's sky over Bishkek, the sun on its arc and
/// the times of sunrise and sunset. The sun climbs to its place when the tab
/// opens and again after a pull to refresh. Today's weather, when there is
/// one, sits on the ridge, with Apple's mark under the card.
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
            let fraction = times.map { SunTimes.dayFraction(now, sunrise: $0.sunrise, sunset: $0.sunset) } ?? 0.5
            sky(fraction: fraction, times: times)
        }
        .frame(height: 132)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .onAppear { rise() }
        .onChange(of: replay) { _, _ in climb = 0; rise() }
    }

    private func rise() {
        if reduceMotion { climb = 1 } else {
            withAnimation(.spring(response: 1.4, dampingFraction: 0.8).delay(0.1)) { climb = 1 }
        }
    }

    private func sky(fraction: Double, times: (sunrise: Date, sunset: Date)?) -> some View {
        let isDay = (0...1).contains(fraction)
        // The sun's place on the arc, from the horizon up to where it is now.
        let place = isDay ? fraction : (fraction < 0 ? 0 : 1)
        return GeometryReader { box in
            let width = box.size.width
            let height = box.size.height
            let horizon = height - 30
            let x = 24 + (width - 48) * place
            let lift = sin(place * .pi) * (horizon - 26)
            let y = horizon - lift * climb + (1 - climb) * 26
            ZStack(alignment: .topLeading) {
                LinearGradient(colors: Self.colors(fraction), startPoint: .top, endPoint: .bottom)
                Path { path in
                    path.move(to: CGPoint(x: 24, y: horizon))
                    path.addQuadCurve(to: CGPoint(x: width - 24, y: horizon), control: CGPoint(x: width / 2, y: horizon - 2 * (horizon - 26)))
                }
                .stroke(.white.opacity(0.35), style: StrokeStyle(lineWidth: 1.5, dash: [3, 5]))
                Mountains().fill(.black.opacity(0.28)).frame(height: 44).offset(y: height - 44)
                Circle()
                    .fill(isDay ? Color(red: 1, green: 0.84, blue: 0.4) : Color(white: 0.92))
                    .shadow(color: isDay ? .orange.opacity(0.7) : .white.opacity(0.5), radius: 12)
                    .frame(width: 26, height: 26)
                    .position(x: x, y: y)
                    .opacity(isDay ? 1 : 0.9)
                if let times {
                    HStack {
                        label("sunrise", times.sunrise, symbol: "sunrise.fill")
                        Spacer()
                        label("sunset", times.sunset, symbol: "sunset.fill")
                    }
                    .padding(.horizontal, Theme.Space.m)
                    .padding(.top, Theme.Space.s)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func label(_ key: String, _ date: Date, symbol: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: symbol).accessibilityHidden(true)
            Text(verbatim: "\(HikeText.string("sky.\(key)")) \(Self.clock(date))")
        }
        .font(.footnote.weight(.semibold))
        .foregroundStyle(.white)
        .shadow(color: .black.opacity(0.25), radius: 2)
    }

    /// «06:12» in Bishkek.
    static func clock(_ date: Date) -> String {
        let parts = HikeDates.calendar.dateComponents([.hour, .minute], from: date)
        return HikeDates.clock((parts.hour ?? 0) * 60 + (parts.minute ?? 0))
    }

    /// Night, dawn, day, dusk: the sky's colours by where the sun is.
    static func colors(_ fraction: Double) -> [Color] {
        switch fraction {
        case ..<(-0.04), 1.04...:
            [Color(red: 0.04, green: 0.07, blue: 0.13), Color(red: 0.08, green: 0.16, blue: 0.25)]
        case ..<0.1, 0.9...:
            [Color(red: 0.24, green: 0.30, blue: 0.52), Color(red: 0.98, green: 0.62, blue: 0.42)]
        default:
            [Color(red: 0.16, green: 0.55, blue: 0.78), Color(red: 0.62, green: 0.85, blue: 0.93)]
        }
    }
}

/// The ridge on the horizon.
private struct Mountains: Shape {
    func path(in rect: CGRect) -> Path {
        let points: [(Double, Double)] = [
            (0, 0.7), (0.08, 0.35), (0.16, 0.6), (0.27, 0.1), (0.38, 0.55), (0.47, 0.3),
            (0.58, 0.65), (0.7, 0.05), (0.8, 0.5), (0.9, 0.25), (1, 0.6),
        ]
        var path = Path()
        path.move(to: CGPoint(x: 0, y: rect.maxY))
        for (x, y) in points { path.addLine(to: CGPoint(x: rect.width * x, y: rect.height * y)) }
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
        path.closeSubpath()
        return path
    }
}

/// «☁ −3°  ↑2° ↓−8°» on the ridge.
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
        .shadow(color: .black.opacity(0.3), radius: 2)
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
