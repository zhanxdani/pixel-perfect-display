import SwiftUI
import WebKit

/// Tourricon for iOS: tourricon.com in the app's own web view (docs/ios-app.md).
/// The site is rendered on the server, so nothing of it is packed into the app:
/// what changes on the site is in the app at once.
@main
struct TourriconApp: App {
    @StateObject private var model = WebModel()

    var body: some Scene {
        WindowGroup {
            RootView(model: model)
                // A https://tourricon.com/… link from a letter or a messenger
                // (universal link) opens on its own page.
                .onOpenURL { model.open($0) }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL { model.open(url) }
                }
        }
    }
}

struct RootView: View {
    @ObservedObject var model: WebModel

    var body: some View {
        ZStack {
            Color("LaunchBackground").ignoresSafeArea()
            // Under the status bar, down to the very bottom: the site keeps clear
            // of the home indicator itself (--safe-bottom), and the keyboard
            // covers the page like in Safari instead of squeezing it.
            WebView(webView: model.webView)
                .ignoresSafeArea(.all, edges: .bottom)
            switch model.phase {
            case .loading: SplashView()
            case .offline: OfflineView(retry: model.retry)
            case .ready: EmptyView()
            }
        }
        .preferredColorScheme(.light)
    }
}

struct WebView: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// The same picture as the launch screen (Info.plist, UILaunchScreen), until the
/// first page is on the screen.
struct SplashView: View {
    var body: some View {
        ZStack {
            Color("LaunchBackground").ignoresSafeArea()
            Image("LaunchLogo").accessibilityHidden(true)
        }
    }
}

struct OfflineView: View {
    let retry: () -> Void

    var body: some View {
        ZStack {
            Color("LaunchBackground").ignoresSafeArea()
            VStack(spacing: 16) {
                Image(systemName: "wifi.slash")
                    .font(.system(size: 40, weight: .regular))
                    .foregroundStyle(Color.accentColor)
                    .accessibilityHidden(true)
                Text("offline.title").font(.title2.weight(.semibold))
                Text("offline.text")
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Button(action: retry) {
                    Text("offline.retry")
                        .font(.body.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(.borderedProminent)
                .padding(.top, 8)
            }
            .padding(32)
            .frame(maxWidth: 420)
        }
    }
}
