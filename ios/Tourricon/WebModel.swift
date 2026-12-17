import SwiftUI
import WebKit

/// The web view and everything the app decides for it: which addresses stay in
/// the app, what the site may ask the app for, what to show without a network.
@MainActor
final class WebModel: NSObject, ObservableObject {
    enum Phase { case loading, ready, offline }

    @Published private(set) var phase: Phase = .loading
    let webView: WKWebView

    private let google = GoogleSignIn()
    private var failedURL: URL?
    private var lastOpened: (url: URL, at: Date)?

    override init() {
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = AppConfig.userAgentName
        // Like Safari: video plays in the page, and without sound it may start itself.
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = .audio
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()

        webView.configuration.userContentController.add(self, name: AppConfig.messageHandler)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        // The site lays itself out by env(safe-area-inset-*): no insets from the app.
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        let background = UIColor(named: "LaunchBackground") ?? .white
        webView.isOpaque = false
        webView.backgroundColor = background
        webView.scrollView.backgroundColor = background
        webView.underPageBackgroundColor = background
        #if DEBUG
        webView.isInspectable = true
        #endif

        webView.load(URLRequest(url: AppConfig.startURL))
    }

    /// A link to the site that the system handed to the app.
    func open(_ url: URL) {
        guard AppConfig.isSite(url) else { return }
        // SwiftUI may deliver one link twice (onOpenURL and the user activity).
        if let last = lastOpened, last.url == url, Date().timeIntervalSince(last.at) < 2 { return }
        lastOpened = (url, Date())
        webView.load(URLRequest(url: url))
    }

    func retry() {
        phase = .loading
        webView.load(URLRequest(url: failedURL ?? webView.url ?? AppConfig.startURL))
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

extension WebModel: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Only the site's own pages, not a frame of another site inside one.
        guard message.name == AppConfig.messageHandler, message.frameInfo.isMainFrame,
              let page = message.frameInfo.request.url, AppConfig.isSite(page),
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return }

        switch type {
        case "googleSignIn":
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
        default:
            break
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
