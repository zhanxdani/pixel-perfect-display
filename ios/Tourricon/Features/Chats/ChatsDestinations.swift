import SwiftUI
import UIKit

/// The screens other sections reach by routes (App/Routes.swift): they never
/// call a view of this section themselves.

/// `.chat(id:)`: the messages with a friend (their nickname) or the chat with
/// the team («team»), the site's /account/messages?with=….
struct ChatDestination: View {
    let id: String

    var body: some View { ConversationView(key: .messages(with: id)) }
}

/// `.bookingChat(id:organizer:)`: the chat of a booking. The database knows
/// the side of the person by itself; `organizer` only chooses the site's page.
struct BookingChatDestination: View {
    let id: String
    let organizer: Bool

    var body: some View { ConversationView(key: .booking(id)) }
}

/// `.notifications`: the bell's feed on its own, as the site's /account/notifications.
struct NotificationsDestination: View {
    @Environment(SessionStore.self) private var session
    @State private var model = FeedModel()

    var body: some View {
        Group {
            if session.isSignedIn { FeedView(model: model) } else { ChatsGuest() }
        }
        .background(Theme.background)
        .navigationTitle(Text("tab.notifications", tableName: ChatsText.table))
        .task(id: session.user?.id) { model.open(as: session.user?.id.uuidString.lowercased()) }
    }
}

/// `.notificationSettings`: opened from the profile.
struct NotificationSettingsDestination: View {
    var body: some View { NotificationSettingsView() }
}

/// What the section does when the app starts, whatever tab is open: the app
/// calls it once (App/TourriconApp.swift). The queue learns how a message is
/// sent, notifications are connected, and the unread counters start.
@MainActor
enum ChatsLaunch {
    private static var started = false

    static func start(navigator: Navigator) {
        guard !started else { return }
        started = true
        ChatOutbox.register()
        ChatsCounters.shared.attach(navigator)
        ChatsPush.shared.start(navigator: navigator)

        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in
                ChatsCounters.shared.poller.start()
                ChatsCounters.shared.poller.now()
                await ChatsPush.shared.sync()
            }
        }
        // In the background nothing is asked.
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in ChatsCounters.shared.poller.stop() }
        }
        if UIApplication.shared.applicationState != .background { ChatsCounters.shared.poller.start() }
    }
}
