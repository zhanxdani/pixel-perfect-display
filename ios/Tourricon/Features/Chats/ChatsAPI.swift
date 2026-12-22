import Foundation
import Supabase

// The database functions the «Чаты» section calls: the same ones the site
// calls (src/lib/bookingChat.ts, friendChat.ts, teamChat.ts, chatReports.ts,
// social.ts, docs/push.md) and the three written for the app
// (docs/booking-chat.md, «Приложение iOS»). Nothing here reads a table.

// MARK: - What the functions answer

/// One message of any chat (ThreadMessage on the site).
struct ChatMessage: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var mine: Bool
    var body: String
    var created_at: String
    /// What the database found risky in the other side's message (docs/chat-safety.md).
    var flags: [String]?
    /// The chat with the team: written by the team.
    var team: Bool?

    var date: Date? { ChatDate.parse(created_at) }
}

/// A person as the social functions give them (Person in src/lib/social.ts).
struct ChatPerson: Codable, Hashable, Sendable {
    var id: String?
    var username: String?
    var name: String?
    var first_name: String?
    var avatar_url: String?

    /// nameOf() on the site.
    var displayName: String? {
        if let name, !name.isEmpty { return name }
        if let first_name, !first_name.isEmpty { return first_name }
        if let username, !username.isEmpty { return "@" + username }
        return nil
    }

    /// firstName() on the site.
    var shortName: String? {
        if let first_name, !first_name.isEmpty { return first_name }
        if let first = name?.split(separator: " ").first { return String(first) }
        if let username, !username.isEmpty { return "@" + username }
        return nil
    }
}

struct BookingChat: Codable, Sendable {
    struct Other: Codable, Hashable, Sendable {
        var name: String?
        var avatar: String?
    }

    /// "tourist" or "organizer": the side of the person who asks.
    var role: String
    var open: Bool
    var blocked: Bool?
    var other: Other
    var other_read_at: String?
    var messages: [ChatMessage]
}

/// A row of my_booking_chats.
struct BookingChatItem: Codable, Hashable, Sendable {
    struct Tour: Codable, Hashable, Sendable {
        var slug: String?
        var title: String?
    }

    struct Last: Codable, Hashable, Sendable {
        var body: String
        var mine: Bool
    }

    var booking_id: String
    var role: String
    var open: Bool
    var blocked: Bool?
    var status: String?
    var date: String?
    var tour: Tour?
    var other: BookingChat.Other?
    var last: Last?
    var last_at: String?
    var unread: Int
}

struct FriendChat: Codable, Sendable {
    var other: ChatPerson
    var can_write: Bool
    var other_read_at: String?
    var messages: [ChatMessage]
}

struct FriendChatItem: Codable, Hashable, Sendable {
    var other: ChatPerson
    var can_write: Bool
    var last_at: String?
    var last: BookingChatItem.Last?
    var unread: Int
}

struct TeamChat: Codable, Sendable {
    var team_read_at: String?
    var messages: [ChatMessage]
}

struct TeamUnread: Codable, Hashable, Sendable {
    var unread: Int
    var last_at: String?
    var last: BookingChatItem.Last?
}

struct BookingUnread: Codable, Sendable {
    var tourist: Int?
    var organizer: Int?
}

struct FriendUnread: Codable, Sendable {
    var total: Int?
}

/// my_chat_safety(): whether reporting is open yet, and whether I may write.
struct ChatSafetyState: Codable, Hashable, Sendable {
    var reports_from: String?
    var reports_open: Bool?
    var muted_until: String?
    var muted_auto: Bool?
    var warned_at: String?
}

/// What a send function answers: the stored message, or the filter's refusal
/// (`{"blocked": "<category>" | "mass"}`), which is an answer and not an error
/// so that the attempt is counted (docs/chat-safety.md, шаг 3).
enum SendAnswer: Decodable, Sendable {
    /// Stored. The message is nil when the answer has a shape the app does not
    /// know: it was stored all the same, and the chat is read again.
    case stored(ChatMessage?)
    case blocked(String)

    private enum Keys: String, CodingKey { case blocked }

    init(from decoder: Decoder) throws {
        if let box = try? decoder.container(keyedBy: Keys.self),
           let reason = try? box.decodeIfPresent(String.self, forKey: .blocked) {
            self = .blocked(reason)
        } else {
            self = .stored(try? ChatMessage(from: decoder))
        }
    }
}

// MARK: - Chats of bookings

struct BookingChatCall: RpcFunction {
    static let name = "booking_chat"
    typealias Answer = BookingChat
    var p_booking: String
}

struct BookingChatRead: RpcFunction {
    static let name = "booking_chat_read"
    typealias Answer = NoAnswer
    var p_booking: String
}

struct SendBookingMessage: RpcFunction {
    static let name = "send_booking_message"
    typealias Answer = SendAnswer
    var p_booking: String
    var p_body: String
}

struct SendBookingMessageOnce: RpcFunction {
    static let name = "send_booking_message_once"
    typealias Answer = SendAnswer
    var p_booking: String
    var p_body: String
    var p_client_id: String
}

struct MyBookingChats: RpcFunction {
    static let name = "my_booking_chats"
    typealias Answer = [BookingChatItem]?
    var p_lang: String
}

struct ChatsBookingUnread: RpcFunction {
    static let name = "my_chat_unread"
    typealias Answer = BookingUnread?
}

// MARK: - Messages between friends

struct FriendChatCall: RpcFunction {
    static let name = "friend_chat"
    typealias Answer = FriendChat
    var p_username: String
}

struct FriendChatRead: RpcFunction {
    static let name = "friend_chat_read"
    typealias Answer = NoAnswer
    var p_username: String
}

struct SendFriendMessage: RpcFunction {
    static let name = "send_friend_message"
    typealias Answer = SendAnswer
    var p_username: String
    var p_body: String
}

struct SendFriendMessageOnce: RpcFunction {
    static let name = "send_friend_message_once"
    typealias Answer = SendAnswer
    var p_username: String
    var p_body: String
    var p_client_id: String
}

struct MyFriendChats: RpcFunction {
    static let name = "my_friend_chats"
    typealias Answer = [FriendChatItem]?
}

struct MyFriendUnread: RpcFunction {
    static let name = "my_friend_unread"
    typealias Answer = FriendUnread?
}

// MARK: - The chat with the team

struct MyTeamChat: RpcFunction {
    static let name = "my_team_chat"
    typealias Answer = TeamChat
}

struct MyTeamUnread: RpcFunction {
    static let name = "my_team_unread"
    typealias Answer = TeamUnread?
}

struct TeamChatRead: RpcFunction {
    static let name = "team_chat_read"
    typealias Answer = NoAnswer
}

struct SendTeamMessage: RpcFunction {
    static let name = "send_team_message"
    typealias Answer = SendAnswer
    var p_body: String
}

struct SendTeamMessageOnce: RpcFunction {
    static let name = "send_team_message_once"
    typealias Answer = SendAnswer
    var p_body: String
    var p_client_id: String
}

// MARK: - Safety

struct MyChatSafety: RpcFunction {
    static let name = "my_chat_safety"
    typealias Answer = ChatSafetyState?
}

struct ReportChat: RpcFunction {
    static let name = "report_chat"
    typealias Answer = NoAnswer
    /// "booking" or "friend".
    var p_kind: String
    /// The booking's id or the friend's nickname.
    var p_ref: String
    var p_reason: String
    var p_comment: String?
}

struct BlockUser: RpcFunction {
    static let name = "block_user"
    typealias Answer = NoAnswer
    var other: String
}

// MARK: - The bell

struct FeedItem: Decodable, Hashable, Identifiable, Sendable {
    struct Tour: Codable, Hashable, Sendable {
        var slug: String?
        var title: String?
    }

    struct Trip: Codable, Hashable, Sendable {
        var code: String?
    }

    var id: String
    var kind: String
    var created_at: String
    var read_at: String?
    var actor: ChatPerson?
    var tour: Tour?
    var trip: Trip?
    var data: ChatJSON?
}

struct FeedPage: Decodable, Sendable {
    var items: [FeedItem]
    var next: String?
}

struct MyNotifications: RpcFunction {
    static let name = "my_notifications"
    typealias Answer = FeedPage?
    var p_before: String?
    var p_lang: String
}

struct MarkNotificationsRead: RpcFunction {
    static let name = "mark_notifications_read"
    typealias Answer = NoAnswer
    /// Nil: all of them.
    var p_ids: [String]?
}

/// The bell and «Друзья» (Features/Friends) share the counters.
struct SocialCounts: Codable, Sendable {
    var unread: Int?
    /// Friend requests waiting for my answer.
    var requests: Int?
    var friends: Int?
    /// Whether the person has chosen who sees their profile.
    var onboarded: Bool?
    var username: String?
}

struct SocialBadgeCounts: RpcFunction {
    static let name = "social_badge_counts"
    typealias Answer = SocialCounts?
}

// MARK: - Notifications on this iPhone (docs/push.md, «Договор с приложением»)

struct PushStatus: Codable, Hashable, Sendable {
    struct Prefs: Codable, Hashable, Sendable {
        var bookings: Bool?
        var chat: Bool?
        var trips: Bool?
        var xp: Bool?
        var battle: Bool?
        var contests: Bool?
        var new_tours: Bool?
    }

    var prefs: Prefs?
    var xp_master: Bool?
    /// The kinds the server sends today; the settings show only these.
    var sending: [String]?
    var devices: Int?
    var this_device: Bool?
}

struct RegisterPushDevice: RpcFunction {
    static let name = "register_push_device"
    typealias Answer = PushStatus?
    var p_token: String
    var p_environment: String
    var p_app_version: String?
    var p_lang: String
    var p_platform = "ios"
}

struct UnregisterPushDevice: RpcFunction {
    static let name = "unregister_push_device"
    typealias Answer = PushStatus?
    var p_token: String
}

struct MyAppPushStatus: RpcFunction {
    static let name = "my_app_push_status"
    typealias Answer = PushStatus?
    var p_token: String?
}

struct SetAppPushPrefs: RpcFunction {
    static let name = "set_app_push_prefs"
    typealias Answer = PushStatus?
    var p_bookings: Bool?
    var p_chat: Bool?
    var p_trips: Bool?
    var p_xp: Bool?
    var p_battle: Bool?
    var p_contests: Bool?
    var p_new_tours: Bool?
}

struct SendTestPush: RpcFunction {
    static let name = "send_test_push"
    typealias Answer = PushStatus?
}

/// A row of my_trip_reminders: an accepted trip that is still ahead.
struct TripReminder: Codable, Hashable, Sendable {
    struct Tour: Codable, Hashable, Sendable {
        var slug: String?
        var title: String?
    }

    var booking_id: String
    /// yyyy-MM-dd, a day in Bishkek. The database keeps no meeting time.
    var date: String
    var tour: Tour?
    var start_point: String?
    var organizer: String?
}

struct MyTripReminders: RpcFunction {
    static let name = "my_trip_reminders"
    typealias Answer = [TripReminder]?
    var p_lang: String
}

// MARK: - Helpers

/// Loose JSON: the `data` of a notification and the payload of a push differ
/// by kind, and a field of an unexpected type must not hide the whole feed.
enum ChatJSON: Decodable, Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([ChatJSON])
    case object([String: ChatJSON])

    init(from decoder: Decoder) throws {
        let box = try decoder.singleValueContainer()
        if box.decodeNil() {
            self = .null
        } else if let value = try? box.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? box.decode(Double.self) {
            self = .number(value)
        } else if let value = try? box.decode(String.self) {
            self = .string(value)
        } else if let value = try? box.decode([ChatJSON].self) {
            self = .array(value)
        } else {
            self = .object((try? box.decode([String: ChatJSON].self)) ?? [:])
        }
    }

    static func parse(_ data: Data) -> ChatJSON {
        (try? JSONDecoder().decode(ChatJSON.self, from: data)) ?? .null
    }

    subscript(key: String) -> ChatJSON {
        if case .object(let fields) = self { return fields[key] ?? .null }
        return .null
    }

    /// A text, and never an empty one.
    var string: String? {
        if case .string(let value) = self, !value.isEmpty { return value }
        return nil
    }

    var int: Int? {
        switch self {
        case .number(let value): return Int(value)
        case .string(let value): return Int(value)
        default: return nil
        }
    }

    var isTrue: Bool {
        if case .bool(let value) = self { return value }
        return false
    }
}

/// The moments the database sends (timestamptz as ISO 8601, with or without
/// fractions of a second) and its days (yyyy-MM-dd).
enum ChatDate {
    private static let withFraction: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    private static let plain: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()

    static func parse(_ text: String?) -> Date? {
        guard let text, !text.isEmpty else { return nil }
        if let date = withFraction.date(from: text) ?? plain.date(from: text) { return date }
        // Six digits of a fraction, or none of a time zone's colon: cut the fraction and try again.
        guard let dot = text.firstIndex(of: ".") else { return nil }
        let rest = text[dot...].dropFirst().drop { $0.isNumber }
        return plain.date(from: String(text[..<dot]) + (rest.isEmpty ? "Z" : String(rest)))
    }

    /// yyyy-MM-dd as the year, month and day it names, whatever the phone's time zone.
    static func day(_ text: String?) -> DateComponents? {
        guard let text else { return nil }
        let parts = text.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return DateComponents(year: parts[0], month: parts[1], day: parts[2])
    }
}

/// The database's refusals come as «code: text» (errorCode in src/lib/errors.ts).
enum ChatFailure {
    static func code(of error: Error) -> String? {
        guard let message = (error as? PostgrestError)?.message else { return nil }
        return code(in: message)
    }

    static func code(in message: String) -> String? {
        guard let colon = message.range(of: ": ") else { return nil }
        let head = message[..<colon.lowerBound]
        guard let first = head.first, first.isLetter, first.isLowercase,
              head.allSatisfy({ $0.isASCII && ($0.isLowercase || $0.isNumber || $0 == "_") }) else { return nil }
        return String(head)
    }
}

/// The site starts its senders after an action that causes a notification
/// (kickChatNotifications in src/lib/telegram.ts, kickPushNotifications in
/// src/lib/push.ts); so does the app. Fire and forget.
enum ChatKicks {
    private struct Nothing: Encodable {}

    @MainActor private static var again: Task<Void, Never>?

    @MainActor
    static func afterChatAction() {
        fire("telegram-notify")
        fire("push-notify")
        // The Telegram worker runs at most once in 10 seconds for everybody: ask once more.
        again?.cancel()
        again = Task {
            try? await Task.sleep(for: .seconds(12))
            guard !Task.isCancelled else { return }
            fire("telegram-notify")
        }
    }

    private static func fire(_ function: String) {
        Task.detached {
            do {
                try await Backend.client.functions.invoke(function, options: FunctionInvokeOptions(body: Nothing()))
            } catch {}
        }
    }
}
