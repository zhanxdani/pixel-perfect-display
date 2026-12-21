import Foundation

/// One confirmed booking as a ticket: exactly what the database function
/// my_tour_tickets gives (supabase/migrations/20261218150000_cc_wallet_tickets.sql).
/// The pass in Wallet is built on the server from the same fields.
struct WalletTicket: Codable, Hashable, Identifiable, Sendable {
    struct Tour: Codable, Hashable, Sendable {
        var slug: String
        var title: String
    }

    struct Meeting: Codable, Hashable, Sendable {
        /// The meeting point as the organizer wrote it.
        var place: String?
        /// «07:30» on the clock of the meeting point; nil — the organizer gave no hour.
        var time: String?
        var time_zone: String
        /// Midnight of the trip's date at the meeting point.
        var day_starts_at: Date
        var starts_at: Date?
        var lat: Double?
        var lng: Double?
    }

    struct Organizer: Codable, Hashable, Sendable {
        var name: String?
        var phone: String?
        var whatsapp: String?
        var telegram: String?
    }

    var booking_id: String
    var reference: String
    /// «2027-07-12»
    var date: String
    var people: Int
    var traveller: String?
    var tour: Tour
    var duration_hours: Double?
    var meeting: Meeting
    var ends_at: Date?
    var organizer: Organizer
    /// Changes when anything the ticket shows may have changed.
    var version: String

    var id: String { booking_id }

    // MARK: The day of the tour

    /// The moment the tour is over, as far as the phone can tell: its end when
    /// the hour and the duration are known, else the end of its day.
    var end: Date { ends_at ?? meeting.day_starts_at.addingTimeInterval(24 * 3600) }

    /// Is `now` the tour's day: from midnight at the meeting point to the end.
    func isToday(at now: Date) -> Bool { now >= meeting.day_starts_at && now < end }

    /// What the Live Activity shows at `now`; nil — it is not the tour's day.
    func phase(at now: Date) -> TourActivityAttributes.ContentState.Phase? {
        guard isToday(at: now) else { return nil }
        guard let start = meeting.starts_at else { return .today }
        return now < start ? .waiting : .onTour
    }

    /// The ticket to show a Live Activity for: the one of today whose meeting
    /// is nearest, a tour that is already on before one that only starts later.
    static func ofToday(_ tickets: [WalletTicket], at now: Date) -> WalletTicket? {
        tickets
            .filter { $0.isToday(at: now) }
            .min { ($0.meeting.starts_at ?? $0.meeting.day_starts_at) < ($1.meeting.starts_at ?? $1.meeting.day_starts_at) }
    }

    // MARK: Reading the database's answer

    /// The database writes moments as «2027-07-12T01:30:00+00:00», with a
    /// fraction of a second when there is one.
    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let raw = try decoder.singleValueContainer().decode(String.self)
            if let date = WalletTicket.moment(raw) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "not a moment: \(raw)"))
        }
        return decoder
    }()

    static let encoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(ISO8601DateFormatter().string(from: date))
        }
        return encoder
    }()

    static func moment(_ raw: String) -> Date? {
        let plain = ISO8601DateFormatter()
        if let date = plain.date(from: raw) { return date }
        let fraction = ISO8601DateFormatter()
        fraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fraction.date(from: raw)
    }
}

/// The caller's accepted bookings as tickets: the trips from yesterday on, or
/// one booking by its id. A booking that is not the caller's, or not accepted,
/// is simply not in the answer.
struct MyTourTickets: RpcFunction {
    static let name = "my_tour_tickets"
    typealias Answer = [WalletTicket]
    var p_lang: String
    var p_booking_id: String?
}

extension WalletTicket {
    /// The date as the phone writes dates: «12 июля 2027 г.».
    var dateText: String {
        let parser = DateFormatter()
        parser.calendar = Calendar(identifier: .gregorian)
        parser.locale = Locale(identifier: "en_US_POSIX")
        parser.timeZone = TimeZone(identifier: "UTC")
        parser.dateFormat = "yyyy-MM-dd"
        guard let day = parser.date(from: date) else { return date }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: AppConfig.language)
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateStyle = .long
        return formatter.string(from: day)
    }

    /// The hour the tour ends, on the clock of the meeting point: «17:30».
    var endTimeText: String? {
        guard let ends_at, meeting.starts_at != nil else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: meeting.time_zone) ?? .current
        formatter.dateFormat = "HH:mm"
        return formatter.string(from: ends_at)
    }

    /// For previews, the tests and the debug run in the simulator
    /// (docs/ios-wallet.md, «Проверка в симуляторе»): a tour that gathers in
    /// `minutes` from `now` and lasts ten hours.
    static func sample(meetingIn minutes: Double = 25, now: Date = .now) -> WalletTicket {
        let start = now.addingTimeInterval(minutes * 60)
        let zone = TimeZone(identifier: "Asia/Bishkek") ?? .current
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let clock = DateFormatter()
        clock.locale = Locale(identifier: "en_US_POSIX")
        clock.timeZone = zone
        clock.dateFormat = "HH:mm"
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US_POSIX")
        day.timeZone = zone
        day.dateFormat = "yyyy-MM-dd"
        return WalletTicket(
            booking_id: "7f100000-0000-4000-8000-000000000011",
            reference: "7F100000",
            date: day.string(from: start),
            people: 2,
            traveller: "Айжан",
            tour: Tour(slug: "ala-kul", title: "Озеро Ала-Куль"),
            duration_hours: 10,
            meeting: Meeting(
                place: "Бишкек, площадь Ала-Тоо", time: clock.string(from: start), time_zone: zone.identifier,
                day_starts_at: calendar.startOfDay(for: start), starts_at: start, lat: 42.8746, lng: 74.5698
            ),
            ends_at: start.addingTimeInterval(10 * 3600),
            organizer: Organizer(name: "Ала-Арча Тур", phone: "+996555000002", whatsapp: nil, telegram: "alaarcha"),
            version: "sample"
        )
    }
}
