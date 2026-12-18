import SwiftUI

/// Tourricon for iOS (docs/ios-native-plan.md): five tabs of the app's own
/// screens. A screen that is not written in Swift yet is the site's page
/// inside the app (WebScreen), with the same account signed in.
@main
struct TourriconApp: App {
    @State private var navigator = Navigator()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(navigator)
                .environment(SessionStore.shared)
                .environment(SignInGate.shared)
                .environment(Reachability.shared)
                .environment(Outbox.shared)
                .tint(.accentColor)
                // The site has one light look (docs/app-shell.md); so does the app.
                .preferredColorScheme(.light)
                .task {
                    SessionStore.shared.start()
                    Reachability.shared.start()
                    Outbox.shared.start(following: Reachability.shared)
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
