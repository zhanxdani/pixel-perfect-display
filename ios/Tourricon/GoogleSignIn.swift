import AuthenticationServices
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
        window ?? ASPresentationAnchor()
    }
}
