import Foundation
import Observation
import Supabase

/// A trip that took place (docs/ios-trip-story.md): a completed tour or an
/// approved hike check-in. Both are read as the app and the site already read
/// them; nothing new is stored in the database.
struct Trip: Codable, Equatable, Identifiable, Sendable {
    enum Source: String, Codable, Sendable { case tour, hike }

    /// The id of the booking or of the check-in.
    let id: String
    let source: Source
    let title: String
    /// "2026-08-21": the first day.
    let day: String
    let days: Int
    /// The place on the stamp: the highest one of the trip, or the only one.
    let place: String?
    /// The kind of a check-in (peak, lake…); nil — a tour.
    let kind: String?
    /// Metres above the sea, of `place`.
    let altitude: Int?

    var year: Int? { HikeDates.day(day)?.year }

    /// «21–23 августа 2026».
    var dates: String { StoryDates.range(from: day, days: days) }

    /// The stamp of this very trip: its own date, not the first visit's.
    var stamp: PassportStamp {
        PassportStamp(
            key: place ?? title, location_id: nil, name: place ?? title, region: nil, first_at: day,
            visits: 1, tours: source == .tour ? 1 : 0, hikes: source == .hike ? 1 : 0, kind: kind
        )
    }
}

// MARK: - Reading

/// A completed booking with its tour's length and places.
struct TripBooking: Decodable, Sendable {
    struct Tour: Decodable, Sendable {
        struct Link: Decodable, Sendable { let locations: Place? }
        let title: String?
        let duration_hours: Double?
        let tour_locations: [Link]?
    }

    struct Place: Decodable, Sendable {
        let name_ru: String
        let name_en: String
        let altitude: Double?

        func name(_ language: String) -> String { language == "en" ? name_en : name_ru }
    }

    let id: String
    let desired_date: String
    /// nil: the tour is no longer on the site, and the database does not show it.
    let tours: Tour?
}

extension Trip {
    /// nil when nothing is left to name the trip by.
    init?(_ booking: TripBooking, passport: Passport, language: String = AppConfig.language) {
        let places = (booking.tours?.tour_locations ?? []).compactMap(\.locations)
        let top = places.max { ($0.altitude ?? 0) < ($1.altitude ?? 0) }
        // The passport remembers the places of a tour that has left the site.
        let place = top?.name(language) ?? passport.stamps.first { $0.first_at == booking.desired_date && $0.tours > 0 }?.name
        let title = booking.tours?.title.flatMap { $0.isEmpty ? nil : $0 }
        guard let name = title ?? place else { return nil }
        self.init(
            id: booking.id, source: .tour, title: name, day: String(booking.desired_date.prefix(10)),
            days: Self.days(hours: booking.tours?.duration_hours), place: place, kind: nil,
            altitude: top?.altitude.flatMap { $0 > 0 ? Int($0) : nil }
        )
    }

    init?(_ claim: MyXpClaim) {
        guard claim.status == "approved", !claim.place.isEmpty else { return nil }
        self.init(
            id: claim.id, source: .hike, title: claim.place, day: String(claim.hike_date.prefix(10)),
            days: max(1, claim.days ?? 1), place: claim.place, kind: claim.kind,
            altitude: claim.altitude.flatMap { $0 > 0 ? $0 : nil }
        )
    }

    /// Nine hours are a day out; 72 hours are three days.
    static func days(hours: Double?) -> Int { max(1, Int(((hours ?? 0) / 24).rounded(.up))) }
}

enum TripReads {
    private static let columns =
        "id, desired_date, tours(title, duration_hours, tour_locations(locations(name_ru, name_en, altitude)))"

    /// The person's completed bookings: the database shows a person only their own.
    static func completed(userID: String) async throws -> [TripBooking] {
        try await Backend.client
            .from("bookings")
            .select(columns)
            .eq("tourist_id", value: userID)
            .eq("status", value: "completed")
            .execute()
            .value
    }
}

/// Every trip of the signed-in person, newest first; kept on the phone per
/// account, as the passport is.
@MainActor @Observable
final class TripsModel {
    private(set) var trips: [Trip] = []
    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    nonisolated static func key(account: String) -> String { "trips.\(account)" }

    /// The person is not signed in any more (PersonalData).
    nonisolated static func forget(defaults: UserDefaults = .standard) {
        defaults.removeKeys(startingWith: "trips.")
    }

    func load(account: String, passport: Passport) async {
        let key = Self.key(account: account)
        if trips.isEmpty, let data = defaults.data(forKey: key), let kept = try? JSONDecoder().decode([Trip].self, from: data) {
            trips = kept
        }
        do {
            async let bookings = TripReads.completed(userID: account)
            async let claims = rpc(MyXpClaims())
            let found = try await Self.sorted(
                bookings.compactMap { Trip($0, passport: passport) } + (claims ?? []).compactMap { Trip($0) }
            )
            // Signed out while the server was answering: nothing is kept.
            guard PhoneOwner().person == account else { return }
            trips = found
            if let data = try? JSONEncoder().encode(found) { defaults.set(data, forKey: key) }
        } catch {
            // No network: what the phone keeps stays on the screen.
        }
    }

    nonisolated static func sorted(_ trips: [Trip]) -> [Trip] {
        trips.sorted { ($0.day, $0.id) > ($1.day, $1.id) }
    }
}

// MARK: - The numbers of a story

/// A number on the card: «3 дня», «3 016 метров», «1 новая область».
struct TripFact: Equatable, Identifiable {
    let value: String
    let label: String
    var id: String { label }

    static func of(_ trip: Trip, passport: Passport) -> [TripFact] {
        var facts = [TripFact(value: ToursFormat.number(trip.days), label: StoryText.plural("fact.days", trip.days))]
        if let altitude = trip.altitude {
            facts.append(TripFact(value: ToursFormat.number(altitude), label: StoryText.plural("fact.metres", altitude)))
        }
        let regions = passport.regions.filter { $0.first_at == trip.day }.count
        let places = passport.stamps.filter {
            $0.first_at == trip.day && (trip.source == .tour ? $0.tours : $0.hikes) > 0
        }.count
        if regions > 0 {
            facts.append(TripFact(value: String(regions), label: StoryText.plural("fact.regions", regions)))
        } else if places > 0 {
            facts.append(TripFact(value: String(places), label: StoryText.plural("fact.places", places)))
        }
        return facts
    }
}

// MARK: - Words and dates

/// The words of Story.strings, with `{name}` blanks.
enum StoryText {
    static let table = "Story"

    static func string(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    static func string(_ key: String, _ values: [String: String]) -> String {
        values.reduce(string(key)) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }

    /// For large letters: «Сон-Куль» stays in one line, and «у» and «в» go with
    /// the word after them.
    static func unbroken(_ text: String) -> String {
        text.replacingOccurrences(of: "(?<=\\p{L})-(?=\\p{L})", with: "\u{2011}", options: .regularExpression)
            .replacingOccurrences(of: "(?<=^|\\s)(\\p{L}{1,2}) ", with: "$1\u{00A0}", options: .regularExpression)
    }

    /// The keys are `key.one`, `key.few`, `key.many`; the number is `{n}`.
    static func plural(_ key: String, _ n: Int) -> String {
        string("\(key).\(PluralForm.of(n, language: AppConfig.language).rawValue)", ["n": ToursFormat.number(n)])
    }
}

enum StoryDates {
    /// «21–23 августа 2026», «21 августа 2026» for one day.
    static func range(from day: String, days: Int, locale: Locale = HikeText.locale) -> String {
        guard let start = HikeDates.start(of: day) else { return day }
        let end = HikeDates.calendar.date(byAdding: .day, value: max(1, days) - 1, to: start) ?? start
        let formatter = DateIntervalFormatter()
        formatter.locale = locale
        formatter.timeZone = HikeDates.bishkek
        formatter.dateTemplate = "dMMMMyyyy"
        return formatter.string(from: start, to: end)
    }
}
