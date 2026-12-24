import Foundation
import Observation
import UIKit

/// How much is unread, for the tab's badge and the app's icon: the three
/// chats and the bell, each counted by its own function as on the site
/// (my_chat_unread, my_friend_unread, my_team_unread, social_badge_counts).
/// Asked once a minute while the app is in front, and whenever something
/// changes; the server sends no badge (docs/push.md).
@MainActor
@Observable
final class ChatsCounters {
    static let shared = ChatsCounters()

    private(set) var messages = 0
    private(set) var bell = 0
    /// Friend requests that wait: the row «Друзья» of the profile shows them.
    /// The bell counts their notifications, so the badges do not.
    private(set) var requests = 0

    var total: Int { messages + bell }

    @ObservationIgnored let poller = Poller(.counters)
    @ObservationIgnored private weak var navigator: Navigator?
    @ObservationIgnored private var soon: Task<Void, Never>?

    init() {
        poller.onTick { [weak self] in await self?.refresh() ?? true }
    }

    func attach(_ navigator: Navigator) {
        self.navigator = navigator
    }

    /// A moment later, so that several changes in a row ask once.
    func refreshSoon() {
        soon?.cancel()
        soon = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled else { return }
            await self?.refresh()
        }
    }

    /// The bell was read on this screen: its part of the badge goes at once.
    func bellRead() {
        bell = 0
        show()
    }

    @discardableResult
    func refresh() async -> Bool {
        guard SessionStore.shared.isSignedIn, let person = PhoneOwner().person else {
            messages = 0
            bell = 0
            requests = 0
            show()
            return true
        }
        // A sign-in made on another screen: the device is registered under the new account.
        if !ChatsPush.shared.isRegistered { await ChatsPush.shared.sync() }
        // Each count fails softly: a database without one of the chats has no such function.
        async let booking = try? await rpc(ChatsBookingUnread())
        async let friends = try? await rpc(MyFriendUnread())
        async let team = try? await rpc(MyTeamUnread())
        async let social = try? await rpc(SocialBadgeCounts())
        let (b, f, t, s) = await (booking, friends, team, social)
        // Signed out while the server was answering: the number is not of who is here now.
        guard PhoneOwner().person == person else { return true }
        let answered = b != nil || f != nil || t != nil || s != nil
        guard answered else { return false }
        messages = ChatsCounters.sum(booking: b, friends: f, team: t)
        bell = max(0, s?.unread ?? 0)
        requests = max(0, s?.requests ?? 0)
        show()
        return true
    }

    nonisolated static func sum(booking: BookingUnread?, friends: FriendUnread?, team: TeamUnread?) -> Int {
        max(0, booking?.tourist ?? 0) + max(0, booking?.organizer ?? 0)
            + max(0, friends?.total ?? 0) + max(0, team?.unread ?? 0)
    }

    private func show() {
        navigator?.setBadge(total, for: .chats)
        ChatsPush.shared.setIconBadge(total)
    }
}
