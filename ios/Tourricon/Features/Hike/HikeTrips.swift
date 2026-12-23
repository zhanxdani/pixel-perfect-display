import Foundation

/// One of the traveller's own bookings that is still ahead, as the tab keeps
/// it on the phone: enough to show the trip without a network.
struct HikeTrip: Codable, Identifiable, Equatable, Sendable {
    struct Day: Codable, Equatable, Sendable {
        var number: Int
        var title: String?
        var text: String?
    }

    var id: String { bookingID }
    var bookingID: String
    /// "new" (waits for the organizer) or "accepted" (confirmed).
    var status: String
    /// yyyy-MM-dd, a day in Bishkek. The database keeps no meeting time.
    var date: String
    var people: Int?
    var tourSlug: String?
    var tourTitle: String
    /// The meeting place: the tour's start point.
    var startPoint: String?
    /// The organizer's name: the guide the traveller writes to.
    var organizer: String?
    /// The programme by days and «что взять», once the tour's page was read.
    var days: [Day] = []
    var bring: [String] = []
    /// The tour's page was read. Optional: a copy kept by an older version of
    /// the app has no such mark.
    var pageRead: Bool?

    var isConfirmed: Bool { status == "accepted" }
    /// The page was read and the organizer wrote neither a programme nor what
    /// to bring: nothing more will come, so nothing is promised.
    var hasNoProgramme: Bool { pageRead == true && days.isEmpty && bring.isEmpty }
}

/// What the person added to a trip on this phone: ticks of the checklist and
/// the meeting time the guide named. Never sent anywhere.
struct HikeTripNote: Equatable, Sendable {
    var bookingID: String
    /// Keys of the ticked lines (HikeChecklist.key).
    var ticks: Set<String> = []
    /// Minutes from midnight in Bishkek; nil — not set.
    var meetingMinutes: Int?
}

enum HikeChecklist {
    static func key(day: Int) -> String { "day:\(day)" }
    static func key(bring item: String) -> String { "bring:\(item)" }
}

// MARK: - Reading from the server

/// Confirmed trips that are still ahead, with the meeting place and the
/// organizer (docs/push.md, «Время встречи для напоминаний»).
struct HikeMyTrips: RpcFunction {
    struct Row: Decodable, Sendable {
        struct Tour: Decodable, Sendable {
            var slug: String?
            var title: String?
        }

        var booking_id: String
        var date: String
        var tour: Tour?
        var start_point: String?
        var organizer: String?
    }

    static let name = "my_trip_reminders"
    typealias Answer = [Row]?
    var p_lang: String
}

/// A booking's own row: the database shows a person only their own.
struct HikeBookingRow: Decodable, Sendable {
    struct Tour: Decodable, Sendable {
        var title: String?
        var slug: String?
    }

    var id: String
    var status: String
    var desired_date: String
    var participants_count: Int?
    var tours: Tour?
}

/// The part of a tour's page the checklist is made of.
struct HikeTourPage: RpcFunction {
    struct Page: Decodable, Sendable {
        struct Tour: Decodable, Sendable {
            var what_to_bring: [String]?
        }

        struct Day: Decodable, Sendable {
            var day_number: Int
            var title: String?
            var description: String?
        }

        var tour: Tour?
        var days: [Day]?
    }

    static let name = "get_tour_page"
    typealias Answer = Page?
    var p_slug: String
    var p_lang: String
}

enum HikeTripsAPI {
    /// The person's bookings that wait for an answer or are confirmed, from today on.
    static func bookings(userID: String, today: String) async throws -> [HikeBookingRow] {
        try await Backend.client
            .from("bookings")
            .select("id, status, desired_date, participants_count, tours(title, slug)")
            .eq("tourist_id", value: userID)
            .in("status", values: ["new", "accepted"])
            .gte("desired_date", value: today)
            .order("desired_date", ascending: true)
            .limit(30)
            .execute()
            .value
    }
}

// MARK: - Rules

/// How the answers of the server become the kept trips. No network here.
enum HikeTripsRules {
    /// The checklist is read for this many nearest confirmed trips.
    static let detailedTrips = 3

    /// The bookings and the confirmed trips put together: nearest first. What
    /// was read before (programme, «что взять») stays with its booking.
    /// `bookings` nil: that request failed, the confirmed trips are still shown.
    static func merge(
        bookings: [HikeBookingRow]?, confirmed: [HikeMyTrips.Row], kept: [HikeTrip], today: String
    ) -> [HikeTrip] {
        var trips: [String: HikeTrip] = [:]
        let old = Dictionary(kept.map { ($0.bookingID, $0) }, uniquingKeysWith: { first, _ in first })
        if let bookings {
            for row in bookings {
                trips[row.id] = HikeTrip(
                    bookingID: row.id, status: row.status, date: String(row.desired_date.prefix(10)),
                    people: row.participants_count, tourSlug: row.tours?.slug, tourTitle: row.tours?.title ?? ""
                )
            }
        } else {
            // Requests that waited for an answer are kept as they were.
            for trip in kept where !trip.isConfirmed { trips[trip.bookingID] = trip }
        }
        for row in confirmed {
            var trip = trips[row.booking_id] ?? HikeTrip(
                bookingID: row.booking_id, status: "accepted", date: String(row.date.prefix(10)), tourTitle: ""
            )
            trip.status = "accepted"
            trip.date = String(row.date.prefix(10))
            // The title here is in the app's language; the booking's row has the original.
            if let title = row.tour?.title, !title.isEmpty { trip.tourTitle = title }
            if let slug = row.tour?.slug, !slug.isEmpty { trip.tourSlug = slug }
            trip.startPoint = row.start_point.flatMap { $0.isEmpty ? nil : $0 }
            trip.organizer = row.organizer.flatMap { $0.isEmpty ? nil : $0 }
            trips[row.booking_id] = trip
        }
        return upcoming(trips.values.map { trip in
            var trip = trip
            if let before = old[trip.bookingID], before.tourSlug == trip.tourSlug {
                trip.days = before.days
                trip.bring = before.bring
                trip.pageRead = before.pageRead
                if trip.people == nil { trip.people = before.people }
            }
            return trip
        }, today: today)
    }

    /// The trips from today on, nearest first. Also applied to the kept copy
    /// when there is no network: yesterday's trip leaves the tab by itself.
    static func upcoming(_ trips: [HikeTrip], today: String) -> [HikeTrip] {
        trips.filter { $0.date >= today }.sorted {
            $0.date != $1.date ? $0.date < $1.date : $0.bookingID < $1.bookingID
        }
    }

    /// «Ближайший тур»: the nearest confirmed trip.
    static func nearest(_ trips: [HikeTrip]) -> HikeTrip? { trips.first(where: \.isConfirmed) }
}
