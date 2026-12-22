import Foundation

/// The booking request as the person fills it in, and the site's rules for it
/// (src/components/booking/BookingSheet.tsx, docs/departures.md). No screen
/// and no network here: the rules are tested on their own.
struct BookingForm: Equatable {
    enum Field: Hashable { case name, phone, email, date, comment }

    static let commentLimit = 1000
    /// A tour without a group size takes up to this many people in a request.
    static let defaultMax = 50

    var name = ""
    var phone = ""
    var email = ""
    /// The chosen departure.
    var departureID: String?
    /// «Другая дата» is chosen (or the tour has no departures at all).
    var ownDate = false
    var date: Date?
    var participants = 1
    var comment = ""

    // MARK: What the tour allows

    /// The tour and its dates, as far as the form cares.
    struct Tour: Equatable {
        var id: String
        var maxParticipants: Int?
        var departures: TourDepartures = .none

        /// Departures are shown: the person picks one of them first.
        var hasDepartures: Bool { !departures.departures.isEmpty }
        /// «Другая дата» is offered.
        var allowsOwnDate: Bool { departures.allow_custom_date }
        /// Booked only on its departures, and none of them has a seat:
        /// «Свободных выездов пока нет», no form.
        var noDates: Bool { departures.departuresOnly && !departures.hasOpen }
    }

    /// The form as it opens: the first open departure when the tour has
    /// departures, a date of one's own otherwise.
    init(tour: Tour, name: String = "", phone: String = "", email: String = "", departureID: String? = nil) {
        self.name = name
        self.phone = phone
        self.email = email
        if tour.hasDepartures {
            let open = tour.departures.departures.filter(\.isOpen)
            self.departureID = open.first { $0.id == departureID }?.id ?? open.first?.id
            ownDate = self.departureID == nil && tour.allowsOwnDate
        } else {
            ownDate = true
        }
    }

    func departure(in tour: Tour) -> TourDeparture? {
        guard !ownDate, let departureID else { return nil }
        return tour.departures.departures.first { $0.id == departureID && $0.isOpen }
    }

    /// The most people a request can be for: the tour's group size, and on a
    /// departure no more than the seats it has left.
    func maxParticipants(in tour: Tour) -> Int {
        let tourMax = max(1, tour.maxParticipants ?? Self.defaultMax)
        guard let departure = departure(in: tour) else { return tourMax }
        return max(1, min(tourMax, departure.seats_left))
    }

    /// The number of people stays within what the chosen date allows.
    mutating func clamp(in tour: Tour) {
        participants = min(max(1, participants), maxParticipants(in: tour))
    }

    mutating func choose(departure id: String, in tour: Tour) {
        departureID = id
        ownDate = false
        clamp(in: tour)
    }

    mutating func chooseOwnDate(in tour: Tour) {
        ownDate = true
        clamp(in: tour)
    }

    // MARK: The date of one's own

    /// The earliest day of a request: tomorrow.
    static func earliestDate(now: Date = Date()) -> Date { ToursFormat.tomorrow(now) }

    /// A day of one's own is from tomorrow on and is not a departure's day
    /// (that one is booked as the departure).
    static func isAllowed(ownDate date: Date, in tour: Tour, now: Date = Date()) -> Bool {
        guard date >= earliestDate(now: now) else { return false }
        let day = ToursFormat.iso(date)
        return !tour.departures.departures.contains { $0.starts_on == day }
    }

    // MARK: Checks

    /// «+996 555 123 456»: digits, spaces, brackets and dashes, 7–15 digits
    /// (isPhone in src/lib/phone.ts).
    static func isPhone(_ value: String) -> Bool {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.range(of: #"^\+?[\d\s()-]{7,24}$"#, options: .regularExpression) != nil else { return false }
        let digits = text.filter(\.isNumber).count
        return (7...15).contains(digits)
    }

    static func isEmail(_ value: String) -> Bool {
        value.trimmingCharacters(in: .whitespacesAndNewlines)
            .range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil
    }

    /// An address the site makes for an account without an email (a sign-in
    /// by Telegram or WhatsApp): not offered as the contact email.
    static func isServiceEmail(_ value: String?) -> Bool {
        (value ?? "").trimmingCharacters(in: .whitespaces).lowercased().hasSuffix("@users.tourricon.app")
    }

    /// The address offered in the form (contactEmail in src/lib/auth.tsx): the
    /// organizer writes to it from their own mailbox, and Apple returns such
    /// letters to a hidden address. The person types one they read.
    static func contactEmail(_ account: String?) -> String {
        guard let account, !isServiceEmail(account), !TravellerRules.isRelayEmail(account) else { return "" }
        return account
    }

    /// What is wrong, as keys of Tours.strings by field; empty — the request
    /// can be sent.
    func problems(in tour: Tour, now: Date = Date()) -> [Field: String] {
        var out: [Field: String] = [:]
        if name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { out[.name] = "app.booking.nameRequired" }
        let phone = phone.trimmingCharacters(in: .whitespacesAndNewlines)
        if phone.isEmpty {
            out[.phone] = "booking.phoneRequired"
        } else if !Self.isPhone(phone) {
            out[.phone] = "booking.phoneInvalid"
        }
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines)
        if !email.isEmpty, !Self.isEmail(email) { out[.email] = "app.booking.emailInvalid" }
        if ownDate {
            if let date {
                if !Self.isAllowed(ownDate: date, in: tour, now: now) { out[.date] = "booking.errors.invalid_date" }
            } else {
                out[.date] = "booking.dateRequired"
            }
        } else if departure(in: tour) == nil {
            out[.date] = "booking.departures.pickRequired"
        }
        if comment.trimmingCharacters(in: .whitespacesAndNewlines).count > Self.commentLimit {
            out[.comment] = "booking.commentTooLong"
        }
        return out
    }

    // MARK: Sending

    enum Request: Equatable {
        case departure(BookDeparture)
        case ownDate(CreateBooking)
    }

    /// The call that sends the request; nil while something is wrong.
    func request(in tour: Tour, now: Date = Date()) -> Request? {
        guard problems(in: tour, now: now).isEmpty else { return nil }
        func filled(_ value: String) -> String? {
            let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
            return text.isEmpty ? nil : text
        }
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let phone = phone.trimmingCharacters(in: .whitespacesAndNewlines)
        let count = min(max(1, participants), maxParticipants(in: tour))
        if let departure = departure(in: tour) {
            return .departure(BookDeparture(
                p_departure_id: departure.id, contact_name: name, contact_phone: phone,
                contact_email: filled(email), participants_count: count, comment: filled(comment)
            ))
        }
        guard ownDate, let date else { return nil }
        return .ownDate(CreateBooking(
            tour_id: tour.id, contact_name: name, contact_phone: phone, contact_email: filled(email),
            desired_date: ToursFormat.iso(date), participants_count: count, comment: filled(comment)
        ))
    }

    /// «2 чел. × 2 500 = 5 000 сом»; nil for a tour without a price.
    static func summary(participants: Int, priceSom: Double) -> String? {
        guard priceSom > 0 else { return nil }
        return ToursText.string("booking.summary", [
            "count": String(participants),
            "price": ToursFormat.number(priceSom),
            "total": ToursFormat.number(priceSom * Double(participants)),
        ])
    }
}

/// What a traveller may do with their own booking (touristActions on the
/// site): cancel while it is new or accepted; «Тур состоялся» once the day of
/// an accepted one has come.
enum BookingActions {
    static func canCancel(status: String) -> Bool { status == "new" || status == "accepted" }

    static func canComplete(status: String, desiredDate: String, today: String = ToursFormat.today()) -> Bool {
        status == "accepted" && !desiredDate.isEmpty && today >= String(desiredDate.prefix(10))
    }

    /// «Изменились планы: …», or the person's own words for «Другое»; nil while
    /// «Другое» has no details. Not longer than the database takes.
    static func reason(choice: String?, other: Bool, details: String) -> String? {
        let details = details.trimmingCharacters(in: .whitespacesAndNewlines)
        if other {
            guard !details.isEmpty else { return nil }
            return String(details.prefix(500))
        }
        guard let choice, !choice.isEmpty else { return nil }
        return String((details.isEmpty ? choice : "\(choice): \(details)").prefix(500))
    }

    static func tone(of status: String) -> StatusPill.Tone {
        switch status {
        case "new": .warning
        case "accepted": .good
        case "completed": .accent
        case "rejected": .bad
        default: .neutral
        }
    }
}
