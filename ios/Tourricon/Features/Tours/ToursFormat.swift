import Foundation
import Observation

/// The words of the section (Tours.strings) and the way the site writes
/// numbers, durations, dates and prices in its three languages
/// (src/i18n/index.ts). The texts keep the site's `{name}` placeholders, so
/// they stay the same sentences as on the site.
enum ToursText {
    static let table = "Tours"

    static func string(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    /// «Найдено туров: {count}» with its values put in.
    static func string(_ key: String, _ values: [String: String]) -> String {
        fill(string(key), values)
    }

    static func fill(_ template: String, _ values: [String: String]) -> String {
        values.reduce(template) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }

    /// The text for a database error by its hint, from the keys «prefix.hint»
    /// (bookingErrorMessage on the site); the generic line when there is none.
    static func failure(_ error: Error, prefix: String) -> String {
        if RpcFailure.isOffline(error) { return string("error.offline") }
        for code in ToursFailure.codes(error) {
            let key = "\(prefix).\(code)"
            let text = string(key)
            if text != key { return text }
        }
        return string("error.generic")
    }
}

/// A counted thing with its three Russian forms, two English ones and the
/// Kyrgyz one, which does not change after a number (UNITS on the site).
struct ToursUnit {
    let ru: (String, String, String)
    let en: (String, String)
    let ky: String

    static let tour = ToursUnit(ru: ("тур", "тура", "туров"), en: ("tour", "tours"), ky: "тур")
    static let day = ToursUnit(ru: ("день", "дня", "дней"), en: ("day", "days"), ky: "күн")
    static let hour = ToursUnit(ru: ("час", "часа", "часов"), en: ("hour", "hours"), ky: "саат")
    static let seat = ToursUnit(ru: ("место", "места", "мест"), en: ("seat", "seats"), ky: "орун")
}

enum ToursFormat {
    /// "ru", "en" or "ky": the language of the app's screens.
    static var language: String { AppConfig.language }

    /// Numbers and Russian dates follow the site's locales: Kyrgyz writes
    /// numbers the Russian way (LOCALES on the site).
    static func locale(_ language: String = ToursFormat.language) -> Locale {
        Locale(identifier: language == "en" ? "en_US" : "ru_RU")
    }

    // MARK: Numbers

    /// 18500 → «18 500» / "18,500".
    static func number(_ value: Double, language: String = ToursFormat.language) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.maximumFractionDigits = 0
        formatter.locale = locale(language)
        return formatter.string(from: NSNumber(value: value)) ?? String(Int(value))
    }

    static func number(_ value: Int, language: String = ToursFormat.language) -> String {
        number(Double(value), language: language)
    }

    /// A rating with at least one decimal: 4.5 → «4,5» / "4.5".
    static func rating(_ value: Double, language: String = ToursFormat.language) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.minimumFractionDigits = 1
        formatter.maximumFractionDigits = 2
        formatter.locale = locale(language)
        return formatter.string(from: NSNumber(value: value)) ?? String(value)
    }

    static func word(_ n: Int, _ unit: ToursUnit, language: String = ToursFormat.language) -> String {
        switch language {
        case "ky": return unit.ky
        case "en": return n == 1 ? unit.en.0 : unit.en.1
        default:
            let mod10 = abs(n) % 10, mod100 = abs(n) % 100
            if mod10 == 1, mod100 != 11 { return unit.ru.0 }
            if (2...4).contains(mod10), !(12...14).contains(mod100) { return unit.ru.1 }
            return unit.ru.2
        }
    }

    /// «3 тура» / "3 tours" / «3 тур».
    static func count(_ n: Int, _ unit: ToursUnit, language: String = ToursFormat.language) -> String {
        "\(number(n, language: language)) \(word(n, unit, language: language))"
    }

    /// 72 → «3 дня», 9 → «9 часов» (formatDurationIn).
    static func duration(hours: Int, language: String = ToursFormat.language) -> String {
        if hours >= 24, hours % 24 == 0 { return count(hours / 24, .day, language: language) }
        return count(hours, .hour, language: language)
    }

    /// «2 500 сом», or «Бесплатно» for a tour without a price.
    static func price(_ som: Double) -> String {
        som <= 0 ? ToursText.string("catalog.free") : ToursText.string("catalog.from", ["price": number(som)])
    }

    // MARK: Dates

    private static let kyMonths = [
        "январь", "февраль", "март", "апрель", "май", "июнь",
        "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь",
    ]
    private static let kyWeekdays = ["жекшемби", "дүйшөмбү", "шейшемби", "шаршемби", "бейшемби", "жума", "ишемби"]

    /// The phone's calendar days: a departure's «2026-07-12» is that day
    /// wherever the phone is (parseISODate on the site).
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }

    /// yyyy-MM-dd → the local day; nil when it is not a date.
    static func day(_ iso: String) -> Date? {
        let parts = iso.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    /// The local day → yyyy-MM-dd (toISODate on the site: not UTC, which could shift the day).
    static func iso(_ date: Date) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    static func today(_ now: Date = Date()) -> String { iso(now) }

    /// Tomorrow at local midnight: the earliest date of a request.
    static func tomorrow(_ now: Date = Date()) -> Date {
        let start = calendar.startOfDay(for: now)
        return calendar.date(byAdding: .day, value: 1, to: start) ?? start.addingTimeInterval(86_400)
    }

    private static func formatted(_ date: Date, template: String, language: String) -> String {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.locale = locale(language)
        formatter.setLocalizedDateFormatFromTemplate(template)
        return formatter.string(from: date)
    }

    /// «сб, 12 июля» / "Sat, July 12" / «12-июль, ишемби»: a departure's date
    /// with its weekday (departureDate on the site).
    static func departureDate(_ iso: String, language: String = ToursFormat.language) -> String {
        guard let date = day(iso) else { return iso }
        if language == "ky" {
            let parts = calendar.dateComponents([.month, .day, .weekday], from: date)
            let month = kyMonths[max(0, min(11, (parts.month ?? 1) - 1))]
            let weekday = kyWeekdays[max(0, min(6, (parts.weekday ?? 1) - 1))]
            return "\(parts.day ?? 0)-\(month), \(weekday)"
        }
        return formatted(date, template: "EEEdMMMM", language: language)
    }

    /// «12 октября 2026» / "October 12, 2026" / «2026-ж., 12-октябрь»
    /// (formatBookingDate on the site).
    static func longDate(_ iso: String, language: String = ToursFormat.language) -> String {
        guard let date = day(iso) else { return iso }
        return longDate(date, language: language)
    }

    static func longDate(_ date: Date, language: String = ToursFormat.language) -> String {
        if language == "ky" {
            let parts = calendar.dateComponents([.year, .month, .day], from: date)
            return "\(parts.year ?? 0)-ж., \(parts.day ?? 0)-\(kyMonths[max(0, min(11, (parts.month ?? 1) - 1))])"
        }
        let text = formatted(date, template: "dMMMMyyyy", language: language)
        // «12 октября 2026 г.» → «12 октября 2026», as the site writes it.
        return text.replacingOccurrences(of: "\\s?г\\.$", with: "", options: .regularExpression)
    }

    /// The day of a timestamp («2026-10-05T08:12:44+00:00»), for a review.
    static func longDate(timestamp: String, language: String = ToursFormat.language) -> String {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        guard let date = withFraction.date(from: timestamp) ?? plain.date(from: timestamp) else {
            return longDate(String(timestamp.prefix(10)), language: language)
        }
        return longDate(date, language: language)
    }
}

// MARK: - «≈ 97 000 ₸»

/// A price in som keeps its place and gets an estimate beside it in the
/// traveller's currency, by the National Bank's rate of the day
/// (docs/catalog.md, «Цены в других валютах»; src/lib/currency.ts). The site
/// picks the currency by the visitor's country; the app — by the phone's
/// region, with the same rule. Only an estimate: tours are paid in som.
enum ToursCurrency: String, CaseIterable {
    case kgs = "KGS", usd = "USD", eur = "EUR", kzt = "KZT", rub = "RUB", cny = "CNY"

    private static let euro: Set<String> = [
        "AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT",
        "LU", "LV", "MT", "NL", "PT", "SI", "SK", "AD", "MC", "ME", "SM", "VA", "XK",
    ]

    /// A country's ISO code → its currency; nil — unknown (countryCurrency on the site).
    static func of(country: String?) -> ToursCurrency? {
        let code = (country ?? "").trimmingCharacters(in: .whitespaces).uppercased()
        guard code.count == 2, code.allSatisfy({ $0.isASCII && $0.isLetter }), code != "XX" else { return nil }
        switch code {
        case "KG": return .kgs
        case "KZ": return .kzt
        case "RU": return .rub
        case "CN": return .cny
        default: return euro.contains(code) ? .eur : .usd
        }
    }

    /// The country's currency, else by the language: dollars in English, som
    /// alone otherwise (resolveCurrency on the site).
    static func shown(country: String?, language: String) -> ToursCurrency {
        of(country: country) ?? (language == "en" ? .usd : .kgs)
    }

    /// Rounded so that it does not pretend to be exact: to one below 100, to 5
    /// below 1 000, to 10 below 10 000, to 100 below 100 000, to 1 000 above.
    static func approxAmount(som: Double, somPerUnit: Double) -> Double {
        let value = som / somPerUnit
        let step: Double = value < 100 ? 1 : value < 1_000 ? 5 : value < 10_000 ? 10 : value < 100_000 ? 100 : 1_000
        return max(1, (value / step).rounded() * step)
    }

    /// «$29», «97 000 ₸»: the sign where the language puts it.
    func money(_ amount: Double, language: String) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.currencyCode = rawValue
        formatter.maximumFractionDigits = 0
        formatter.minimumFractionDigits = 0
        formatter.locale = ToursFormat.locale(language)
        switch self {
        case .usd: formatter.currencySymbol = "$"
        case .eur: formatter.currencySymbol = "€"
        case .kzt: formatter.currencySymbol = "₸"
        case .rub: formatter.currencySymbol = "₽"
        case .cny: formatter.currencySymbol = "¥"
        case .kgs: break
        }
        return formatter.string(from: NSNumber(value: amount)) ?? "\(Int(amount)) \(rawValue)"
    }
}

/// The day's rates, som per one unit (GET /api/rates of the site), read once
/// and only when a currency other than som is shown.
@MainActor
@Observable
final class ToursRates {
    static let shared = ToursRates()

    struct Rates: Decodable, Equatable {
        let usd: Double?
        let eur: Double?
        let kzt: Double?
        let rub: Double?
        let cny: Double?

        func somPerUnit(_ currency: ToursCurrency) -> Double? {
            let value: Double? = switch currency {
            case .usd: usd
            case .eur: eur
            case .kzt: kzt
            case .rub: rub
            case .cny: cny
            case .kgs: nil
            }
            return value.flatMap { $0 > 0 ? $0 : nil }
        }
    }

    private(set) var rates: Rates?
    let currency: ToursCurrency
    @ObservationIgnored private var asked = false

    init(currency: ToursCurrency = .shown(country: Locale.current.region?.identifier, language: ToursFormat.language)) {
        self.currency = currency
    }

    /// For previews and tests.
    init(currency: ToursCurrency, rates: Rates) {
        self.currency = currency
        self.rates = rates
        asked = true
    }

    func load() async {
        guard currency != .kgs, !asked else { return }
        asked = true
        // The address has no language: /api/rates, not /en/api/rates.
        let url = AppConfig.siteURL(path: "/api/rates", language: "ru")
        do {
            let (data, answer) = try await URLSession.shared.data(from: url)
            guard (answer as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            rates = try JSONDecoder().decode(Rates.self, from: data)
        } catch {
            // No rate: the price in som stands alone. Asked again on the next screen.
            asked = false
        }
    }

    /// som → «≈ 97 000 ₸», or nil: som is shown, the rate has not come, or there is no price.
    func approx(_ som: Double, long: Bool = false) -> String? {
        guard currency != .kgs, som > 0, let per = rates?.somPerUnit(currency) else { return nil }
        let money = currency.money(ToursCurrency.approxAmount(som: som, somPerUnit: per), language: ToursFormat.language)
        return ToursText.string(long ? "rates.long" : "rates.short", ["price": money])
    }
}
