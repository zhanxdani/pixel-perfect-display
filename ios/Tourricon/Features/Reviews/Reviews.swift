import Foundation
import Observation
import Supabase

// Reviews of the person's own trips (docs/ios-reviews.md): the same database
// functions and the same rules as the site's (src/lib/reviews.ts). Nothing new
// is stored in the database.

/// A booking that has, or soon will have, something to review.
struct ReviewTrip: Decodable, Equatable, Identifiable, Sendable {
    struct Tour: Decodable, Equatable, Sendable {
        struct Media: Decodable, Equatable, Sendable {
            let url: String
            let is_cover: Bool?
            let sort_order: Int?
        }

        let title: String?
        let duration_hours: Double?
        let tour_media: [Media]?

        /// The cover first, then by order (sortMedia on the site).
        var cover: String? {
            tour_media?.min {
                let (a, b) = ($0.is_cover ?? false, $1.is_cover ?? false)
                return a != b ? a : ($0.sort_order ?? 0) < ($1.sort_order ?? 0)
            }?.url
        }
    }

    let id: String
    let status: String
    let desired_date: String
    let created_at: String
    let status_changed_at: String?
    /// nil: the tour is no longer on the site.
    let tours: Tour?

    var title: String { tours?.title.flatMap { $0.isEmpty ? nil : $0 } ?? ToursText.string("booking.tourUnavailable") }

    var cover: String? { tours?.cover }

    /// The day after the trip's last one, in Bishkek: when it is over.
    var over: Date? {
        guard let start = HikeDates.start(of: desired_date) else { return nil }
        return HikeDates.calendar.date(byAdding: .day, value: Trip.days(hours: tours?.duration_hours), to: start)
    }

    /// Nobody has said yet that the trip took place: the review says it.
    var needsCompletion: Bool { status == "accepted" }
}

/// A review the person has written.
struct MyReview: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let booking_id: String
    let rating: Int
    let text: String?
    let organizer_reply: String?
    /// "published" or "hidden" (by a moderator).
    let status: String
    let created_at: String
    /// nil: the tour is no longer on the site.
    var tours: ReviewTrip.Tour?
}

struct CreateReview: RpcFunction {
    static let name = "create_review"
    typealias Answer = NoAnswer
    var booking_id: String
    var rating: Int
    var text: String
}

/// The trips of friends the person gathers or goes to, only what a review asks: the group's bookings.
struct GroupTripBookings: Decodable, Sendable {
    struct Booking: Decodable, Sendable { let id: String }
    let is_host: Bool
    /// The main one: the review is on it.
    let booking_id: String?
    /// With the additions; only for the one who gathers.
    let bookings: [Booking]?
}

struct MyGroupTrips: RpcFunction {
    static let name = "my_group_trips"
    typealias Answer = [GroupTripBookings]?
}

struct UpdateReview: RpcFunction {
    static let name = "update_review"
    typealias Answer = NoAnswer
    var review_id: String
    var rating: Int
    var text: String
}

enum ReviewReads {
    /// The confirmed and the completed bookings: the database shows a person only their own.
    static func trips(userID: String) async throws -> [ReviewTrip] {
        try await Backend.client
            .from("bookings")
            .select(
                "id, status, desired_date, created_at, status_changed_at, "
                    + "tours(title, duration_hours, tour_media(url, is_cover, sort_order))"
            )
            .eq("tourist_id", value: userID)
            .in("status", values: ["accepted", "completed"])
            .order("desired_date", ascending: false)
            .limit(50)
            .execute()
            .value
    }

    /// None when the server refuses (the section of friends is closed): only a lost connection is a failure.
    static func groups() async throws -> [GroupTripBookings] {
        do {
            return try await rpc(MyGroupTrips()) ?? []
        } catch where !RpcFailure.isOffline(error) {
            return []
        }
    }

    static func mine(userID: String) async throws -> [MyReview] {
        try await Backend.client
            .from("reviews")
            .select(
                "id, booking_id, rating, text, organizer_reply, status, created_at, "
                    + "tours(title, duration_hours, tour_media(url, is_cover, sort_order))"
            )
            .eq("tourist_id", value: userID)
            .order("created_at", ascending: false)
            .execute()
            .value
    }
}

// MARK: - Rules

/// What may be reviewed and when. The database decides; these say it in advance.
enum TripReviewRules {
    /// create_review(): up to 60 days after the trip was marked as done.
    static let window: TimeInterval = 60 * 24 * 3600
    /// update_review(): 7 days after the publication.
    static let editWindow: TimeInterval = 7 * 24 * 3600
    static let length = 20...2000

    /// A completed trip, or a confirmed one that is over: its review also marks it as done.
    static func canReview(_ trip: ReviewTrip, now: Date) -> Bool {
        let since = trip.needsCompletion ? trip.over : date(trip.status_changed_at ?? trip.created_at)
        guard let since, trip.needsCompletion || trip.status == "completed" else { return false }
        return since <= now && now.timeIntervalSince(since) <= window
    }

    /// Without the additions to a group of friends (useGroupAdditionIds on the
    /// site): the trip has one review, and create_review() refuses the others.
    static func withoutAdditions(_ trips: [ReviewTrip], groups: [GroupTripBookings]) -> [ReviewTrip] {
        let additions = Set(groups.filter(\.is_host).flatMap { group in
            (group.bookings ?? []).map(\.id).filter { $0 != group.booking_id }
        })
        return trips.filter { !additions.contains($0.id) }
    }

    static func canEdit(_ review: MyReview, now: Date) -> Bool {
        guard let end = editEnd(review) else { return false }
        return now <= end
    }

    static func editEnd(_ review: MyReview) -> Date? { date(review.created_at)?.addingTimeInterval(editWindow) }

    /// The trip to ask about: the latest one without a review that was not put off.
    static func next(_ trips: [ReviewTrip], reviewed: Set<String>, later: Set<String>, now: Date) -> ReviewTrip? {
        trips.filter { !reviewed.contains($0.id) && !later.contains($0.id) && canReview($0, now: now) }
            .max { $0.desired_date < $1.desired_date }
    }

    static func clean(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// Characters as the database counts them (char_length): an emoji may be several.
    static func count(_ text: String) -> Int { clean(text).unicodeScalars.count }

    static func isReady(rating: Int, text: String) -> Bool { (1...5).contains(rating) && length.contains(count(text)) }

    static func date(_ timestamp: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return withFraction.date(from: timestamp) ?? ISO8601DateFormatter().date(from: timestamp)
    }
}

// MARK: - The model

/// The person's trips and their reviews: one for the «В походе» tab, the
/// booking's page and the reminders, so a review written in one place is known
/// in the others at once.
@MainActor
@Observable
final class ReviewsModel {
    static let shared = ReviewsModel()

    /// What is written but not published yet, kept on the phone only.
    struct Draft: Codable, Equatable {
        var rating: Int
        var text: String
    }

    private(set) var trips: [ReviewTrip] = []
    /// By booking.
    private(set) var reviews: [String: MyReview] = [:]
    /// «Не сейчас»: not asked about again on «В походе».
    private(set) var later: Set<String> = []

    @ObservationIgnored private var account: String?
    @ObservationIgnored private var loadedAt: Date?
    @ObservationIgnored private let defaults: UserDefaults

    /// Everything the section keeps on the phone starts with this.
    nonisolated static let prefix = "review."
    private static let laterKey = "\(prefix)later"

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    /// For previews and tests: no network.
    init(trips: [ReviewTrip], reviews: [MyReview] = [], defaults: UserDefaults) {
        self.defaults = defaults
        self.trips = trips
        self.reviews = Self.byBooking(reviews)
        loadedAt = .distantFuture
    }

    private static func byBooking(_ reviews: [MyReview]) -> [String: MyReview] {
        Dictionary(reviews.map { ($0.booking_id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    // MARK: Reading

    /// The trip «Как прошёл тур?» is about now.
    func ask(now: Date = Date()) -> ReviewTrip? {
        TripReviewRules.next(trips, reviewed: Set(reviews.keys), later: later, now: now)
    }

    /// The same for one booking, put off or not.
    func ask(bookingID: String, now: Date = Date()) -> ReviewTrip? {
        guard reviews[bookingID] == nil, let trip = trips.first(where: { $0.id == bookingID }) else { return nil }
        return TripReviewRules.canReview(trip, now: now) ? trip : nil
    }

    /// Every trip that may be reviewed now, put off or not, the latest first.
    func waiting(now: Date = Date()) -> [ReviewTrip] {
        trips.filter { reviews[$0.id] == nil && TripReviewRules.canReview($0, now: now) }
            .sorted { $0.desired_date > $1.desired_date }
    }

    /// The person's reviews, newest first.
    var written: [MyReview] { reviews.values.sorted { $0.created_at > $1.created_at } }

    func trip(_ bookingID: String) -> ReviewTrip? { trips.first { $0.id == bookingID } }

    /// Reads the trips, the reviews and the groups: all or nothing, so nobody is
    /// asked about a trip they have reviewed or may not review. Without `force` no more often than
    /// every five minutes. False: the server did not answer.
    @discardableResult
    func load(account: String?, force: Bool = false) async -> Bool {
        if self.account != account {
            trips = []
            reviews = [:]
            loadedAt = nil
            self.account = account
            later = Set(defaults.stringArray(forKey: Self.laterKey) ?? [])
        }
        guard let account else { return false }
        if !force, let loadedAt, Date().timeIntervalSince(loadedAt) < 5 * 60 { return true }
        do {
            async let trips = ReviewReads.trips(userID: account)
            async let reviews = ReviewReads.mine(userID: account)
            async let groups = ReviewReads.groups()
            let found = try await (trips, reviews, groups)
            guard self.account == account else { return false }
            self.trips = TripReviewRules.withoutAdditions(found.0, groups: found.2)
            self.reviews = Self.byBooking(found.1)
            loadedAt = Date()
            return true
        } catch {
            return false
        }
    }

    // MARK: Writing

    /// «Не сейчас»: the older trips are put off with this one, or the answer
    /// would only bring the next question. A trip that ends later asks again.
    func putOff(_ trip: ReviewTrip, now: Date = Date()) {
        let quiet = Set(trips.filter { TripReviewRules.canReview($0, now: now) }.map(\.id)).union([trip.id])
        later.formUnion(quiet)
        defaults.set(Array(later), forKey: Self.laterKey)
        for id in quiet { ReviewReminderCenter.remove(bookingID: id) }
    }

    /// Publishes a review. A trip nobody has marked as done is marked first:
    /// the form says so. Returns the words of a failure.
    func publish(_ trip: ReviewTrip, rating: Int, text: String) async -> String? {
        do {
            if trip.needsCompletion, self.trip(trip.id)?.needsCompletion ?? true {
                do {
                    _ = try await rpc(ToursChangeBookingStatus(booking_id: trip.id, new_status: "completed", reason: nil))
                } catch where !RpcFailure.isOffline(error) {
                    // The organizer may have marked it a minute ago; if not, the review itself is refused with the reason.
                }
            }
            _ = try await rpc(CreateReview(booking_id: trip.id, rating: rating, text: TripReviewRules.clean(text)))
        } catch {
            await load(account: account, force: true)
            // The first answer was lost on the way: the review is there.
            guard reviews[trip.id] != nil else { return ReviewText.failure(error) }
        }
        keep(nil, for: trip.id)
        ReviewReminderCenter.remove(bookingID: trip.id)
        await load(account: account, force: true)
        return nil
    }

    func save(_ review: MyReview, rating: Int, text: String) async -> String? {
        do {
            _ = try await rpc(UpdateReview(review_id: review.id, rating: rating, text: TripReviewRules.clean(text)))
        } catch {
            return ReviewText.failure(error)
        }
        await load(account: account, force: true)
        return nil
    }

    // MARK: On the phone

    nonisolated static func draftKey(_ bookingID: String) -> String { "\(prefix)draft.\(bookingID)" }

    func draft(of bookingID: String) -> Draft? {
        defaults.data(forKey: Self.draftKey(bookingID)).flatMap { try? JSONDecoder().decode(Draft.self, from: $0) }
    }

    func keep(_ draft: Draft?, for bookingID: String) {
        let key = Self.draftKey(bookingID)
        guard let draft, draft.rating > 0 || !TripReviewRules.clean(draft.text).isEmpty else {
            defaults.removeObject(forKey: key)
            return
        }
        if let data = try? JSONEncoder().encode(draft) { defaults.set(data, forKey: key) }
    }

    /// Sign-out: nothing of the person stays on the phone (PersonalData). A
    /// draft may be older than this launch.
    func forget() {
        trips = []
        reviews = [:]
        later = []
        account = nil
        loadedAt = nil
        defaults.removeKeys(startingWith: Self.prefix)
        ReviewReminderCenter.clear()
    }
}

// MARK: - Words

enum ReviewText {
    static let table = "Reviews"

    static func string(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    static func string(_ key: String, _ values: [String: String]) -> String {
        values.reduce(string(key)) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }

    /// The words for a refusal of the database, by its code or its hint.
    static func failure(_ error: Error) -> String {
        if RpcFailure.isOffline(error) { return ToursText.string("error.offline") }
        for code in ToursFailure.codes(error) {
            let key = "error.\(code)"
            let text = string(key)
            if text != key { return text }
        }
        return ToursText.string("error.generic")
    }
}
