import Foundation
import Supabase

/// An error of a database function in the person's language. The functions
/// write «code: Russian text» (src/lib/errors.ts); the app shows its own text
/// for the code when Battle.strings has one («error.<code>»), and the server's
/// words otherwise — a rule the app does not know still reaches the person.
enum BattleError {
    /// «xp_claims_week_limit: Не больше 5 заявок за 7 дней» → (code, text).
    static func parse(_ message: String) -> (code: String?, text: String) {
        guard let colon = message.range(of: ": "),
              let first = message.first, first.isLetter, first.isLowercase else { return (nil, message) }
        let code = String(message[..<colon.lowerBound])
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789_")
        guard code.unicodeScalars.allSatisfy(allowed.contains) else { return (nil, message) }
        return (code, String(message[colon.upperBound...]))
    }

    static func code(_ error: Error) -> String? {
        guard let message = (error as? PostgrestError)?.message else { return nil }
        return parse(message).code
    }

    /// The text for a server message kept as a string (the outbox keeps the
    /// message of a refused claim).
    static func text(forMessage message: String) -> String {
        let parsed = parse(message)
        if let code = parsed.code, BT.has("error.\(code)") { return BT.s("error.\(code)") }
        return parsed.text.isEmpty ? BT.s("error.generic") : parsed.text
    }

    static func text(_ error: Error) -> String {
        if RpcFailure.isOffline(error) { return BT.s("error.offline") }
        if let failure = error as? LocalizedBattleError { return failure.text }
        if let message = (error as? PostgrestError)?.message { return text(forMessage: message) }
        return BT.s("error.generic")
    }
}

/// A failure the app names itself (a photo that cannot be read, a file too small).
struct LocalizedBattleError: Error, Equatable {
    let text: String
    init(key: String) { text = BT.s(key) }
    init(text: String) { self.text = text }
}
