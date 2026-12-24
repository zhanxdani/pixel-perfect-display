import Foundation

/// What the app opens, how it names itself to the site and which backend it
/// talks to (docs/ios-app.md). The values of one build are in
/// Config/Base.xcconfig and reach the code through Info.plist.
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
        // «NativeTabs/1»: the app draws the tabs and keeps the session itself
        // (hasNativeTabs in src/lib/iosApp.ts).
        return "Mobile/15E148 TourriconApp/\(version ?? "1.0.0") NativeTabs/1"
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

    /// The address of a photo kept in the database: a full address as it is,
    /// a path of the site («/demo/…», «/images/…») with the site's host.
    static func mediaURL(_ address: String?) -> URL? {
        guard let address = address?.trimmingCharacters(in: .whitespacesAndNewlines), !address.isEmpty else { return nil }
        if address.hasPrefix("/") { return URL(string: address, relativeTo: startURL)?.absoluteURL }
        return URL(string: address)
    }

    // MARK: - The site's pages inside the app

    /// The language of the app's own screens, and of the site's pages it opens:
    /// the phone's, when it is one of the site's three.
    static var language: String {
        let code = Bundle.main.preferredLocalizations.first ?? "ru"
        return ["ru", "en", "ky"].contains(code) ? code : "ru"
    }

    /// Pages the site has in Russian only (src/i18n/index.ts, TRANSLATED_PAGES)
    /// and the short links of a business card (src/routes/g.ts, i.ts): they open
    /// without a language prefix.
    private static let russianOnly = ["/organizer", "/admin", "/auth", "/shop-cabinet", "/hotel-cabinet", "/checkin", "/g", "/i"]

    /// The address of a page of the site: "/tours" → https://tourricon.com/en/tours
    /// on an English phone. The path may carry a query and a fragment.
    static func siteURL(path: String, language: String = AppConfig.language) -> URL {
        var path = path.hasPrefix("/") ? path : "/" + path
        let bare = String(path.prefix { $0 != "?" && $0 != "#" })
        let rest = String(path.dropFirst(bare.count))
        let translated = !russianOnly.contains { bare == $0 || bare.hasPrefix($0 + "/") }
        let prefixed = ["/en", "/ky"].contains { bare == $0 || bare.hasPrefix($0 + "/") }
        if language != "ru", translated, !prefixed {
            path = "/" + language + (bare == "/" ? "" : bare) + rest
        }
        var origin = URLComponents()
        origin.scheme = startURL.scheme
        origin.host = startURL.host
        origin.port = startURL.port
        return URL(string: (origin.string ?? "https://tourricon.com") + path) ?? startURL
    }

    // MARK: - The backend

    private static func setting(_ key: String, debugVariable: String) -> String {
        #if DEBUG
        if let value = ProcessInfo.processInfo.environment[debugVariable], !value.isEmpty { return value }
        #endif
        return (Bundle.main.object(forInfoDictionaryKey: key) as? String) ?? ""
    }

    /// The Supabase project of the site (the same as VITE_SUPABASE_URL in the
    /// site's build, docs/deploy.md). A debug build can be pointed at another
    /// one: TOURRICON_SUPABASE_URL and TOURRICON_SUPABASE_KEY.
    static let supabaseURL: URL = {
        #if DEBUG
        if let raw = ProcessInfo.processInfo.environment["TOURRICON_SUPABASE_URL"],
           let url = URL(string: raw), url.host != nil {
            return url
        }
        #endif
        let host = (Bundle.main.object(forInfoDictionaryKey: "TourriconSupabaseHost") as? String) ?? ""
        return URL(string: "https://\(host)") ?? URL(string: "https://invalid.localhost")!
    }()

    /// The publishable key: public, the site's pages carry the same one. Not a secret.
    static let supabaseKey = setting("TourriconSupabaseKey", debugVariable: "TOURRICON_SUPABASE_KEY")

    /// The site's Google OAuth client (VITE_GOOGLE_CLIENT_ID): public as well.
    static let googleClientID = setting("TourriconGoogleClientID", debugVariable: "TOURRICON_GOOGLE_CLIENT_ID")
    static let googleAuthAddress = "https://accounts.google.com/o/oauth2/v2/auth"
}
