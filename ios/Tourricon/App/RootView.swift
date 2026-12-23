import SwiftUI

/// The root of the app: the tab bar (the system's, so it is Liquid Glass on
/// iOS 26) and, in every tab, a stack of screens opened by routes.
struct RootView: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SignInGate.self) private var gate
    @Environment(SessionStore.self) private var session
    @Environment(\.scenePhase) private var scenePhase
    /// A trip that got into the passport since the last look.
    @State private var arrival = StampArrival()
    /// Joins the tour cards with the pages they open (TourOpening.swift).
    @Namespace private var tourZoom

    var body: some View {
        @Bindable var gate = gate
        TabView(selection: Binding(get: { navigator.selectedTab }, set: { navigator.select($0) })) {
            ForEach(AppTab.allCases) { tab in
                NavigationStack(path: Binding(get: { navigator.path(of: tab) }, set: { navigator.paths[tab] = $0 })) {
                    TabRoot(tab: tab)
                        .navigationDestination(for: Route.self) { RouteDestination(route: $0) }
                }
                .tabItem { Label(LocalizedStringKey(tab.titleKey), systemImage: tab.symbol) }
                .badge(navigator.badges[tab] ?? 0)
                .tag(tab)
            }
        }
        .environment(\.tourZoom, tourZoom)
        // A light tap under the finger when the tab changes; the bar's own
        // Liquid Glass spring draws the move.
        .sensoryFeedback(.selection, trigger: navigator.selectedTab)
        // «Sign in when an action needs it» (SignInGate).
        .sheet(item: $gate.request) { SignInSheet(request: $0) }
        .sheet(item: $arrival.news) { news in
            StampArrivalSheet(news: news, onStruck: arrival.struck) {
                arrival.news = nil
                navigator.open(.passport)
            }
        }
        .task(id: "\(session.user?.id.uuidString ?? "")|\(scenePhase == .active)") {
            guard session.isReady, scenePhase == .active else { return }
            await arrival.check(account: session.user?.id.uuidString.lowercased())
        }
    }
}

/// The first screen of a tab: one file per section, `Features/<Name>/<Name>Root.swift`.
/// A section replaces only its own file.
private struct TabRoot: View {
    let tab: AppTab

    var body: some View {
        switch tab {
        case .tours: ToursRoot()
        case .battle: BattleRoot()
        case .hike: HikeRoot()
        case .chats: ChatsRoot()
        case .profile: ProfileRoot()
        }
    }
}

/// The screen of a route. Each case belongs to a section, which owns the view
/// (`Features/<Name>/<Name>Destinations.swift`) and replaces the site's page
/// with its own screen there, without touching this file.
struct RouteDestination: View {
    let route: Route

    var body: some View {
        switch route {
        case .tour(let slug): TourDestination(slug: slug)
        case .booking(let id): BookingDestination(id: id)
        case .ticket(let bookingID): TicketDestination(bookingID: bookingID)
        case .chat(let id): ChatDestination(id: id)
        case .bookingChat(let id, let organizer): BookingChatDestination(id: id, organizer: organizer)
        case .notifications: NotificationsDestination()
        case .notificationSettings: NotificationSettingsDestination()
        case .contest(let slug): ContestDestination(slug: slug)
        case .organizer(let part): OrganizerRoot(part: part)
        case .account(let part): AccountDestination(part: part)
        case .passport: PassportScreen()
        case .quiz: QuizScreen()
        case .web(let path): WebScreen(path: path)
        }
    }
}
