import Foundation
import Supabase

/// One account in the app's own screens and in the site's pages inside it
/// (docs/ios-app.md, «Одна сессия»).
///
/// The app keeps the session and is the only one that renews it: two clients
/// renewing one session would sooner or later use a refresh token the other
/// has already spent, and the server would end the session for both. So:
///
/// - a page that needs a fresh access token asks the app («sessionRefresh»)
///   instead of the server, and never gets the refresh token: it stays in the
///   Keychain, the page gets a placeholder in its place;
/// - a page tells the app which session it holds when it loads and whenever
///   that changes («sessionSync»). A sign-in made on the page (Telegram,
///   WhatsApp, the site's form) is taken over by the app; a sign-in made in the
///   app is handed to the page; a session the app signed out of is dropped;
/// - the site's «Выйти» tells the app («signedOut»), the app's sign-out tells
///   every open page (the event «tourricon:session», and the page asks again).
@MainActor
enum WebSessionBridge {
    /// What a page holds in place of the refresh token (src/lib/iosApp.ts
    /// never sends it to the server).
    static let refreshPlaceholder = "tourricon-ios-app"
    static let changedEvent = "tourricon:session"

    private static var pages: [Weak] = []
    private final class Weak {
        weak var model: WebModel?
        init(_ model: WebModel) { self.model = model }
    }

    static func register(_ model: WebModel) {
        pages.removeAll { $0.model == nil }
        pages.append(Weak(model))
    }

    /// The app signed in or out: every open page asks who is signed in now.
    static func sessionChanged() {
        pages.removeAll { $0.model == nil }
        for page in pages { page.model?.dispatch(event: changedEvent) }
    }

    /// The reply to «sessionSync».
    static func sync(accessToken: String?, refreshToken: String?) async -> [String: Any] {
        switch await SessionStore.shared.sync(webAccessToken: accessToken, webRefreshToken: refreshToken) {
        case .same: return ["status": "same"]
        case .adopted: return ["status": "adopted"]
        case .signedOut: return ["status": "signedOut"]
        case .later: return ["status": "later"]
        case .use(let session): return ["status": "use", "session": payload(session)]
        }
    }

    /// The reply to «sessionRefresh»: the session, or NSNull when nobody is signed in.
    static func refresh() async throws -> Any {
        guard let session = try await SessionStore.shared.sessionForWeb() else { return NSNull() }
        return payload(session)
    }

    /// The fields of Supabase Auth's token answer the page needs; it reads the
    /// user itself with the access token.
    private static func payload(_ session: Session) -> [String: Any] {
        [
            "access_token": session.accessToken,
            "refresh_token": refreshPlaceholder,
            "token_type": session.tokenType,
            "expires_at": Int(session.expiresAt),
            "expires_in": max(0, Int(session.expiresAt - Date().timeIntervalSince1970)),
        ]
    }
}
