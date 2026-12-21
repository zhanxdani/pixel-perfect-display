import Foundation

/// What the home-screen widgets show (docs/ios-widgets.md). The app writes it
/// into the App Group each time it reads the tickets or the battle; the widget
/// extension only reads it and asks the network for nothing, so a widget shows
/// what the app saw last. Both targets compile this file.
struct HomeWidgetData: Codable, Equatable, Sendable {
    /// The nearest trip that is not over: a ticket kept on the phone.
    struct Trip: Codable, Equatable, Sendable {
        var bookingID: String
        var title: String
        /// The meeting point as the organizer wrote it.
        var place: String?
        /// The start of the tour's day, midnight in Bishkek.
        var day: Date
        /// The meeting, when the organizer gave an hour.
        var meetingAt: Date?
        /// The end, when it is known.
        var endsAt: Date?

        /// The booking's page: a tap on the widget opens it in the app.
        var link: URL? { URL(string: "https://tourricon.com/account/bookings?id=\(bookingID)") }
    }

    /// The battle's season and the person's region in it.
    struct Season: Codable, Equatable, Sendable {
        struct Leader: Codable, Equatable, Sendable {
            var code: String
            var name: String
            var points: Int
            var place: Int
        }

        var name: String
        var endsAt: Date?
        /// The person's region; nil when they have not chosen one.
        var region: String?
        var regionName: String?
        /// The region's place in the season and its points.
        var place: Int?
        var points: Int?
        var regionsCount: Int
        /// The first three regions.
        var leaders: [Leader]
    }

    var signedIn: Bool
    var trip: Trip?
    /// nil when no season is running.
    var season: Season?
    /// ru, en or ky: the app's own language, which the widget speaks.
    var language: String

    static func signedOut(language: String) -> HomeWidgetData {
        HomeWidgetData(signedIn: false, trip: nil, season: nil, language: language)
    }
}

/// The App Group both the app and the extension can read (Config/*.entitlements).
enum HomeWidgetStore {
    static let group = "group.com.tourricon.app"
    static let key = "home.widgets"

    static var shared: UserDefaults? { UserDefaults(suiteName: group) }

    static func read(from defaults: UserDefaults? = shared) -> HomeWidgetData? {
        guard let data = defaults?.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(HomeWidgetData.self, from: data)
    }

    /// Keeps `value`; false when it was kept already, so the widgets need not be redrawn.
    @discardableResult
    static func write(_ value: HomeWidgetData, to defaults: UserDefaults? = shared) -> Bool {
        guard let defaults, read(from: defaults) != value,
              let data = try? JSONEncoder().encode(value) else { return false }
        defaults.set(data, forKey: key)
        return true
    }
}

/// Days counted the way people count them in Bishkek: 0 — today, 1 — tomorrow.
enum WidgetDays {
    static let bishkek: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Bishkek") ?? .current
        return calendar
    }()

    static func between(_ now: Date, _ day: Date, calendar: Calendar = bishkek) -> Int {
        let from = calendar.startOfDay(for: now)
        let to = calendar.startOfDay(for: day)
        return calendar.dateComponents([.day], from: from, to: to).day ?? 0
    }

    /// When a widget must be drawn again: every midnight up to `last` (at most
    /// `limit` of them) and each moment of `extra` that is still ahead.
    static func redraws(from now: Date, until last: Date?, extra: [Date?] = [], limit: Int = 8,
                        calendar: Calendar = bishkek) -> [Date] {
        var moments = [now]
        var midnight = calendar.startOfDay(for: now)
        for _ in 0..<limit {
            guard let next = calendar.date(byAdding: .day, value: 1, to: midnight) else { break }
            midnight = next
            if let last, midnight > calendar.startOfDay(for: last).addingTimeInterval(86_400) { break }
            moments.append(midnight)
        }
        moments += extra.compactMap { $0 }.filter { $0 > now }
        return Array(Set(moments)).sorted()
    }
}

extension HomeWidgetData.Trip {
    /// What the widget says about the trip at a moment.
    enum Moment: Equatable {
        /// 1 — tomorrow.
        case inDays(Int)
        /// The day of the tour, no hour given.
        case today
        /// The day of the tour, before the meeting.
        case meetingAt(Date)
        case onTour
        case over
    }

    func moment(at now: Date, calendar: Calendar = WidgetDays.bishkek) -> Moment {
        if now >= (endsAt ?? day.addingTimeInterval(24 * 3600)) { return .over }
        let days = WidgetDays.between(now, day, calendar: calendar)
        if days > 0 { return .inDays(days) }
        guard let meetingAt else { return .today }
        return now < meetingAt ? .meetingAt(meetingAt) : .onTour
    }
}

extension HomeWidgetData.Season {
    /// Whole days until the end, as the Battle tab counts them (0 on the last day).
    func daysLeft(at now: Date) -> Int? {
        endsAt.map { max(0, Int(($0.timeIntervalSince(now) / 86_400).rounded(.down))) }
    }
}

/// The key of a word that changes with the number: «.one», «.few» or «.many»
/// (1 день, 2 дня, 5 дней). Kyrgyz has one form; its three lines say the same.
enum WidgetPlural {
    static func form(_ n: Int, language: String) -> String {
        guard language == "ru" else { return n == 1 ? "one" : "many" }
        let tens = n % 100, ones = n % 10
        if (11...14).contains(tens) { return "many" }
        if ones == 1 { return "one" }
        if (2...4).contains(ones) { return "few" }
        return "many"
    }
}
