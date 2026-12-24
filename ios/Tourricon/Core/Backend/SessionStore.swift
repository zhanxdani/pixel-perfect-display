import Foundation
import Observation
import Supabase

/// Who is signed in. The app keeps the one session (Keychain) and is the only
/// one to renew it; the site's pages inside the app get it from here
/// (docs/ios-app.md, «Одна сессия»).
///
///     @Environment(SessionStore.self) private var session
///     if let user = session.user { … }
@MainActor
@Observable
final class SessionStore {
    static let shared = SessionStore()

    /// False until the Keychain has been read.
    private(set) var isReady = false
    private(set) var session: Session?

    var user: User? { session?.user }
    var isSignedIn: Bool { session != nil }

    @ObservationIgnored private let client = Backend.client
    @ObservationIgnored private let google = GoogleSignIn()
    @ObservationIgnored private var listening = false
    /// Sessions this phone signed out of: a page of the site that still holds
    /// one of them is told so instead of bringing it back.
    @ObservationIgnored private var signedOutSessions = RecentIDs(key: "tourricon.signedOutSessions")

    /// The person who was signed in is not any more, however it came: what the
    /// phone keeps of them goes (App/PersonalData.swift). Set before `start`.
    @ObservationIgnored var onPersonLeft: (@MainActor () -> Void)?
    /// Somebody is signed in: at the launch, and after a sign-in.
    @ObservationIgnored var onPersonCame: (@MainActor (String) -> Void)?
    @ObservationIgnored private var followed: String?

    /// Work to finish while the session still answers, before this phone
    /// forgets it: a section's goodbye to the server (the push token of the
    /// device). Together it gets a moment, not more: signing out does not wait
    /// for the network. What is on the phone itself is not cleaned here:
    /// a session also ends without «Выйти» (`onPersonLeft`).
    @ObservationIgnored private var beforeSignOut: [@MainActor () async -> Void] = []

    func onSignOut(_ work: @escaping @MainActor () async -> Void) {
        beforeSignOut.append(work)
    }

    /// Starts following the session. Called once, when the app starts.
    func start() {
        guard !listening else { return }
        listening = true
        Task { [weak self] in
            guard let changes = self?.client.auth.authStateChanges else { return }
            for await (event, session) in changes {
                self?.apply(event, session)
            }
        }
    }

    private func apply(_ event: AuthChangeEvent, _ next: Session?) {
        let before = session.flatMap { AccessToken.sessionID($0.accessToken) }
        session = next
        isReady = true
        let person = next?.user.id.uuidString.lowercased()
        PhoneOwner().change(to: person) { onPersonLeft?() }
        if let person, person != followed { onPersonCame?(person) }
        followed = person
        let after = next.flatMap { AccessToken.sessionID($0.accessToken) }
        // The open pages of the site ask again who is signed in.
        if event == .signedIn || event == .signedOut || before != after {
            WebSessionBridge.sessionChanged()
        }
    }

    // MARK: - Signing in and out

    func signIn(email: String, password: String) async throws {
        _ = try await client.auth.signIn(
            email: email.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password
        )
    }

    /// Google in the system sign-in window, as on the site (src/lib/oauth.ts):
    /// Google answers with an ID token to the site's /auth/google, the window
    /// closes on that address, and Supabase Auth turns the token into a session.
    func signInWithGoogle() async throws {
        let request = try GoogleSignIn.Request()
        let outcome = await withCheckedContinuation { (done: CheckedContinuation<GoogleSignIn.Outcome, Never>) in
            google.start(request.url, in: nil) { done.resume(returning: $0) }
        }
        switch outcome {
        case .cancelled:
            throw CancellationError()
        case .failed:
            throw GoogleSignIn.Failure.noAnswer
        case .returned(let address):
            let idToken = try request.idToken(from: address)
            _ = try await client.auth.signInWithIdToken(
                credentials: .init(provider: .google, idToken: idToken, nonce: request.nonce)
            )
        }
    }

    /// Apple's answer to `request`, turned into a session (docs/apple-sign-in.md).
    func signInWithApple(_ answer: AppleSignIn.Answer, request: AppleSignIn.Request) async throws {
        // Before anything can fail: Apple does not give the name again.
        if let name = answer.name { AppleSignIn.NameShelf().keep(name, of: answer.person) }
        do {
            let session = try await client.auth.signInWithIdToken(
                credentials: .init(provider: .apple, idToken: answer.idToken, nonce: request.nonce)
            )
            let userID = session.user.id.uuidString.lowercased()
            Task { await AppleSignIn.finish(answer, userID: userID) }
        } catch is AuthError {
            throw AppleSignIn.Failure.refused
        }
    }

    /// Signs this phone out; the person's other devices stay signed in.
    func signOut() async {
        if let token = session?.accessToken, let id = AccessToken.sessionID(token) {
            signedOutSessions.insert(id)
        }
        if session != nil, !beforeSignOut.isEmpty {
            let work = beforeSignOut
            await withTaskGroup(of: Void.self) { group in
                group.addTask { for step in work { await step() } }
                group.addTask { try? await Task.sleep(for: .milliseconds(1500)) }
                await group.next()
                group.cancelAll()
            }
        }
        do {
            try await client.auth.signOut(scope: .local)
        } catch {
            // Without a network the server is not told, but the phone forgets
            // the session all the same.
            if client.auth.currentSession != nil { try? await client.auth.signOut(scope: .local) }
        }
    }

    // MARK: - The site's pages inside the app

    /// What the app answers a page of the site that asks «who is signed in?».
    enum WebAnswer {
        /// The page already has the app's session, or both have none.
        case same
        /// The page signed in (Telegram, WhatsApp, the site's own form) and the app took its session.
        case adopted
        /// The page takes the app's session.
        case use(Session)
        /// The page drops its session.
        case signedOut
        /// No network to decide: the page stays as it is and asks later.
        case later
    }

    /// A page of the site tells which session it holds, if any.
    func sync(webAccessToken: String?, webRefreshToken: String?) async -> WebAnswer {
        let webID = webAccessToken.flatMap(AccessToken.sessionID)
        if let own = client.auth.currentSession {
            if webID != nil, webID == AccessToken.sessionID(own.accessToken) { return .same }
            do {
                return .use(try await client.auth.session)
            } catch let error as AuthError {
                if case .sessionMissing = error { return webAccessToken == nil ? .same : .signedOut }
                return isRejected(error) ? .signedOut : .later
            } catch {
                return .later
            }
        }
        guard let webAccessToken, let webRefreshToken, let webID else {
            return webAccessToken == nil ? .same : .signedOut
        }
        // A session this phone signed out of, or one the app used to hold (the
        // page has only the placeholder of its refresh token): it is over.
        if signedOutSessions.contains(webID) || webRefreshToken == WebSessionBridge.refreshPlaceholder {
            return .signedOut
        }
        do {
            _ = try await client.auth.setSession(accessToken: webAccessToken, refreshToken: webRefreshToken)
            return .adopted
        } catch let error as AuthError {
            return isRejected(error) ? .signedOut : .later
        } catch {
            return .later
        }
    }

    /// A page of the site needs a fresh access token: the app renews the
    /// session (it alone does) and gives it out. Nil: nobody is signed in.
    /// Throws when there is no network to renew it.
    func sessionForWeb() async throws -> Session? {
        guard client.auth.currentSession != nil else { return nil }
        do {
            return try await client.auth.session
        } catch let error as AuthError {
            if case .sessionMissing = error { return nil }
            if isRejected(error) { return nil }
            throw error
        }
    }

    /// The site's own «Выйти» was pressed on a page inside the app. The page
    /// has told the server already.
    func webSignedOut(sessionID: String?) async {
        // Only the session the page had: a late message about an old one must
        // not end a sign-in made since.
        guard let own = client.auth.currentSession, let sessionID,
              AccessToken.sessionID(own.accessToken) == sessionID else { return }
        await signOut()
    }

    /// The server said no (as opposed to not answering at all).
    private func isRejected(_ error: AuthError) -> Bool {
        if case .api = error { return true }
        return false
    }
}

/// The few claims the app reads from an access token. Nothing is trusted on
/// their word: they only tell two sessions apart.
enum AccessToken {
    static func claims(_ token: String) -> [String: Any]? {
        let parts = token.split(separator: ".")
        guard parts.count == 3 else { return nil }
        var payload = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while payload.count % 4 != 0 { payload += "=" }
        guard let data = Data(base64Encoded: payload) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    static func sessionID(_ token: String) -> String? {
        claims(token)?["session_id"] as? String
    }
}

/// A short list of ids kept between launches (UserDefaults): no tokens, only
/// the ids of sessions that are over.
struct RecentIDs {
    let key: String
    var limit = 20
    var defaults = UserDefaults.standard

    func contains(_ id: String) -> Bool {
        (defaults.stringArray(forKey: key) ?? []).contains(id)
    }

    mutating func insert(_ id: String) {
        var ids = (defaults.stringArray(forKey: key) ?? []).filter { $0 != id }
        ids.append(id)
        defaults.set(Array(ids.suffix(limit)), forKey: key)
    }
}
