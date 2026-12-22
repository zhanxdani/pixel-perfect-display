import Foundation
import Supabase

// The organizer's cabinet talks to the database through the same functions the
// site calls (src/lib/organizer.ts, booking.ts, departures.ts, participants.ts,
// tours.ts). Property names are the database's own, as in the site's types.

// MARK: - The organizer

/// The signed-in person's organizer profile (get_my_organizer_profile): the
/// cabinet needs its id and name only.
struct OrganizerProfile: Decodable, Sendable, Equatable, Hashable {
    let id: String
    let display_name: String
    let slug: String
}

struct GetMyOrganizerProfile: RpcFunction {
    static let name = "get_my_organizer_profile"
    typealias Answer = [OrganizerProfile]
}

/// organizer_dashboard_stats(): one row.
struct OrganizerStats: Decodable, Sendable, Equatable {
    let published_tours: Int
    let new_bookings: Int
    let bookings_30d: Int
    let total_reviews: Int
    let total_tours: Int
    let average_rating: Double?
}

struct OrganizerDashboardStats: RpcFunction {
    static let name = "organizer_dashboard_stats"
    typealias Answer = [OrganizerStats]
}

/// organizer_response_stats(): the time to answer requests over 30 days
/// (docs/booking-emails.md, «Время ответа»).
struct OrganizerResponseStats: Decodable, Sendable, Equatable {
    let requests: Int
    let answered: Int
    let avg_minutes: Double?
    let median_minutes: Double?
    let waiting_over_day: Int
}

struct OrganizerResponseStatsCall: RpcFunction {
    static let name = "organizer_response_stats"
    typealias Answer = OrganizerResponseStats?
}

// MARK: - Bookings

enum BookingStatus: String, Sendable, Hashable {
    case new, accepted, rejected, completed, cancelled
    /// A status this build does not know: shown, never acted on.
    case other
}

extension BookingStatus: Decodable {
    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = BookingStatus(rawValue: raw) ?? .other
    }
}

/// A booking on one of the organizer's tours, as the site's cabinet reads it
/// (useOrganizerBookings in src/lib/booking.ts).
struct OrganizerBooking: Identifiable, Sendable, Equatable {
    struct Tour: Decodable, Sendable, Equatable {
        let id: String
        let title: String
        let slug: String
        let price_kgs: Double
        let start_point: String?
    }

    let id: String
    let status: BookingStatus
    /// yyyy-MM-dd
    let desired_date: String
    let participants_count: Int
    let comment: String?
    let cancel_reason: String?
    let created_at: String
    let contact_name: String
    /// Empty for a deleted account (docs/account-deletion.md).
    let contact_phone: String
    let contact_email: String?
    /// The traveller's site language when they booked.
    let language: String
    /// Set when the traveller booked with an account: the chat of the booking
    /// exists only then (docs/booking-chat.md).
    let tourist_id: String?
    /// Set when the booking is on a departure (docs/departures.md).
    let departure_id: String?
    let tour: Tour?

    var hasAccount: Bool { tourist_id != nil }
}

extension OrganizerBooking: Decodable {
    private enum CodingKeys: String, CodingKey {
        case id, status, desired_date, participants_count, comment, cancel_reason, created_at
        case contact_name, contact_phone, contact_email, language, tourist_id, departure_id
        case tour = "tours"
    }
}

/// One line of a booking's history (booking_status_history).
struct BookingHistoryEntry: Decodable, Identifiable, Sendable, Equatable {
    let id: String
    let from_status: String?
    let to_status: String
    let changed_by_role: String?
    let reason: String?
    let created_at: String
}

/// change_booking_status: the only way a booking's status changes. The
/// database decides what is allowed and raises a `hint` otherwise.
struct ChangeBookingStatus: RpcFunction {
    static let name = "change_booking_status"
    typealias Answer = NoAnswer
    var booking_id: String
    var new_status: String
    var reason: String?
}

/// my_chat_unread(): unread messages of the booking chats (docs/booking-chat.md).
struct ChatUnread: Decodable, Sendable, Equatable {
    let organizer: Int
    let by_booking: [String: Int]
}

struct MyChatUnread: RpcFunction {
    static let name = "my_chat_unread"
    typealias Answer = ChatUnread?
}

// MARK: - Tours

enum TourStatus: String, Sendable, Hashable {
    case draft, pending_review, published, rejected, hidden
    case other
}

/// A tour in «Мои туры» (useOrganizerTours in src/lib/organizer.ts).
struct OrganizerTour: Identifiable, Sendable, Equatable, Hashable {
    let id: String
    let slug: String
    let title: String
    let price_kgs: Double
    let status: TourStatus
    let rejection_reason: String?
    /// The reasons a moderator ticked (docs/moderators.md, «Причины отказа»).
    let rejection_codes: [String]
    let published_at: String?
    let edited_after_review: Bool
    /// Set when an admin hid the tour: only a new moderation publishes it again.
    let admin_hidden_reason: String?
    let cover_url: String?
    /// group | individual: departures are for group tours.
    let format: String
}

extension OrganizerTour: Decodable {
    private struct Media: Decodable {
        let url: String
        let is_cover: Bool
        let sort_order: Int
    }

    private enum CodingKeys: String, CodingKey {
        case id, slug, title, price_kgs, status, rejection_reason, rejection_codes, published_at
        case edited_after_review, admin_hidden_reason, format, tour_media
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        slug = try c.decode(String.self, forKey: .slug)
        title = try c.decode(String.self, forKey: .title)
        price_kgs = try c.decode(Double.self, forKey: .price_kgs)
        status = TourStatus(rawValue: try c.decode(String.self, forKey: .status)) ?? .other
        rejection_reason = try c.decodeIfPresent(String.self, forKey: .rejection_reason)
        // Columns of later migrations: a database without them still shows the tours.
        rejection_codes = ((try? c.decodeIfPresent([String].self, forKey: .rejection_codes)) ?? nil) ?? []
        published_at = try c.decodeIfPresent(String.self, forKey: .published_at)
        edited_after_review = ((try? c.decodeIfPresent(Bool.self, forKey: .edited_after_review)) ?? nil) ?? false
        admin_hidden_reason = (try? c.decodeIfPresent(String.self, forKey: .admin_hidden_reason)) ?? nil
        format = ((try? c.decodeIfPresent(String.self, forKey: .format)) ?? nil) ?? "group"
        let media = ((try? c.decodeIfPresent([Media].self, forKey: .tour_media)) ?? nil) ?? []
        // The cover first, then the order the organizer set (as the site sorts).
        cover_url = media.sorted {
            if $0.is_cover != $1.is_cover { return $0.is_cover }
            return $0.sort_order < $1.sort_order
        }.first?.url
    }
}

struct SetTourHidden: RpcFunction {
    static let name = "set_tour_hidden"
    typealias Answer = NoAnswer
    var _tour_id: String
    var _hidden: Bool
}

/// The tour goes to «Удалённые» (docs/trash.md).
struct SoftDeleteTour: RpcFunction {
    static let name = "soft_delete_tour"
    typealias Answer = NoAnswer
    var _tour_id: String
}

/// «Опубликовать»: sends the tour to moderation.
struct SubmitTourForReview: RpcFunction {
    static let name = "submit_tour_for_review"
    typealias Answer = NoAnswer
    var _tour_id: String
}

/// «Копировать»: an unpublished copy with everything the tour has; answers its id.
struct DuplicateTour: RpcFunction {
    static let name = "duplicate_tour"
    typealias Answer = String
    var _tour_id: String
}

/// Tours moderation edited since the organizer last looked (docs/moderators.md).
struct TourModerationEdit: Decodable, Sendable, Equatable {
    let tour_id: String
}

struct MyTourModerationEdits: RpcFunction {
    static let name = "my_tour_moderation_edits"
    typealias Answer = [TourModerationEdit]
}

/// my_telegram_status(): whether the bot can write to the person — the site's
/// condition for sending a tour to moderation (src/lib/telegram.ts) — and what
/// it tells them about (the switches of «Telegram» in the settings).
struct TelegramStatus: Decodable, Sendable, Equatable {
    var linked: Bool
    var bot_can_message: Bool
    var bot_blocked: Bool
    /// The linked account's name without «@»; nil when it has none.
    var telegram_username: String?
    var notify_bookings: Bool?
    var notify_social: Bool?
    /// Alerts of site failures; nil for everyone but an administrator.
    var notify_ops: Bool?
    var notify_email: Bool?
    /// Telegram is the only way into this account: it cannot be unlinked.
    var telegram_only_login: Bool?
    var bot_username: String?

    var connected: Bool { linked && bot_can_message && !bot_blocked }
}

struct MyTelegramStatus: RpcFunction {
    static let name = "my_telegram_status"
    typealias Answer = TelegramStatus
}

// MARK: - Departures

/// A departure in the organizer's cabinet (organizer_tour_departures).
struct OrganizerDeparture: Decodable, Identifiable, Sendable, Equatable, Hashable {
    let id: String
    /// yyyy-MM-dd
    let starts_on: String
    let seats: Int
    let taken: Int
    /// open | closed
    let status: String
    /// The date has come: nothing to change any more.
    let past: Bool
    let new_count: Int
    let accepted_count: Int
    let waitlist: Int

    var isOpen: Bool { status == "open" }
    var isFull: Bool { taken >= seats }
    var free: Int { max(0, seats - taken) }
    var hasActiveBookings: Bool { new_count + accepted_count > 0 }
}

struct OrganizerDepartures: Decodable, Sendable, Equatable {
    struct Tour: Decodable, Sendable, Equatable {
        let id: String
        let title: String
        let slug: String
        let status: String
        let format: String
        let max_participants: Int?
        let allow_custom_date: Bool

        var isGroup: Bool { format == "group" }
    }

    let tour: Tour
    let departures: [OrganizerDeparture]
}

struct OrganizerTourDepartures: RpcFunction {
    static let name = "organizer_tour_departures"
    typealias Answer = OrganizerDepartures
    var p_tour_id: String
}

/// Adds dates (one or a series); dates already there are skipped. Answers how
/// many were added.
struct OrganizerAddDepartures: RpcFunction {
    static let name = "organizer_add_departures"
    typealias Answer = Int
    var p_tour_id: String
    var p_dates: [String]
    var p_seats: Int
}

/// Changes the seats or opens / closes the booking of a departure.
struct OrganizerUpdateDeparture: RpcFunction {
    static let name = "organizer_update_departure"
    typealias Answer = NoAnswer
    var p_departure_id: String
    var p_seats: Int?
    var p_status: String?
}

/// Cancels a departure: its bookings are cancelled with the reason. Answers
/// how many.
struct OrganizerCancelDeparture: RpcFunction {
    static let name = "organizer_cancel_departure"
    typealias Answer = Int
    var p_departure_id: String
    var p_reason: String?
}

/// «Принимать заявки на другие даты».
struct SetTourAllowCustomDate: RpcFunction {
    static let name = "set_tour_allow_custom_date"
    typealias Answer = Bool
    var p_tour_id: String
    var p_allow: Bool
}

// MARK: - Participants

/// A group trip (docs/social.md): the friends' first names, no contacts.
struct ParticipantGroup: Codable, Sendable, Equatable {
    let people: Int
    let names: [String]
    let without_account: Int
    let supplement: Bool

    /// «Айгуль, Бек +1»
    var namesLine: String {
        names.joined(separator: ", ") + (without_account > 0 ? " +\(without_account)" : "")
    }
}

struct Participant: Codable, Identifiable, Sendable, Equatable {
    /// The booking's id.
    let id: String
    /// new | accepted | completed
    let status: String
    let contact_name: String
    /// Empty for a deleted account.
    let contact_phone: String
    let contact_email: String?
    let participants_count: Int
    let comment: String?
    let language: String
    let created_at: String
    let group: ParticipantGroup?
    /// present | no_show | nil
    let attendance: String?
    let marked_at: String?
}

/// The participants of a departure or of a date without one
/// (organizer_departure_participants, organizer_date_participants). Codable
/// both ways: the phone keeps a copy for a trip without the network.
struct ParticipantsList: Codable, Sendable, Equatable {
    struct Tour: Codable, Sendable, Equatable {
        let id: String
        let title: String
        let slug: String
        let status: String
        let format: String
        let start_point: String?
        let max_participants: Int?
    }

    struct Departure: Codable, Sendable, Equatable {
        let id: String
        let starts_on: String
        let seats: Int
        let taken: Int
        /// open | closed | cancelled
        let status: String
    }

    let tour: Tour
    /// nil — a date without a departure.
    let departure: Departure?
    /// yyyy-MM-dd
    let date: String
    /// The day has come (Asia/Bishkek): marks are allowed.
    let can_mark: Bool
    let generated_at: String
    /// Confirmed (accepted and completed), with their marks.
    let accepted: [Participant]
    /// New requests, waiting for an answer.
    let fresh: [Participant]
    /// People in the confirmed bookings.
    let going: Int
    let waiting: Int
    let present: Int
    let no_show: Int

    private enum CodingKeys: String, CodingKey {
        case tour, departure, date, can_mark, generated_at, accepted
        case fresh = "new"
        case going, waiting, present, no_show
    }
}

struct OrganizerDepartureParticipants: RpcFunction {
    static let name = "organizer_departure_participants"
    typealias Answer = ParticipantsList
    var p_departure_id: String
}

struct OrganizerDateParticipants: RpcFunction {
    static let name = "organizer_date_participants"
    typealias Answer = ParticipantsList
    var p_tour_id: String
    var p_date: String
}

/// «Пришёл», «Не пришёл» or nil — the mark taken back. The status is always
/// sent, as null too: the function has no default for it.
struct OrganizerMarkAttendance: RpcFunction {
    static let name = "organizer_mark_attendance"
    typealias Answer = NoAnswer
    var p_booking_id: String
    var p_status: String?

    private enum CodingKeys: String, CodingKey { case p_booking_id, p_status }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(p_booking_id, forKey: .p_booking_id)
        try c.encode(p_status, forKey: .p_status)
    }
}

// MARK: - Flags

/// get_site_flags(): plain switches as true / false, rollout flags as objects
/// (docs/flags.md, src/lib/siteFlags.ts).
enum SiteFlagValue: Decodable, Sendable, Equatable {
    struct Rollout: Decodable, Sendable, Equatable {
        let audience: String
        let percent: Double?
        let langs: [String]?
    }

    case plain(Bool)
    case rollout(Rollout)
    case unknown

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let on = try? c.decode(Bool.self) {
            self = .plain(on)
        } else if let rollout = try? c.decode(Rollout.self) {
            self = .rollout(rollout)
        } else {
            self = .unknown
        }
    }
}

struct OrganizerSiteFlags: RpcFunction {
    static let name = "get_site_flags"
    typealias Answer = [String: SiteFlagValue]
}

// MARK: - Reads the site makes without a function

/// What the site's cabinet reads straight from a table, under the database's
/// row rules: the same columns and filters as src/lib/booking.ts and
/// src/lib/organizer.ts. Everything that changes data goes through a function.
enum OrganizerReads {
    /// Bookings on the organizer's own tours, newest first.
    static func bookings(organizerID: String) async throws -> [OrganizerBooking] {
        try await Backend.client
            .from("bookings")
            .select(
                "id, status, desired_date, participants_count, comment, cancel_reason, created_at, "
                    + "contact_name, contact_phone, contact_email, language, tourist_id, departure_id, "
                    + "tours!inner(id, title, slug, price_kgs, organizer_id, start_point)"
            )
            .eq("tours.organizer_id", value: organizerID)
            .order("created_at", ascending: false)
            .execute()
            .value
    }

    static func history(bookingID: String) async throws -> [BookingHistoryEntry] {
        try await Backend.client
            .from("booking_status_history")
            .select("id, from_status, to_status, changed_by_role, reason, created_at")
            .eq("booking_id", value: bookingID)
            .order("created_at", ascending: true)
            .execute()
            .value
    }

    /// The organizer's tours that are not deleted, newest first.
    static func tours(organizerID: String) async throws -> [OrganizerTour] {
        try await Backend.client
            .from("tours")
            .select("*, tour_media(url, is_cover, sort_order)")
            .eq("organizer_id", value: organizerID)
            .is("deleted_at", value: nil)
            .order("created_at", ascending: false)
            .execute()
            .value
    }

    private struct StaffRow: Decodable {
        let is_admin: Bool?
        let is_moderator: Bool?
    }

    /// Whether the signed-in person is staff: a rollout flag is on for the
    /// staff before everyone (isStaff in src/lib/staff.ts).
    static func isStaff(userID: String) async -> Bool {
        let row: StaffRow? = try? await Backend.client
            .from("profiles")
            .select("is_admin, is_moderator")
            .eq("id", value: userID)
            .single()
            .execute()
            .value
        return (row?.is_admin ?? false) || (row?.is_moderator ?? false)
    }

    /// The departures of several tours at once, by tour id. A tour whose
    /// departures cannot be read is left out.
    static func departures(tourIDs: [String]) async -> [String: OrganizerDepartures] {
        await withTaskGroup(of: (String, OrganizerDepartures?).self) { group in
            for id in Set(tourIDs) {
                group.addTask { (id, try? await rpc(OrganizerTourDepartures(p_tour_id: id))) }
            }
            var out: [String: OrganizerDepartures] = [:]
            for await (id, answer) in group {
                if let answer { out[id] = answer }
            }
            return out
        }
    }
}

// MARK: - Notifications

enum OrganizerNotifications {
    /// Every channel of a booking event: the emails, the Telegram messages,
    /// the push notifications (kickNotifications in src/lib/booking.ts). There
    /// is no schedule on the server, so whoever changed a booking starts the
    /// senders. Fire and forget: the booking never depends on it.
    static func kick() {
        for function in ["booking-emails", "telegram-notify", "push-notify"] {
            Task.detached {
                do {
                    try await Backend.client.functions.invoke(
                        function,
                        options: FunctionInvokeOptions(body: [String: String]())
                    )
                } catch {
                    // The senders run again on the next event.
                }
            }
        }
    }
}
