import Foundation
import Observation

/// «Друзья»: the lists, the search and what the person does with them.
@MainActor
@Observable
final class FriendsModel {
    /// What happened, said once over the page (NoteToast).
    struct Note: Equatable, Identifiable {
        /// The same words twice are two notes.
        let id = UUID()
        var text: String
        var isProblem = false
    }

    private(set) var book = FriendBook()
    private(set) var counts: SocialCounts?
    /// Unread messages by nickname.
    private(set) var unread: [String: Int] = [:]
    private(set) var isLoaded = false
    /// The first load did not come; true: there is no network.
    private(set) var failure: Bool?
    /// The people an action is running for.
    private(set) var busy: Set<String> = []
    private(set) var note: Note?
    var tab: FriendsTab = .friends

    /// What was found by `foundBy`; nil: nothing was asked yet.
    private(set) var found: [FriendPerson]?
    private(set) var foundBy: String?

    /// Grows when somebody became a friend: a moment to celebrate.
    private(set) var newFriends = 0

    /// An answer older than the last action is not shown over it.
    @ObservationIgnored private var version = 0

    init() {}

    /// For previews and tests.
    init(sample book: FriendBook, counts: SocialCounts = SocialCounts(), tab: FriendsTab = .friends) {
        self.book = book
        self.counts = counts
        self.tab = tab
        isLoaded = true
    }

    func load() async {
        version += 1
        let mine = version
        if !isLoaded { failure = nil }
        async let suggestions = try? await rpc(FriendSuggestions(p_lang: AppConfig.language))
        async let chats = try? await rpc(FriendUnreadCounts())
        do {
            async let requests = rpc(MyFriendRequests())
            async let friends = rpc(MyFriends())
            async let social = rpc(SocialBadgeCounts())
            let (r, f, s) = try await (requests, friends, social)
            let (g, c) = await (suggestions, chats)
            guard mine == version else { return }
            book = FriendBook(
                incoming: r?.incoming ?? [], outgoing: r?.outgoing ?? [], friends: f ?? [], suggestions: (g ?? nil) ?? []
            )
            counts = s
            unread = (c ?? nil)?.by_user ?? [:]
            if !isLoaded {
                tab = FriendsRules.firstTab(friends: book.friends.count, requests: book.incoming.count)
                isLoaded = true
            }
        } catch {
            guard mine == version, !isLoaded else { return }
            failure = RpcFailure.isOffline(error)
        }
    }

    func noteWasRead() { note = nil }

    // MARK: - Actions

    func act(_ action: FriendAction, on person: FriendPerson) async {
        guard busy.insert(person.id).inserted else { return }
        defer { busy.remove(person.id) }
        note = nil
        do {
            let status = try await Self.send(action, to: person.id)
            version += 1
            book.apply(action, status: status, to: person)
            if action == .block { found?.removeAll { $0.id == person.id } }
            if book.relation(of: person) == .friend { newFriends += 1 }
            note = Self.words(action, status: status, person: person).map { Note(text: $0) }
            if action == .send || action == .accept { ChatKicks.afterChatAction() }
            ChatsCounters.shared.refreshSoon()
        } catch {
            note = Note(text: FriendsText.failure(error), isProblem: true)
        }
        // Agreed or refused, the lists on the phone may be behind.
        await load()
    }

    private static func send(_ action: FriendAction, to id: String) async throws -> String? {
        switch action {
        case .send: return try await rpc(SendFriendRequest(target: id))?.status
        case .accept: return try await rpc(RespondFriendRequest(other: id, accept: true))?.status
        case .decline: return try await rpc(RespondFriendRequest(other: id, accept: false))?.status
        case .cancel: _ = try await rpc(CancelFriendRequest(other: id))
        case .remove: _ = try await rpc(RemoveFriend(other: id))
        case .block: _ = try await rpc(BlockUser(other: id))
        case .unblock: _ = try await rpc(UnblockUser(other: id))
        }
        return nil
    }

    /// What to say after an action; nil: the list shows it by itself.
    static func words(_ action: FriendAction, status: String?, person: FriendPerson) -> String? {
        switch action {
        case .accept: FriendsText.s("toast.accepted", ["name": person.shortName])
        case .send: status == "accepted" ? FriendsText.s("toast.accepted", ["name": person.shortName]) : FriendsText.s("toast.sent")
        case .remove: FriendsText.s("toast.removed")
        case .block: FriendsText.s("toast.blocked")
        case .unblock: FriendsText.s("toast.unblocked")
        case .decline, .cancel: nil
        }
    }

    // MARK: - Search

    /// Asks a moment after the last letter; a newer term cancels an older one.
    func search(_ typed: String) async {
        guard let term = FriendsRules.term(typed) else {
            found = nil
            foundBy = nil
            return
        }
        guard term != foundBy else { return }
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
        do {
            let people = try await rpc(SearchTravellers(p_q: term)) ?? []
            guard !Task.isCancelled else { return }
            found = people
            foundBy = term
        } catch {
            guard !Task.isCancelled else { return }
            note = Note(text: FriendsText.failure(error), isProblem: true)
            found = []
            foundBy = nil
        }
    }
}

/// «Заблокированные».
@MainActor
@Observable
final class BlockedModel {
    private(set) var people: [FriendPerson]?
    private(set) var failure: Bool?
    private(set) var busy: Set<String> = []
    private(set) var note: FriendsModel.Note?

    init() {}

    init(sample people: [FriendPerson]) { self.people = people }

    func load() async {
        failure = nil
        do {
            people = try await rpc(MyBlockedUsers()) ?? []
        } catch {
            if people == nil { failure = RpcFailure.isOffline(error) }
        }
    }

    func noteWasRead() { note = nil }

    func unblock(_ person: FriendPerson) async {
        guard busy.insert(person.id).inserted else { return }
        defer { busy.remove(person.id) }
        note = nil
        do {
            _ = try await rpc(UnblockUser(other: person.id))
            people?.removeAll { $0.id == person.id }
            note = .init(text: FriendsText.s("toast.unblocked"))
        } catch {
            note = .init(text: FriendsText.failure(error), isProblem: true)
        }
    }
}

/// The feed of the friends' trips.
@MainActor
@Observable
final class FriendsFeedModel {
    private(set) var events: [FriendEvent] = []
    private(set) var isLoaded = false
    private(set) var failure: Bool?
    private(set) var note: FriendsModel.Note?
    private(set) var busy: Set<String> = []
    /// The event whose «Поеду с тобой» was just pressed: it gets the burst.
    private(set) var agreed: [String: Int] = [:]
    private(set) var next: String?

    @ObservationIgnored private var isLoadingMore = false

    init() {}

    init(sample events: [FriendEvent]) {
        self.events = events
        isLoaded = true
    }

    func load() async {
        failure = nil
        do {
            let page = try await rpc(FriendsFeedCall(p_before: nil, p_lang: AppConfig.language))
            events = page?.items ?? []
            next = page?.next
            isLoaded = true
        } catch {
            if !isLoaded { failure = RpcFailure.isOffline(error) }
        }
    }

    /// The next page, when the last card is on the screen.
    func more(after event: FriendEvent) async {
        guard event.id == events.last?.id, let before = next, !isLoadingMore else { return }
        isLoadingMore = true
        defer { isLoadingMore = false }
        guard let page = try? await rpc(FriendsFeedCall(p_before: before, p_lang: AppConfig.language)), next == before else { return }
        let known = Set(events.map(\.id))
        events += page.items.filter { !known.contains($0.id) }
        next = page.next
    }

    func noteWasRead() { note = nil }

    /// «Поеду с тобой»: shown at once, put back when the server refuses.
    func toggleGoWith(_ event: FriendEvent) async {
        guard let tour = event.tours?.first, busy.insert(event.id).inserted else { return }
        defer { busy.remove(event.id) }
        note = nil
        let wasOn = event.go_with == true
        change(event.id) { $0.go_with = !wasOn }
        if !wasOn { agreed[event.id, default: 0] += 1 }
        do {
            let answer = try await rpc(ToggleGoWith(p_owner: event.actor.id, p_tour_id: tour.id))
            change(event.id) { $0.go_with = answer.on }
            if answer.on { ChatKicks.afterChatAction() }
        } catch {
            change(event.id) { $0.go_with = wasOn }
            note = .init(text: FriendsText.failure(error), isProblem: true)
        }
    }

    func join(_ event: FriendEvent) async {
        guard let trip = event.trip, busy.insert(event.id).inserted else { return }
        defer { busy.remove(event.id) }
        note = nil
        do {
            let status = try await rpc(TripLinkJoin(p_code: trip.code))?.status ?? "requested"
            change(event.id) {
                $0.trip?.viewer_status = status
                if status == "joined" { $0.trip?.taken += 1 }
            }
            note = .init(text: FriendsText.s(status == "joined" ? "toast.joined" : "toast.requested"))
            ChatKicks.afterChatAction()
        } catch {
            note = .init(text: FriendsText.failure(error), isProblem: true)
        }
    }

    private func change(_ id: String, _ edit: (inout FriendEvent) -> Void) {
        guard let index = events.firstIndex(where: { $0.id == id }) else { return }
        edit(&events[index])
    }
}
