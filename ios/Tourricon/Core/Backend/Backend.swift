import Foundation
import Supabase

/// The app's one connection to the site's backend: the same Supabase project
/// and publishable key as the site (AppConfig, Config/Base.xcconfig). The
/// session is kept in the Keychain, so it survives a relaunch and is not in a
/// backup that leaves the phone.
enum Backend {
    static let client = SupabaseClient(
        supabaseURL: AppConfig.supabaseURL,
        supabaseKey: AppConfig.supabaseKey,
        options: SupabaseClientOptions(
            auth: .init(
                storage: KeychainLocalStorage(service: "com.tourricon.app.session"),
                // The session read from the Keychain is given out at once; an
                // expired one is refreshed on the first request.
                emitLocalSessionAsInitialSession: true
            )
        )
    )
}

// MARK: - Calling a function of the database

/// A function of the database, written once by the section that calls it: its
/// name, its arguments as the database declares them (the stored properties,
/// `p_…`) and the shape of its answer. The app's twin of the generated types
/// the site's `rpc` is checked against (src/lib/rpc.ts).
///
///     struct MyFriends: RpcFunction {
///         static let name = "my_friends"
///         typealias Answer = [Friend]
///         var p_q: String?
///     }
///     let friends = try await rpc(MyFriends(p_q: nil))
///
/// An argument that is nil is left out, and the database takes its default.
protocol RpcFunction: Encodable, Sendable {
    associatedtype Answer: Decodable & Sendable
    static var name: String { get }
}

/// For a function that answers nothing the app reads.
struct NoAnswer: Decodable, Sendable {
    init() {}
    init(from decoder: Decoder) throws {}
}

/// Calls a function of the database and returns its answer, or throws its
/// error as it came: `PostgrestError` with code, message, details and hint,
/// like the site's `rpc`. The one way sections talk to the database: a rule
/// lives in the database's function, not in the app.
func rpc<F: RpcFunction>(_ function: F) async throws -> F.Answer {
    let call = try Backend.client.rpc(F.name, params: function)
    if F.Answer.self == NoAnswer.self {
        try await call.execute()
        return NoAnswer() as! F.Answer
    }
    return try await call.execute().value
}

enum RpcFailure {
    /// The function is missing: its migration is not applied yet (PostgREST
    /// PGRST202, Postgres 42883). A screen that needs a new function says
    /// «not available yet» instead of failing (isMissingFunction in src/lib/rpc.ts).
    static func isMissingFunction(_ error: Error) -> Bool {
        guard let code = (error as? PostgrestError)?.code else { return false }
        return code == "PGRST202" || code == "42883"
    }

    /// No answer from the network, as opposed to an answer that says no: the
    /// outbox retries the first and gives up on the second.
    static func isOffline(_ error: Error) -> Bool {
        let failure = error as NSError
        return failure.domain == NSURLErrorDomain
    }
}
