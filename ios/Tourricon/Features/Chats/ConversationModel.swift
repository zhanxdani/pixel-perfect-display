import Foundation
import Observation

/// One open conversation: what the server last answered (or what the phone
/// kept), the text being written, and the rhythm of asking again.
@MainActor
@Observable
final class ConversationModel {
    enum Problem: Equatable {
        case offline, notFound, generic
    }

    let key: ChatKey
    private(set) var thread: ChatThread?
    /// Set while there is nothing to show at all.
    private(set) var problem: Problem?
    /// The conversation on screen is the phone's copy: the server did not answer.
    private(set) var isStale = false
    private(set) var safety: ChatSafetyState?
    var draft = ""
    /// The phone could not keep a message (no space): said once under the input.
    var couldNotKeep = false

    @ObservationIgnored let poller = Poller(.conversation)
    @ObservationIgnored private var owner: String?
    /// The newest incoming message the server was told is read.
    @ObservationIgnored private var markedRead: String?
    @ObservationIgnored private let cache: ChatCache?

    init(key: ChatKey, cache: ChatCache? = .shared) {
        self.key = key
        self.cache = cache
        poller.onTick { [weak self] in await self?.refresh() ?? true }
    }

    /// For previews and tests: a conversation that is already there.
    convenience init(sample thread: ChatThread, safety: ChatSafetyState? = nil) {
        self.init(key: thread.key, cache: nil)
        self.thread = thread
        self.safety = safety
    }

    private var cacheName: String { "thread:\(key.storageID)" }

    /// The account changed (or the screen opened): the phone's copy first,
    /// the server right after it (the poller starts with the screen).
    func open(as account: String?) {
        guard account != owner else { return }
        owner = account
        thread = nil
        problem = nil
        isStale = false
        markedRead = nil
        guard let account else { return }
        if let kept: ChatThread = cache?.read(cacheName, owner: account) {
            thread = kept
            isStale = true
        }
        Task { await loadSafety() }
        poller.now()
    }

    /// Reads the conversation again. True: the server answered (even with a no).
    @discardableResult
    func refresh() async -> Bool {
        guard let account = owner else { return true }
        do {
            let fresh = try await fetch()
            // Signed out while the server was answering: no copy of theirs is kept.
            guard account == owner, PhoneOwner().person == account else { return true }
            if fresh != thread { thread = fresh }
            isStale = false
            problem = nil
            cache?.write(fresh, cacheName, owner: account)
            await markRead(fresh)
            return true
        } catch {
            guard account == owner else { return true }
            if RpcFailure.isOffline(error) {
                isStale = thread != nil
                if thread == nil { problem = .offline }
                return false
            }
            let code = ChatFailure.code(of: error)
            if thread == nil || code == "chat_not_found" {
                thread = nil
                problem = code == "chat_not_found" ? .notFound : .generic
            }
            return true
        }
    }

    private func fetch() async throws -> ChatThread {
        switch key.kind {
        case .booking:
            let chat = try await rpc(BookingChatCall(p_booking: key.ref))
            return ChatThread(key: key, booking: chat)
        case .friend:
            let chat = try await rpc(FriendChatCall(p_username: key.ref))
            return ChatThread(key: key, friend: chat)
        case .team:
            let chat = try await rpc(MyTeamChat())
            return ChatThread(team: chat)
        }
    }

    /// On opening and on every new message of the other side, as the site does.
    private func markRead(_ thread: ChatThread) async {
        guard let newest = thread.lastIncomingID, newest != markedRead else { return }
        do {
            switch key.kind {
            case .booking: _ = try await rpc(BookingChatRead(p_booking: key.ref))
            case .friend: _ = try await rpc(FriendChatRead(p_username: key.ref))
            case .team: _ = try await rpc(TeamChatRead())
            }
            markedRead = newest
            ChatsCounters.shared.refreshSoon()
        } catch {}
    }

    private func loadSafety() async {
        // A database without this step: no reporting and no limits, as on the site.
        safety = try? await rpc(MyChatSafety())
    }

    /// A refused message may have started a pause: the state is read again.
    func refusalSeen() {
        Task { await loadSafety() }
    }

    // MARK: - Writing

    var notice: (text: String, blocksSending: Bool)? { ChatSafety.notice(safety) }

    var canSend: Bool {
        guard let thread, thread.canWrite, notice?.blocksSending != true else { return false }
        return ChatOutbox.cleaned(draft) != nil
    }

    var isTooLong: Bool {
        draft.trimmingCharacters(in: .whitespacesAndNewlines).count > ChatOutbox.maxLength
    }

    /// The message goes into the outbox, with or without a network, and
    /// leaves the input at once.
    func send(in outbox: Outbox = .shared) {
        guard canSend, let account = owner, let body = ChatOutbox.cleaned(draft) else { return }
        if ChatOutbox.enqueue(body, to: key, author: account, in: outbox) {
            draft = ""
            couldNotKeep = false
        } else {
            couldNotKeep = true
        }
    }

    func pending(in outbox: Outbox = .shared) -> [PendingMessage] {
        ChatOutbox.pending(for: key, author: owner, in: outbox)
    }
}
