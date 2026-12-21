import Foundation

// The cabinet's rules that need no network and no screen: what the site keeps
// in src/lib/booking.ts, departures.ts, tours.ts and siteFlags.ts. The database
// checks every one of them again; these decide which buttons a screen shows.
// Tests: ios/TourriconTests/Organizer.

// MARK: - Bookings

enum BookingFilter: Hashable, CaseIterable {
    case new, accepted, all
}

enum BookingRules {
    /// What the organizer may do with a booking (allowedActions in
    /// src/lib/booking.ts): answer a new one; cancel a confirmed one, and mark
    /// it «Тур состоялся» once its date has come. `today` is yyyy-MM-dd.
    static func allowedActions(status: BookingStatus, desiredDate: String, today: String) -> [BookingStatus] {
        switch status {
        case .new:
            return [.accepted, .rejected]
        case .accepted:
            return today >= desiredDate ? [.completed, .cancelled] : [.cancelled]
        case .rejected, .completed, .cancelled, .other:
            return []
        }
    }

    /// New requests first, then the rest; inside each, as they came (newest
    /// first): the order of the site's cabinet.
    static func sorted(_ bookings: [OrganizerBooking]) -> [OrganizerBooking] {
        let fresh = bookings.filter { $0.status == .new }
        let rest = bookings.filter { $0.status != .new }
        return fresh + rest
    }

    static func filtered(_ bookings: [OrganizerBooking], by filter: BookingFilter) -> [OrganizerBooking] {
        switch filter {
        case .new: bookings.filter { $0.status == .new }
        case .accepted: bookings.filter { $0.status == .accepted }
        case .all: bookings
        }
    }

    enum ReasonProblem: Error, Equatable {
        /// «Выберите причину»
        case chooseReason
        /// «Опишите причину»
        case describeReason
        /// «Причина слишком длинная (до 500 символов).»
        case tooLong
    }

    static let reasonLimit = 500

    /// The reason the other side reads (ReasonDialog on the site): a choice is
    /// required; «Другое» needs its own words; a choice with details is sent
    /// as «choice: details».
    static func reason(choice: String?, isOther: Bool, details: String) -> Result<String, ReasonProblem> {
        let details = details.trimmingCharacters(in: .whitespacesAndNewlines)
        let text: String
        if isOther {
            guard !details.isEmpty else { return .failure(.describeReason) }
            text = details
        } else {
            guard let choice, !choice.isEmpty else { return .failure(.chooseReason) }
            text = details.isEmpty ? choice : "\(choice): \(details)"
        }
        return text.count > reasonLimit ? .failure(.tooLong) : .success(text)
    }
}

// MARK: - Departures

enum DepartureRules {
    static let minSeats = 1
    static let maxSeats = 500
    /// Dates added at once.
    static let seriesLimit = 120

    static func seatsValid(_ seats: Int) -> Bool {
        (minSeats...maxSeats).contains(seats)
    }

    /// A plain calendar for yyyy-MM-dd arithmetic: a departure is a day, not a
    /// moment, so the phone's time zone never moves it.
    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        return calendar
    }()

    static func date(_ day: String) -> Date? {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    static func day(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func day(_ day: String, adding days: Int) -> String {
        guard let date = date(day), let moved = calendar.date(byAdding: .day, value: days, to: date) else { return day }
        return self.day(moved)
    }

    /// Every date from `from` to `to` that falls on one of `weekdays`
    /// (0 — Sunday … 6 — Saturday, as the site), at most `limit + 1` of them:
    /// one over the limit tells the form «слишком много» (seriesDates in
    /// src/lib/departures.ts).
    static func seriesDates(from: String, to: String, weekdays: Set<Int>, limit: Int = seriesLimit) -> [String] {
        guard !weekdays.isEmpty, var cursor = date(from), let end = date(to), cursor <= end else { return [] }
        var out: [String] = []
        while cursor <= end, out.count <= limit {
            // Calendar's weekday: 1 — Sunday.
            if weekdays.contains(calendar.component(.weekday, from: cursor) - 1) { out.append(day(cursor)) }
            guard let next = calendar.date(byAdding: .day, value: 1, to: cursor) else { break }
            cursor = next
        }
        return out
    }

    /// The nearest departure that has not passed, among several tours.
    static func nearest(_ all: [OrganizerDepartures]) -> (tour: OrganizerDepartures.Tour, departure: OrganizerDeparture)? {
        all.flatMap { entry in entry.departures.filter { !$0.past }.map { (tour: entry.tour, departure: $0) } }
            .min { $0.departure.starts_on < $1.departure.starts_on }
    }
}

// MARK: - Tours

enum TourRules {
    /// «Показать»: only a tour the organizer hid themselves, that was
    /// published before and has not been edited since (src/routes/
    /// organizer._cabinet.tours.index.tsx).
    static func canShow(_ tour: OrganizerTour) -> Bool {
        tour.status == .hidden && tour.published_at != nil && !tour.edited_after_review
            && tour.admin_hidden_reason == nil
    }

    static func canHide(_ tour: OrganizerTour) -> Bool { tour.status == .published }

    /// «Опубликовать» sends a tour to moderation.
    static func canSubmit(_ tour: OrganizerTour) -> Bool {
        tour.status == .draft || tour.status == .rejected
    }

    /// The statistics exist for a tour that is or was in the catalogue.
    static func hasStats(_ tour: OrganizerTour) -> Bool {
        tour.status == .published || tour.published_at != nil
    }

    static func hasDepartures(_ tour: OrganizerTour) -> Bool { tour.format == "group" }
}

// MARK: - Flags

enum FlagRules {
    /// Whether a flag is on for this person, from what the app can know. The
    /// site also turns a «percent» flag on for a share of visitors by a cookie;
    /// the app has no such cookie, so below 100 % the flag is on for the staff
    /// only (docs/flags.md).
    static func isOn(_ flag: SiteFlagValue?, isStaff: Bool, language: String) -> Bool {
        switch flag {
        case .plain(let on):
            return on
        case .rollout(let rollout):
            if let langs = rollout.langs, !langs.isEmpty, !langs.contains(language) { return false }
            switch rollout.audience {
            case "all": return true
            case "staff": return isStaff
            case "percent": return isStaff || (rollout.percent ?? 0) >= 100
            default: return false
            }
        case .unknown, nil:
            return false
        }
    }
}

// MARK: - Words

enum PluralForm: String {
    case one, few, many

    /// Russian has three forms (1 заявка, 2 заявки, 5 заявок), English two,
    /// Kyrgyz one after a number.
    static func of(_ n: Int, language: String) -> PluralForm {
        let n = abs(n)
        switch language {
        case "ru":
            let d = n % 10, h = n % 100
            if d == 1, h != 11 { return .one }
            if (2...4).contains(d), !(12...14).contains(h) { return .few }
            return .many
        case "en":
            return n == 1 ? .one : .many
        default:
            return .many
        }
    }
}

enum WaitTime: Equatable {
    case minutes(Int)
    case hours(Int)

    /// «14 мин», «3 ч»: under an hour in minutes, then in whole hours
    /// (ResponseTimeCard on the site).
    static func of(minutes: Double) -> WaitTime {
        let rounded = Int(minutes.rounded())
        return rounded < 60 ? .minutes(max(1, rounded)) : .hours(Int((minutes / 60).rounded()))
    }
}

enum PhoneRules {
    /// The digits of a phone for a call or a WhatsApp link; nil when there is
    /// nothing to dial (a deleted account has no phone).
    static func digits(_ phone: String) -> String? {
        let digits = phone.filter(\.isNumber)
        return digits.count >= 5 ? digits : nil
    }
}

enum WhatsAppRules {
    /// The first message to a traveller, in the language they booked in
    /// (booking.whatsappText in src/i18n: the same words as the site).
    static func greeting(language: String, name: String, organizer: String, tour: String, date: String) -> String {
        switch language {
        case "en":
            "Hello, \(name)! This is \(organizer) from Tourricon about your request for the tour “\(tour)” on \(date)."
        case "ky":
            "Саламатсызбы, \(name)! Бул \(organizer), Tourricon. «\(tour)» туруна калтырган өтүнмөңүз боюнча жазып жатам (күнү: \(date))."
        default:
            "Здравствуйте, \(name)! Это \(organizer) из Tourricon по вашей заявке на тур «\(tour)» на \(date)."
        }
    }

    static func link(phone: String, text: String) -> URL? {
        guard let digits = PhoneRules.digits(phone) else { return nil }
        var parts = URLComponents(string: "https://wa.me/\(digits)")
        parts?.queryItems = [URLQueryItem(name: "text", value: text)]
        return parts?.url
    }
}
