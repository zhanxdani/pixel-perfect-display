import Foundation
import SwiftData

/// Which conversation: the chat of a booking, the messages with a friend, or
/// the chat with the Tourricon team.
struct ChatKey: Codable, Hashable, Sendable {
    enum Kind: String, Codable, Sendable {
        case booking, friend, team
    }

    var kind: Kind
    /// The booking's id, the friend's nickname, or "team".
    var ref: String

    static let team = ChatKey(kind: .team, ref: ChatKey.teamRef)
    /// `?with=team` on the site: nicknames are 5 characters or more.
    static let teamRef = "team"

    static func booking(_ id: String) -> ChatKey { ChatKey(kind: .booking, ref: id.lowercased()) }
    static func friend(_ username: String) -> ChatKey { ChatKey(kind: .friend, ref: username) }

    /// The route `.chat(id:)`: a nickname, or the team.
    static func messages(with id: String) -> ChatKey { id == teamRef ? .team : .friend(id) }

    var storageID: String { "\(kind.rawValue):\(ref)" }
}

/// Why a conversation can only be read.
enum ChatClosed: String, Codable, Sendable {
    /// The booking is closed.
    case booking
    /// One of the two blocked the other.
    case blocked
    /// No longer friends.
    case notFriends
}

/// A conversation as the screen shows it, whatever its kind; also what is kept
/// on the phone to read without a network.
struct ChatThread: Codable, Hashable, Sendable {
    var key: ChatKey
    /// The other side's name; nil for the team (the screen has its own words).
    var title: String?
    var avatar: String?
    /// The friend's account, to block them after a report.
    var otherID: String?
    /// The booking's chat: "tourist" or "organizer".
    var role: String?
    var closed: ChatClosed?
    var otherReadAt: String?
    var messages: [ChatMessage]

    var canWrite: Bool { closed == nil }

    /// «Прочитано» under my last message: the other side read at or after it.
    var isLastMineRead: Bool {
        guard let mine = messages.last(where: { $0.mine })?.date,
              let read = ChatDate.parse(otherReadAt) else { return false }
        return read >= mine
    }

    /// Something the other side wrote is here and may be unread.
    var hasIncoming: Bool { messages.contains { !$0.mine } }

    /// The id of the newest message of the other side: the read mark is sent
    /// again when it changes (the site does the same).
    var lastIncomingID: String? { messages.last { !$0.mine }?.id }
}

extension ChatThread {
    init(key: ChatKey, booking chat: BookingChat) {
        self.key = key
        title = chat.other.name
        avatar = chat.other.avatar
        role = chat.role
        closed = chat.blocked == true ? .blocked : (chat.open ? nil : .booking)
        otherReadAt = chat.other_read_at
        messages = chat.messages
    }

    init(key: ChatKey, friend chat: FriendChat) {
        self.key = key
        title = chat.other.displayName
        avatar = chat.other.avatar_url
        otherID = chat.other.id
        closed = chat.can_write ? nil : .notFriends
        otherReadAt = chat.other_read_at
        messages = chat.messages
    }

    init(team chat: TeamChat) {
        key = .team
        otherReadAt = chat.team_read_at
        messages = chat.messages
    }
}

/// A row of the list of conversations.
struct ChatRow: Codable, Hashable, Identifiable, Sendable {
    var key: ChatKey
    var title: String?
    /// The booking's chat: the tour.
    var subtitle: String?
    var avatar: String?
    var preview: String?
    var previewMine: Bool
    var lastAt: String?
    var unread: Int
    /// The booking's chat seen by the tour's organizer.
    var organizerSide: Bool

    var id: String { key.storageID }
    var lastDate: Date? { ChatDate.parse(lastAt) }
}

extension ChatRow {
    init(team: TeamUnread) {
        key = .team
        preview = team.last?.body
        previewMine = team.last?.mine ?? false
        lastAt = team.last_at
        unread = team.unread
        organizerSide = false
    }

    init?(friend item: FriendChatItem) {
        // A conversation opens by nickname, as on the site.
        guard let username = item.other.username, !username.isEmpty else { return nil }
        key = .friend(username)
        title = item.other.displayName
        avatar = item.other.avatar_url
        preview = item.last?.body
        previewMine = item.last?.mine ?? false
        lastAt = item.last_at
        unread = item.unread
        organizerSide = false
    }

    init(booking item: BookingChatItem) {
        key = .booking(item.booking_id)
        title = item.other?.name
        subtitle = item.tour?.title
        avatar = item.other?.avatar
        preview = item.last?.body
        previewMine = item.last?.mine ?? false
        lastAt = item.last_at
        unread = item.unread
        organizerSide = item.role == "organizer"
    }
}

/// The list in the order of the screen: the team first, then the newest
/// conversation first; one without messages goes last.
enum ChatRows {
    static func ordered(team: ChatRow?, others: [ChatRow]) -> [ChatRow] {
        let sorted = others.sorted { first, second in
            switch (first.lastDate, second.lastDate) {
            case let (a?, b?): return a == b ? first.id < second.id : a > b
            case (_?, nil): return true
            case (nil, _?): return false
            case (nil, nil): return first.id < second.id
            }
        }
        return (team.map { [$0] } ?? []) + sorted
    }
}

// MARK: - Kept on the phone

/// A copy of what the server answered, to read without a network: a
/// conversation or the list, as JSON. Dropped when the person signs out.
@Model
final class CachedChatData {
    /// "<account>|<what>".
    @Attribute(.unique) var id: String
    var owner: String
    var json: Data
    var savedAt: Date

    init(id: String, owner: String, json: Data, savedAt: Date) {
        self.id = id
        self.owner = owner
        self.json = json
        self.savedAt = savedAt
    }
}

/// The section's own store (Core/Offline/OfflineStore.swift).
@MainActor
final class ChatCache {
    static let shared = ChatCache(container: OfflineStore.container("Chats", for: [CachedChatData.self]))

    private let context: ModelContext

    init(container: ModelContainer) {
        context = ModelContext(container)
    }

    func read<Value: Decodable>(_ type: Value.Type = Value.self, _ what: String, owner: String) -> Value? {
        guard let row = row(what, owner: owner) else { return nil }
        return try? JSONDecoder().decode(type, from: row.json)
    }

    func write<Value: Encodable>(_ value: Value, _ what: String, owner: String) {
        guard let json = try? JSONEncoder().encode(value) else { return }
        if let row = row(what, owner: owner) {
            guard row.json != json else { return }
            row.json = json
            row.savedAt = Date()
        } else {
            context.insert(CachedChatData(id: "\(owner)|\(what)", owner: owner, json: json, savedAt: Date()))
        }
        try? context.save()
    }

    /// Everything of every account: this phone is signed out.
    func clear() {
        let rows = (try? context.fetch(FetchDescriptor<CachedChatData>())) ?? []
        for row in rows { context.delete(row) }
        try? context.save()
    }

    private func row(_ what: String, owner: String) -> CachedChatData? {
        let id = "\(owner)|\(what)"
        let descriptor = FetchDescriptor<CachedChatData>(predicate: #Predicate { $0.id == id })
        return try? context.fetch(descriptor).first
    }
}
