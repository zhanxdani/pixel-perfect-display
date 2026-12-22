import SwiftUI
import WebKit

/// One web view with a page of the site and everything the app decides for
/// it: which addresses stay in the app, what the site may ask the app for,
/// what to show without a network. Every WebScreen has its own; they share
/// the site's storage and cookies (the default data store), so a person is
/// signed in on all of them at once.
@MainActor
final class WebModel: NSObject, ObservableObject {
    enum Phase { case loading, ready, offline }

    @Published private(set) var phase: Phase = .loading
    let webView: WKWebView
    /// The page this web view starts on, and returns to.
    let start: URL
    /// Set by the screen that shows the web view: closes it when the site's
    /// «Назад» has nowhere to go in the page's own history. False: not closed.
    var onBack: (() -> Bool)?

    /// Whether a swipe from the edge closes the screen. With a page of the site
    /// to go back to, the swipe is the web view's own; «Нет соединения» covers
    /// the web view, and its swipe with it.
    var swipeCloses: Bool { phase != .ready || !webView.canGoBack }

    private let google = GoogleSignIn()
    private var failedURL: URL?

    init(start: URL = AppConfig.startURL) {
        self.start = start
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = AppConfig.userAgentName
        // Like Safari: video plays in the page, and without sound it may start itself.
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = .audio
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()

        // Through a weak link: the web view keeps its message handler alive,
        // and would keep this model, and itself, for ever.
        webView.configuration.userContentController.addScriptMessageHandler(
            WeakMessageHandler(self), contentWorld: .page, name: AppConfig.messageHandler
        )
        WebSessionBridge.register(self)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        // The site lays itself out by env(safe-area-inset-*): no insets from the app.
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        // The site has one light look (docs/app-shell.md): its pages stay light
        // in the app's dark theme too. Above the page, under the status bar,
        // WebScreen shows the app's own background, so the bar stays readable.
        webView.overrideUserInterfaceStyle = .light
        let background = UIColor(named: "SiteBackground") ?? .white
        webView.isOpaque = false
        webView.backgroundColor = background
        webView.scrollView.backgroundColor = background
        webView.underPageBackgroundColor = background
        #if DEBUG
        webView.isInspectable = true
        #endif

        webView.load(URLRequest(url: start))
    }

    /// Back to the page the web view started on (a tap on the current tab).
    func returnToStart() {
        if webView.url == start, phase == .ready {
            webView.scrollView.setContentOffset(.zero, animated: true)
        } else {
            phase = phase == .offline ? .loading : phase
            webView.load(URLRequest(url: start))
        }
    }

    /// The app tells the page something happened (src/lib/iosApp.ts listens).
    func dispatch(event name: String) {
        webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('\(name)'))", completionHandler: nil)
    }

    func retry() {
        phase = .loading
        webView.load(URLRequest(url: failedURL ?? webView.url ?? start))
    }

    /// Outside the app: another site in Safari (or that site's own app), a
    /// phone number, a letter, Telegram, WhatsApp.
    private func openOutside(_ url: URL) {
        let blocked = ["file", "javascript", "data", "blob", "about"]
        guard let scheme = url.scheme?.lowercased(), !blocked.contains(scheme) else { return }
        UIApplication.shared.open(url)
    }

    private func presenter() -> UIViewController? {
        var top = webView.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }
}

// MARK: - Which addresses stay in the app

extension WebModel: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url else { return .cancel }
        // Frames inside a page (a video player, a map) load what they need.
        if let frame = navigationAction.targetFrame, !frame.isMainFrame { return .allow }
        let newWindow = navigationAction.targetFrame == nil

        if AppConfig.isSite(url) {
            // A file to save: Safari knows how.
            if navigationAction.shouldPerformDownload {
                openOutside(url)
                return .cancel
            }
            // target="_blank" and window.open: the app has one window.
            if newWindow {
                webView.load(navigationAction.request)
                return .cancel
            }
            return .allow
        }
        if AppConfig.isSignInStep(url) {
            if newWindow {
                webView.load(navigationAction.request)
                return .cancel
            }
            return .allow
        }
        if url.scheme?.lowercased() == "about" { return .allow }
        openOutside(url)
        return .cancel
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        failedURL = nil
        phase = .ready
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let failure = error as NSError
        // Not a failure: the app itself stopped the load (a link opened outside,
        // a newer link came in).
        guard failure.domain == NSURLErrorDomain, failure.code != NSURLErrorCancelled else {
            if phase == .loading, webView.url != nil { phase = .ready }
            return
        }
        failedURL = failure.userInfo[NSURLErrorFailingURLErrorKey] as? URL
        phase = .offline
    }

    /// iOS stopped the page's process (memory): load the page again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

// MARK: - The browser's own dialogs, which a web view leaves to the app

extension WebModel: WKUIDelegate {
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: String(localized: "dialog.ok"), style: .default) { _ in done.resume() })
            show(alert) { done.resume() }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: String(localized: "dialog.cancel"), style: .cancel) { _ in done.resume(returning: false) })
            alert.addAction(UIAlertAction(title: String(localized: "dialog.ok"), style: .default) { _ in done.resume(returning: true) })
            show(alert) { done.resume(returning: false) }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo) async -> String? {
        await withCheckedContinuation { (done: CheckedContinuation<String?, Never>) in
            let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            alert.addTextField { $0.text = defaultText }
            alert.addAction(UIAlertAction(title: String(localized: "dialog.cancel"), style: .cancel) { _ in done.resume(returning: nil) })
            alert.addAction(UIAlertAction(title: String(localized: "dialog.ok"), style: .default) { [weak alert] _ in
                done.resume(returning: alert?.textFields?.first?.text ?? "")
            })
            show(alert) { done.resume(returning: nil) }
        }
    }

    /// Shows the dialog; `otherwise` runs when there is nothing to show it on.
    private func show(_ alert: UIAlertController, otherwise: () -> Void) {
        guard let presenter = presenter() else { return otherwise() }
        presenter.present(alert, animated: true)
    }
}

// MARK: - What the site asks the app for

/// The web view holds its message handler strongly; this holds the model weakly.
@MainActor
private final class WeakMessageHandler: NSObject, WKScriptMessageHandlerWithReply {
    private weak var model: WebModel?

    init(_ model: WebModel) { self.model = model }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let model else { return replyHandler(nil, "closed") }
        model.receive(message, reply: replyHandler)
    }
}

extension WebModel {
    /// A message from a page: window.webkit.messageHandlers.tourricon.postMessage({type: …}).
    /// The page gets the reply as the promise postMessage returns.
    fileprivate func receive(_ message: WKScriptMessage, reply: @escaping (Any?, String?) -> Void) {
        // Only the site's own pages, not a frame of another site inside one.
        guard message.name == AppConfig.messageHandler, message.frameInfo.isMainFrame,
              let page = message.frameInfo.request.url, AppConfig.isSite(page),
              let body = message.body as? [String: Any], let type = body["type"] as? String else {
            return reply(nil, "refused")
        }

        switch type {
        case "googleSignIn":
            reply(nil, nil)
            guard let raw = body["url"] as? String, let url = URL(string: raw), GoogleSignIn.accepts(url) else {
                return answerGoogle("failed")
            }
            google.start(url, in: webView.window) { [weak self] outcome in
                guard let self else { return }
                switch outcome {
                // Google's answer, on the site's own /auth/google: the page that
                // started the sign-in kept the nonce in this web view.
                case .returned(let address): self.webView.load(URLRequest(url: address))
                case .cancelled: self.answerGoogle("cancelled")
                case .failed: self.answerGoogle("failed")
                }
            }
        // The site's «Назад» with no page of its own to go back to: the
        // screen closes, when it is one opened on top of a tab.
        case "back":
            reply(onBack?() ?? false, nil)
        // Who is signed in: WebSessionBridge (docs/ios-app.md, «Одна сессия»).
        case "sessionSync":
            Task {
                reply(await WebSessionBridge.sync(
                    accessToken: body["access_token"] as? String,
                    refreshToken: body["refresh_token"] as? String
                ), nil)
            }
        case "sessionRefresh":
            Task {
                do {
                    reply(try await WebSessionBridge.refresh(), nil)
                } catch {
                    reply(nil, "offline")
                }
            }
        case "signedOut":
            Task {
                await SessionStore.shared.webSignedOut(sessionID: body["session_id"] as? String)
                reply(true, nil)
            }
        default:
            reply(nil, "unknown")
        }
    }

    /// The page is waiting for this event (iosAppGoogleSignIn in src/lib/iosApp.ts).
    private func answerGoogle(_ status: String) {
        webView.evaluateJavaScript(
            "window.dispatchEvent(new CustomEvent('tourricon:google-sign-in', { detail: '\(status)' }))",
            completionHandler: nil
        )
    }
}
