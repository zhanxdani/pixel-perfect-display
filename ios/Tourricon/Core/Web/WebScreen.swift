import SwiftUI
import WebKit

/// A page of the site inside the app: the stand-in for every screen that is
/// not written in Swift yet (docs/ios-native-plan.md).
///
///     WebScreen(path: "/account/reviews")
///
/// The path is the site's, without a language prefix: the page opens in the
/// phone's language. The page keeps its own header (title, «Назад», language);
/// the site's tab bar is not drawn inside the app, the app has its own.
/// The same account is signed in as in the app's own screens (WebSessionBridge).
/// The page is light in both themes (WebModel); the strip under the status bar
/// is the app's background, so the bar's text stays readable in the dark one.
struct WebScreen: View {
    @StateObject private var model: WebModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.isPresented) private var isPresented
    /// Changes when the person taps the tab this screen is the start of.
    private let returnSignal: Int

    init(path: String, returnSignal: Int = 0) {
        _model = StateObject(wrappedValue: WebModel(start: AppConfig.siteURL(path: path)))
        self.returnSignal = returnSignal
    }

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            // Under the status bar, down to the very bottom: the site keeps
            // clear of the tab bar and the home indicator itself
            // (--safe-bottom), and the keyboard covers the page like in Safari
            // instead of squeezing it.
            WebView(webView: model.webView)
                .ignoresSafeArea(.all, edges: .bottom)
            switch model.phase {
            case .loading: SplashView()
            case .offline: OfflineView(retry: model.retry)
            case .ready: EmptyView()
            }
        }
        // The site's header is the screen's header.
        .toolbar(.hidden, for: .navigationBar)
        // Without the bar the system's swipe back needs help, and the header has
        // no «Назад» for a guest.
        .background(BackSwipe { [model] in model.swipeCloses })
        .onAppear {
            model.onBack = { [isPresented] in
                guard isPresented else { return false }
                dismiss()
                return true
            }
        }
        .onChange(of: returnSignal) { model.returnToStart() }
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
            Theme.background.ignoresSafeArea()
            Image("LaunchLogo").accessibilityHidden(true)
        }
    }
}

struct OfflineView: View {
    let retry: () -> Void

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            ErrorState(
                title: "offline.title",
                message: "offline.text",
                symbol: "wifi.slash",
                retryTitle: "offline.retry",
                retry: retry
            )
        }
    }
}
