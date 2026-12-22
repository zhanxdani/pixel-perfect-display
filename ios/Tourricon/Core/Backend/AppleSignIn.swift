import AuthenticationServices
import Foundation
import Supabase

/// Sign in with Apple (docs/apple-sign-in.md). The App Store asks for it next
/// to Google's (App Review 4.8). Apple's own button and window give the app an
/// identity token; Supabase Auth turns it into a session, as with Google.
///
/// Apple gives the person's name once, at the very first sign-in, and never
/// again: it is kept on the phone until our server has it.
enum AppleSignIn {
    enum Failure: Error {
        /// Apple's window closed with an error, or without a token.
        case noAnswer
        /// Supabase Auth did not take Apple's token.
        case refused
    }

    /// One request to Apple: Apple is given the SHA-256 of the nonce, Supabase
    /// Auth the nonce itself.
    struct Request {
        let nonce = SignInNonce.random()

        func fill(_ request: ASAuthorizationAppleIDRequest) {
            request.requestedScopes = [.fullName, .email]
            request.nonce = SignInNonce.hash(nonce)
        }
    }

    struct Name: Codable, Equatable, Sendable {
        let first: String
        let last: String

        /// Nil when Apple gave no name (every sign-in but the first), or the
        /// person cleared it in Apple's window.
        init?(given: String?, family: String?) {
            let first = (given ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let last = (family ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !first.isEmpty || !last.isEmpty else { return nil }
            self.first = first
            self.last = last
        }
    }

    struct Answer: Equatable, Sendable {
        /// Apple's number of the person for this app.
        let person: String
        let idToken: String
        /// Works once, for five minutes: the server exchanges it for the token
        /// it revokes when the account is deleted (supabase/functions/apple-auth).
        let code: String?
        let name: Name?

        init(person: String, idToken: Data?, code: Data?, name: PersonNameComponents?) throws {
            guard let idToken = idToken.flatMap({ String(data: $0, encoding: .utf8) }), !idToken.isEmpty else {
                throw Failure.noAnswer
            }
            self.person = person
            self.idToken = idToken
            self.code = code.flatMap { String(data: $0, encoding: .utf8) }
            self.name = Name(given: name?.givenName, family: name?.familyName)
        }

        init(_ authorization: ASAuthorization) throws {
            guard let id = authorization.credential as? ASAuthorizationAppleIDCredential else { throw Failure.noAnswer }
            try self.init(person: id.user, idToken: id.identityToken, code: id.authorizationCode, name: id.fullName)
        }
    }

    /// The name Apple gave, until the server has it: a sign-in that failed on
    /// the way would otherwise lose it for good.
    struct NameShelf {
        private struct Kept: Codable {
            let person: String
            let name: Name
        }

        static let key = "tourricon.appleName"
        var defaults = UserDefaults.standard

        func keep(_ name: Name, of person: String) {
            defaults.set(try? JSONEncoder().encode(Kept(person: person, name: name)), forKey: Self.key)
        }

        func name(of person: String) -> Name? {
            guard let data = defaults.data(forKey: Self.key),
                  let kept = try? JSONDecoder().decode(Kept.self, from: data), kept.person == person else { return nil }
            return kept.name
        }

        func clear() { defaults.removeObject(forKey: Self.key) }
    }

    /// What is left once there is a session. The person does not wait for it
    /// and is not told when it fails: the next sign-in with Apple does it again.
    @MainActor
    static func finish(_ answer: Answer, userID: String, shelf: NameShelf = NameShelf()) async {
        if let name = shelf.name(of: answer.person),
           (try? await rpc(SetMyNameOnce(p_first_name: name.first, p_last_name: name.last))) != nil {
            shelf.clear()
            await ProfileModel.shared.load(userID: userID, force: true)
        }
        if let code = answer.code {
            try? await Backend.client.functions.invoke(
                "apple-auth/store", options: FunctionInvokeOptions(body: ["code": code])
            )
        }
    }
}

/// Writes the name only into a profile that has none.
struct SetMyNameOnce: RpcFunction {
    static let name = "set_my_name_once"
    typealias Answer = NoAnswer
    var p_first_name: String
    var p_last_name: String
}
