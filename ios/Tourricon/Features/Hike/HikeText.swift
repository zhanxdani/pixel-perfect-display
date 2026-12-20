import Foundation

/// The words of the «В походе» section (Hike.strings) and its dates. The
/// texts keep `{name}` placeholders, as the other sections' tables do.
enum HikeText {
    static let table = "Hike"

    static func string(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    static func string(_ key: String, _ values: [String: String]) -> String {
        values.reduce(string(key)) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }

    /// "ru", "en" or "ky": the language of the app's screens.
    static var language: String { AppConfig.language }

    /// Kyrgyz writes dates the Russian way here, as the site does.
    static var locale: Locale { Locale(identifier: language == "en" ? "en_US" : "ru_RU") }
}

/// Trips are days in Bishkek, and so are meeting times: a person abroad sees
/// the hour of the place where the tour starts.
enum HikeDates {
    static let bishkek = TimeZone(identifier: "Asia/Bishkek") ?? TimeZone(secondsFromGMT: 6 * 3600) ?? .current

    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = bishkek
        return calendar
    }

    /// "2027-07-12" → the components of that day; nil — not a date.
    static func day(_ text: String) -> DateComponents? {
        let parts = text.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return nil }
        return DateComponents(year: parts[0], month: parts[1], day: parts[2])
    }

    /// The start of that day in Bishkek.
    static func start(of day: String, calendar: Calendar = HikeDates.calendar) -> Date? {
        guard var parts = HikeDates.day(day) else { return nil }
        parts.timeZone = calendar.timeZone
        return calendar.date(from: parts)
    }

    /// Today in Bishkek as "yyyy-MM-dd": what the database compares a trip's day with.
    static func today(_ now: Date = Date(), calendar: Calendar = HikeDates.calendar) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: now)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// «12 июля 2027, понедельник»
    static func longDay(_ day: String) -> String {
        guard let date = start(of: day) else { return day }
        let formatter = DateFormatter()
        formatter.locale = HikeText.locale
        formatter.timeZone = bishkek
        formatter.setLocalizedDateFormatFromTemplate("EEEEdMMMMyyyy")
        return formatter.string(from: date)
    }

    /// «12 июля»
    static func shortDay(_ day: String) -> String {
        guard let date = start(of: day) else { return day }
        let formatter = DateFormatter()
        formatter.locale = HikeText.locale
        formatter.timeZone = bishkek
        formatter.setLocalizedDateFormatFromTemplate("dMMMM")
        return formatter.string(from: date)
    }

    /// Minutes from midnight → «08:30», the same on every phone.
    static func clock(_ minutes: Int) -> String {
        String(format: "%02d:%02d", (minutes / 60) % 24, minutes % 60)
    }

    /// When the tab last heard from the server, in the phone's own time: «18 декабря, 14:05».
    static func moment(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = HikeText.locale
        formatter.setLocalizedDateFormatFromTemplate("dMMMMHHmm")
        return formatter.string(from: date)
    }
}
