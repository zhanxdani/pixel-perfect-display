import SwiftUI

/// The screen other sections reach by the route `.chat(id:)`. For now the
/// site's page.
struct ChatDestination: View {
    let id: String

    var body: some View { WebScreen(path: Route.chat(id: id).webPath) }
}

/// The route `.bookingChat(id:organizer:)`. For now the site's page.
struct BookingChatDestination: View {
    let id: String
    let organizer: Bool

    var body: some View { WebScreen(path: Route.bookingChat(id: id, organizer: organizer).webPath) }
}

/// The route `.notifications`. For now the site's page.
struct NotificationsDestination: View {
    var body: some View { WebScreen(path: Route.notifications.webPath) }
}

/// The route `.notificationSettings`. For now the site's settings.
struct NotificationSettingsDestination: View {
    var body: some View { WebScreen(path: Route.notificationSettings.webPath) }
}

/// What the section does when the app starts, whatever tab is open: the app
/// calls it once (App/TourriconApp.swift). Nothing yet.
@MainActor
enum ChatsLaunch {
    static func start(navigator: Navigator) {}
}
