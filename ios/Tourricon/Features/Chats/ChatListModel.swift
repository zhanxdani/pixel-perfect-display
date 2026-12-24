import Foundation
import Observation

/// The list of conversations: the team, the chats of bookings, the messages
/// with friends. Each part comes from its own function and fails softly, as
/// on the site: a database without one of the chats simply has no such rows.
@MainActor
@Observable
final class ChatListModel {
    private(set) var rows: [ChatRow] = []
    /// False until the server or the phone's copy gave a list.
    private(set) var isLoaded = false
    /// The list on screen is the phone's copy.
    private(set) var isStale = false
    private(set) var isOffline = false

    @ObservationIgnored let poller = Poller(.list)
    @ObservationIgnored private var owner: String?
    @ObservationIgnored private let cache: ChatCache?

    private static let cacheName = "list"

    init(cache: ChatCache? = .shared) {
        self.cache = cache
        poller.onTick { [weak self] in await self?.refresh() ?? true }
    }

    /// For previews and tests.
    convenience init(sample rows: [ChatRow]) {
        self.init(cache: nil)
        self.rows = rows
        isLoaded = true
    }

    func open(as account: String?) {
        guard account != owner else { return }
        owner = account
        rows = []
        isLoaded = false
        isStale = false
        isOffline = false
        guard let account else { return }
        if let kept: [ChatRow] = cache?.read(Self.cacheName, owner: account) {
            rows = kept
            isLoaded = true
            isStale = true
        }
        poller.now()
    }

    @discardableResult
    func refresh() async -> Bool {
        guard let account = owner else { return true }
        var offline = false
        func soft<F: RpcFunction>(_ call: F) async -> F.Answer? {
            do {
                return try await rpc(call)
            } catch {
                if RpcFailure.isOffline(error) { offline = true }
                return nil
            }
        }
        let team = await soft(MyTeamUnread())
        let friends = await soft(MyFriendChats())
        let bookings = await soft(MyBookingChats(p_lang: AppConfig.language))
        // Signed out while the server was answering: no copy of theirs is kept.
        guard account == owner, PhoneOwner().person == account else { return true }
        if offline {
            // Without a network the phone's copy stays as it is.
            isOffline = true
            isStale = isLoaded
            isLoaded = true
            return false
        }
        var others: [ChatRow] = []
        others += (bookings ?? nil)?.map { ChatRow(booking: $0) } ?? []
        others += (friends ?? nil)?.compactMap { ChatRow(friend: $0) } ?? []
        // The team's chat is always there for a signed-in person, as on the site.
        let teamRow = ChatRow(team: (team ?? nil) ?? TeamUnread(unread: 0, last_at: nil, last: nil))
        let fresh = ChatRows.ordered(team: teamRow, others: others)
        if fresh != rows { rows = fresh }
        isLoaded = true
        isStale = false
        isOffline = false
        cache?.write(fresh, Self.cacheName, owner: account)
        return true
    }
}
