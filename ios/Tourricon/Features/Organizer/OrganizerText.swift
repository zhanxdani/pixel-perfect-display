import Foundation
import Supabase

/// The cabinet's words that are built in code: a line with a number or a
/// name, a date, the text of an error. Plain labels are `Text("key",
/// tableName: OrgText.table)` in the views. Words: Organizer.strings.
enum OrgText {
    static let table = "Organizer"

    static func s(_ key: String) -> String {
        NSLocalizedString(key, tableName: table, bundle: .main, comment: "")
    }

    /// A line with values in it: every value is a `%@`.
    static func f(_ key: String, _ values: String...) -> String {
        String(format: s(key), arguments: values)
    }

    /// «3 заявки»: the keys are `key.one`, `key.few`, `key.many`, each with
    /// one `%@` for the number.
    static func plural(_ key: String, _ n: Int) -> String {
        let form = PluralForm.of(n, language: AppConfig.language)
        return String(format: s("\(key).\(form.rawValue)"), arguments: [String(n)])
    }

    // MARK: - Dates

    static var locale: Locale { Locale(identifier: AppConfig.language) }

    /// «сб, 20 декабря» from yyyy-MM-dd. The day is a calendar day: it is
    /// formatted in UTC, the zone it was read in.
    static func day(_ day: String, weekday: Bool = true) -> String {
        guard let date = DepartureRules.date(day) else { return day }
        var style = Date.FormatStyle(locale: locale, timeZone: DepartureRules.calendar.timeZone)
            .day().month(.wide)
        if weekday { style = style.weekday(.abbreviated) }
        return date.formatted(style)
    }

    /// A moment of the database («2026-12-18T03:56:10.123+00:00»).
    static func moment(_ raw: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = withFraction.date(from: raw) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: raw)
    }

    /// «18 декабря, 09:56» in the phone's time zone.
    static func dateTime(_ raw: String) -> String {
        guard let date = moment(raw) else { return raw }
        return date.formatted(Date.FormatStyle(locale: locale).day().month(.wide).hour().minute())
    }

    /// Today in Kyrgyzstan, yyyy-MM-dd: the day the tours run by.
    static func today(now: Date = Date()) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Bishkek") ?? .current
        let c = calendar.dateComponents([.year, .month, .day], from: now)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func waitTime(minutes: Double) -> String {
        switch WaitTime.of(minutes: minutes) {
        case .minutes(let n): f("time.minutes", String(n))
        case .hours(let n): f("time.hours", String(n))
        }
    }

    static func price(_ value: Double) -> String {
        let number = value.formatted(.number.precision(.fractionLength(0)).locale(locale))
        return f("price.som", number)
    }

    static func rating(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(1)).locale(locale))
    }

    static func languageName(_ code: String) -> String {
        switch code {
        case "en": "English"
        case "ky": "Кыргызча"
        default: "Русский"
        }
    }

    // MARK: - Statuses

    static func bookingStatus(_ status: BookingStatus) -> String {
        status == .other ? "—" : s("booking.status.\(status.rawValue)")
    }

    static func tourStatus(_ status: TourStatus) -> String {
        status == .other ? "—" : s("tour.status.\(status.rawValue)")
    }

    /// The title of a reason a moderator ticked; an unknown code is left out.
    static func rejectionTitles(_ codes: [String]) -> [String] {
        codes.compactMap { code in
            let key = "tour.rejection.\(code)"
            let text = s(key)
            return text == key ? nil : text
        }
    }

    // MARK: - Errors

    /// Which function failed: the database answers with a code in `hint`, and
    /// each family of functions has its own texts for the codes, as on the site.
    enum ErrorContext: String {
        case booking, departure, participants, tour, review, templates, profile
    }

    /// As `error`, but a refusal the database wrote for the person is shown
    /// in its own words when the app has no text for it (errorText on the site).
    static func errorOrMessage(_ error: Error, _ context: ErrorContext) -> String {
        let text = self.error(error, context)
        guard text == s("error.generic"), !RpcFailure.isOffline(error),
              let failure = error as? PostgrestError, failure.code == "P0001",
              !failure.message.trimmed.isEmpty else { return text }
        return failure.message
    }

    /// The text of a failure for a person: no network, the database's own
    /// refusal by its `hint`, or «Не получилось».
    static func error(_ error: Error, _ context: ErrorContext) -> String {
        if RpcFailure.isOffline(error) { return s("error.offline") }
        if let hint = (error as? PostgrestError)?.hint, !hint.isEmpty {
            let key = "error.\(context.rawValue).\(hint)"
            let text = s(key)
            if text != key { return text }
        }
        return s("error.generic")
    }
}
