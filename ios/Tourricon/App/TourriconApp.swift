import SwiftUI

/// Tourricon for iOS (docs/ios-native-plan.md): five tabs of the app's own
/// screens. A screen that is not written in Swift yet is the site's page
/// inside the app (WebScreen), with the same account signed in.
@main
struct TourriconApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var navigator = Navigator()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(navigator)
                .environment(SessionStore.shared)
                .environment(SignInGate.shared)
                .environment(Reachability.shared)
                .environment(Outbox.shared)
                // The colour itself, not `.accentColor`: a menu, drawn by the
                // system in a window of its own, turns that one into its blue.
                .tint(Color("AccentColor"))
                // Light or dark as the phone is set, or as chosen in «Профиль»
                // (AppAppearance). The site's pages inside stay light (WebScreen).
                .followsAppAppearance()
                .task {
                    OutboxKinds.register()
                    SessionStore.shared.onPersonLeft = { PersonalData.forget() }
                    SessionStore.shared.onPersonCame = { person in
                        OutboxKinds.signedIn(as: person)
                        Task { await ChatsPush.shared.sync() }
                    }
                    SessionStore.shared.start()
                    Reachability.shared.start()
                    Outbox.shared.start(following: Reachability.shared)
                    // Notifications belong to the «Чаты» section; its tab may
                    // never be opened, so the app starts them.
                    ChatsLaunch.start(navigator: navigator)
                    // The tour-day Live Activity starts from the ticket kept
                    // on the phone, whichever screen is open (docs/ios-wallet.md).
                    Wallet.start()
                }
                // A https://tourricon.com/… link from a letter or a messenger
                // (universal link) opens on its own screen.
                .onOpenURL { navigator.open(url: $0) }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL { navigator.open(url: url) }
                }
        }
    }
}
