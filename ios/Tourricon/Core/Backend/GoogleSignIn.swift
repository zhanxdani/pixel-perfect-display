import AuthenticationServices
import CryptoKit
import UIKit

/// Sign-in with Google from the app. Google refuses to sign people in inside
/// an app's web view, so its page opens in the system sign-in window
/// (ASWebAuthenticationSession), which is Safari's, not the app's.
///
/// Google answers to the site's own address, https://tourricon.com/auth/google
/// (the one registered in Google Cloud, src/lib/oauth.ts). The window closes on
/// that address and hands it to the app. It is an https address of the app's
/// own domain (Associated Domains, Config/Tourricon.entitlements), not a custom
/// scheme: another app cannot claim it and take the answer.
@MainActor
final class GoogleSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    enum Outcome {
        case returned(URL)
        case cancelled
        case failed
    }

    private var session: ASWebAuthenticationSession?
    private weak var window: UIWindow?

    /// Only Google's sign-in address that answers to the site's return page.
    static func accepts(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", url.host?.lowercased() == AppConfig.googleHost,
              let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else { return false }
        return query.first { $0.name == "redirect_uri" }?.value == AppConfig.googleReturnAddress
    }

    func start(_ url: URL, in window: UIWindow?, completion: @escaping (Outcome) -> Void) {
        session?.cancel()
        self.window = window
        let session = ASWebAuthenticationSession(
            url: url,
            callback: .https(host: AppConfig.siteHost, path: AppConfig.googleReturnPath)
        ) { [weak self] address, error in
            Task { @MainActor in
                self?.session = nil
                if let address {
                    completion(.returned(address))
                } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                    completion(.cancelled)
                } else {
                    completion(.failed)
                }
            }
        }
        session.presentationContextProvider = self
        // Safari's cookies: a person already signed in to Google there only picks the account.
        session.prefersEphemeralWebBrowserSession = false
        self.session = session
        if !session.start() {
            self.session = nil
            completion(.failed)
        }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window ?? GoogleSignIn.keyWindow ?? ASPresentationAnchor()
    }

    /// The app's window, for a sign-in a native screen started.
    static var keyWindow: UIWindow? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first { $0.isKeyWindow }
    }
}

// MARK: - Sign-in started by the app itself


extension GoogleSignIn {
    enum Failure: Error {
        /// The build has no Google client id (Config/Base.xcconfig).
        case notConfigured
        /// The window could not open, or closed without Google's answer.
        case noAnswer
        /// The answer is not for this request.
        case wrongAnswer
    }

    /// One request to Google, as the site builds it (signInWithGoogle in
    /// src/lib/oauth.ts): the ID token comes back in the fragment of the
    /// site's /auth/google. Google is given the SHA-256 of the nonce, Supabase
    /// Auth the nonce itself.
    struct Request {
        let url: URL
        let nonce: String
        let state: String

        init() throws {
            guard !AppConfig.googleClientID.isEmpty,
                  var address = URLComponents(string: AppConfig.googleAuthAddress) else { throw Failure.notConfigured }
            nonce = Request.randomToken()
            state = Request.randomToken()
            let hashed = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            address.queryItems = [
                URLQueryItem(name: "client_id", value: AppConfig.googleClientID),
                URLQueryItem(name: "redirect_uri", value: AppConfig.googleReturnAddress),
                URLQueryItem(name: "response_type", value: "id_token"),
                URLQueryItem(name: "scope", value: "openid email profile"),
                URLQueryItem(name: "nonce", value: hashed),
                URLQueryItem(name: "state", value: state),
            ]
            guard let url = address.url else { throw Failure.notConfigured }
            self.url = url
        }

        /// Google's ID token from the address the window closed on, when the
        /// answer is for this request.
        func idToken(from address: URL) throws -> String {
            var answer = URLComponents()
            answer.percentEncodedQuery = URLComponents(url: address, resolvingAgainstBaseURL: false)?.percentEncodedFragment
            let items = answer.queryItems ?? []
            func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
            guard value("state") == state, let token = value("id_token"), !token.isEmpty else {
                throw Failure.wrongAnswer
            }
            return token
        }

        private static func randomToken() -> String {
            var bytes = [UInt8](repeating: 0, count: 24)
            _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
            return bytes.map { String(format: "%02x", $0) }.joined()
        }
    }
}
