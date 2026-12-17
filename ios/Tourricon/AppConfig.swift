import Foundation

/// What the shell opens and how it names itself to the site (docs/ios-app.md).
enum AppConfig {
    /// The site's start address. A debug build can be pointed at another one,
    /// e.g. a local `vite dev`: the environment variable TOURRICON_START_URL
    /// (docs/ios-app.md, «Сборка»). A release build always opens tourricon.com.
    static let startURL: URL = {
        #if DEBUG
        if let raw = ProcessInfo.processInfo.environment["TOURRICON_START_URL"],
           let url = URL(string: raw), url.host != nil {
            return url
        }
        #endif
        return URL(string: "https://tourricon.com/?source=ios")!
    }()

    static var siteHost: String { startURL.host ?? "tourricon.com" }

    /// Added to the web view's user agent: the site knows the app by it on
    /// every page (src/lib/iosApp.ts).
    static let userAgentName: String = {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        return "Mobile/15E148 TourriconApp/\(version ?? "1.0.0")"
    }()

    /// The one name the site's pages call the app by: window.webkit.messageHandlers.tourricon.
    static let messageHandler = "tourricon"

    /// Sign-in with Google (src/lib/oauth.ts): Google's own address, and the
    /// site's page Google sends the answer to.
    static let googleHost = "accounts.google.com"
    static let googleReturnPath = "/auth/google"
    static var googleReturnAddress: String { "https://\(siteHost)\(googleReturnPath)" }

    /// Sign-in with Telegram (src/lib/telegram.ts) leaves the site for Telegram's
    /// own page and comes back through the Edge Function telegram-auth. Both are
    /// steps of one sign-in and stay in the web view, or the person would end up
    /// signed in in Safari instead of the app. Telegram, unlike Google, allows
    /// web views.
    static func isSignInStep(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return false }
        if host == "oauth.telegram.org" { return true }
        return host.hasSuffix(".supabase.co") && url.path.hasPrefix("/functions/v1/telegram-auth/")
    }

    /// A page of the site itself: it opens in the app. Everything else opens outside.
    static func isSite(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = url.host?.lowercased() else { return false }
        guard scheme == startURL.scheme, url.port == startURL.port else { return false }
        return host == siteHost || host == "www.\(siteHost)"
    }
}
