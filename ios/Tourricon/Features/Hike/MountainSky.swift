import SwiftUI

/// What the living mountains show (docs/ios-living-look.md): the hour, the
/// weather and the season, and the colours that follow from them.
struct MountainMoment: Equatable {
    enum Weather: Equatable { case clear, cloudy, snow, rain, fog }

    /// The hour of the drawing, 0..<24: the sun rises at `dawn` and sets at
    /// `dusk` on it, whatever the clock says that day.
    var hour: Double
    var weather: Weather = .clear
    var isWinter = false

    static let dawn = 6.2
    static let dusk = 19.2

    /// Stretches the real day and the real night over the drawing's hours.
    static func hour(at now: Date, sunrise: Date, sunset: Date) -> Double {
        let day = max(1, sunset.timeIntervalSince(sunrise))
        let night = max(1, 86400 - day)
        let share = SunTimes.dayFraction(now, sunrise: sunrise, sunset: sunset)
        if (0...1).contains(share) { return dawn + (dusk - dawn) * share }
        let since = now.timeIntervalSince(sunrise)
        // Before sunrise it is still the night that began the evening before.
        let dark = since > day ? since - day : since + night
        let passed = min(1, max(0, dark / night))
        return (dusk + (24 - dusk + dawn) * passed).truncatingRemainder(dividingBy: 24)
    }

    /// The weather by WeatherKit's symbol («cloud.snow.fill»).
    static func weather(symbol: String?) -> Weather {
        guard let symbol else { return .clear }
        func has(_ words: String...) -> Bool { words.contains { symbol.contains($0) } }
        if has("snow", "sleet") { return .snow }
        if has("rain", "drizzle", "bolt", "hail") { return .rain }
        if has("fog", "smoke", "haze", "dust") { return .fog }
        // «cloud.sun» and «cloud.moon» are a clear sky with a few clouds.
        if has("cloud"), !has("sun", "moon") { return .cloudy }
        return .clear
    }

    /// Snow lies in the mountains from November to March.
    static func isWinter(_ day: Date) -> Bool {
        let month = HikeDates.calendar.component(.month, from: day)
        return month >= 11 || month <= 3
    }
}

/// The colours of a moment.
struct MountainPalette {
    typealias RGB = SIMD3<Double>

    let top: RGB
    let bottom: RGB
    /// 0 by day, about 0.75 at midnight.
    let dark: Double
    /// How much the clouds take the colour out: 0 under a clear sky.
    let grey: Double

    private static let stops: [(hour: Double, top: RGB, bottom: RGB, dark: Double)] = [
        (0, RGB(8, 16, 34), RGB(24, 48, 72), 0.74),
        (5, RGB(30, 42, 84), RGB(128, 104, 134), 0.5),
        (7, RGB(86, 124, 178), RGB(255, 184, 136), 0.18),
        (10, RGB(44, 132, 192), RGB(196, 230, 238), 0),
        (16, RGB(52, 138, 192), RGB(218, 236, 232), 0),
        (18.8, RGB(66, 76, 138), RGB(255, 146, 102), 0.26),
        (20.6, RGB(20, 32, 66), RGB(84, 80, 120), 0.6),
        (24, RGB(8, 16, 34), RGB(24, 48, 72), 0.74),
    ]

    init(_ moment: MountainMoment) {
        let hour = min(24, max(0, moment.hour))
        let next = Self.stops.firstIndex { $0.hour > hour } ?? Self.stops.count - 1
        let a = Self.stops[next - 1], b = Self.stops[next]
        let t = min(1, (hour - a.hour) / (b.hour - a.hour))
        dark = a.dark + (b.dark - a.dark) * t
        grey = switch moment.weather {
        case .clear: 0
        case .fog: 0.45
        case .cloudy: 0.5
        case .snow, .rain: 0.6
        }
        let cloud = RGB(136, 150, 160) * (1 - dark * 0.8)
        top = Self.mix(Self.mix(a.top, b.top, t), cloud, grey)
        bottom = Self.mix(Self.mix(a.bottom, b.bottom, t), cloud * 1.18, grey)
    }

    static func mix(_ a: RGB, _ b: RGB, _ t: Double) -> RGB { a + (b - a) * t }

    static func color(_ c: RGB) -> Color {
        Color(red: min(255, c.x) / 255, green: min(255, c.y) / 255, blue: min(255, c.z) / 255)
    }

    /// A colour of the land in this light; `far` 0…1 is how much air is before it.
    func land(_ c: RGB, far: Double = 0) -> Color {
        Self.color(Self.mix(Self.mix(c, bottom, far), RGB(12, 24, 44), dark * 0.92))
    }
}
