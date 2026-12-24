import Foundation

/// A message that waits to be sent: what the section puts into the app's
/// outbox (Core/Offline/Outbox.swift). Text only for now; a photo would come
/// as a file of the same operation.
struct ChatDraft: Codable, Hashable, Sendable {
    var chat: ChatKey
    var body: String
    /// The account that wrote it: never sent from another one.
    var author: String
}

/// A draft with its place in the queue, for the conversation's screen.
struct PendingMessage: Identifiable, Hashable, Sendable {
    var id: UUID
    var draft: ChatDraft
    var createdAt: Date
    var attempts: Int
    /// The server refused it for good: the code of the refusal.
    var refusal: String?
}

/// Sending messages through the outbox: with or without a network a message
/// goes into the queue; it leaves once, in the order it was written.
@MainActor
enum ChatOutbox {
    /// One kind for all conversations: the outbox keeps the order of a kind.
    static let kind = "chat.message"
    /// The longest message the database takes (CHAT_MAX on the site).
    nonisolated static let maxLength = 2000

    /// What to do with an operation the server did not take.
    enum Verdict: Equatable {
        /// Try again later: no network, too many messages in a row, a server that stumbled.
        case retry
        /// Never again: the code of the refusal is kept for the person to see.
        case reject(String)
    }

    /// A refusal with a code is a rule of the database and will repeat, except
    /// the rate limit, which passes. An answer without a code (a server error,
    /// an expired session) is tried a few times and then given up on, so that
    /// it does not hold the messages behind it for ever.
    nonisolated static func verdict(code: String?, isOffline: Bool, attempt: Int) -> Verdict {
        if isOffline { return .retry }
        if code == "chat_rate_limited" { return .retry }
        if let code { return .reject(code) }
        return attempt >= 5 ? .reject("generic") : .retry
    }

    /// The text as the database would store it, or nil when it cannot be sent.
    nonisolated static func cleaned(_ text: String) -> String? {
        let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return body.isEmpty || body.count > maxLength ? nil : body
    }

    // MARK: - The queue

    /// Tells the outbox how a message is sent. Called once, when the app starts (OutboxKinds).
    static func register(in outbox: Outbox = .shared) {
        outbox.register(kind) { operation in
            let draft = try operation.decode(ChatDraft.self)
            guard let user = SessionStore.shared.user?.id.uuidString.lowercased() else {
                // Signed out while it waited: the queue is cleared on sign-out; until then, wait.
                throw URLError(.userAuthenticationRequired)
            }
            guard user == draft.author else { throw OutboxError.rejected("other_account") }
            do {
                switch try await send(draft, clientID: operation.id) {
                case .blocked(let reason):
                    throw OutboxError.rejected("blocked:\(reason)")
                case .stored:
                    break
                }
            } catch let refusal as OutboxError {
                throw refusal
            } catch {
                switch verdict(
                    code: ChatFailure.code(of: error),
                    isOffline: RpcFailure.isOffline(error),
                    attempt: operation.attempt
                ) {
                case .retry: throw error
                case .reject(let code): throw OutboxError.rejected(code)
                }
            }
            ChatKicks.afterChatAction()
            ChatsPush.shared.suggest(after: .message)
            NotificationCenter.default.post(name: .chatsChanged, object: draft.chat)
        }
    }

    /// The functions with a client-made id (docs/booking-chat.md, «Приложение
    /// iOS»): a repeat after a lost answer does not make a second message.
    /// A database without them yet takes the site's plain functions.
    private static func send(_ draft: ChatDraft, clientID: UUID) async throws -> SendAnswer {
        let id = clientID.uuidString.lowercased()
        do {
            switch draft.chat.kind {
            case .booking:
                return try await rpc(SendBookingMessageOnce(p_booking: draft.chat.ref, p_body: draft.body, p_client_id: id))
            case .friend:
                return try await rpc(SendFriendMessageOnce(p_username: draft.chat.ref, p_body: draft.body, p_client_id: id))
            case .team:
                return try await rpc(SendTeamMessageOnce(p_body: draft.body, p_client_id: id))
            }
        } catch where RpcFailure.isMissingFunction(error) {
            switch draft.chat.kind {
            case .booking: return try await rpc(SendBookingMessage(p_booking: draft.chat.ref, p_body: draft.body))
            case .friend: return try await rpc(SendFriendMessage(p_username: draft.chat.ref, p_body: draft.body))
            case .team: return try await rpc(SendTeamMessage(p_body: draft.body))
            }
        }
    }

    /// Puts a message into the queue. False: the phone could not keep it.
    @discardableResult
    static func enqueue(_ body: String, to chat: ChatKey, author: String, in outbox: Outbox = .shared) -> Bool {
        (try? outbox.enqueue(kind, payload: ChatDraft(chat: chat, body: body, author: author))) != nil
    }

    /// What waits or was refused, oldest first; of one conversation, or of all.
    static func pending(for chat: ChatKey? = nil, author: String?, in outbox: Outbox = .shared) -> [PendingMessage] {
        outbox.operations(kind).compactMap { item in
            guard let draft = try? JSONDecoder().decode(ChatDraft.self, from: item.payload),
                  draft.author == author, chat == nil || draft.chat == chat else { return nil }
            return PendingMessage(
                id: item.id,
                draft: draft,
                createdAt: item.createdAt,
                attempts: item.attempts,
                refusal: item.failedAt == nil ? nil : (item.lastError ?? "generic")
            )
        }
    }

    /// «Повторить» on a refused message: it goes to the end of the queue as a new one.
    static func retry(_ message: PendingMessage, in outbox: Outbox = .shared) {
        outbox.remove(message.id)
        enqueue(message.draft.body, to: message.draft.chat, author: message.draft.author, in: outbox)
    }

    /// This phone is signed out: nothing written here is sent later from another account.
    static func clear(in outbox: Outbox = .shared) {
        for item in outbox.operations(kind) { outbox.remove(item.id) }
    }
}
