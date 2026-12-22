import CryptoKit
import Foundation

/// A random string made for one sign-in. The provider (Google, Apple) puts its
/// SHA-256 into the token it signs, and Supabase Auth is told the string
/// itself: a token stolen from another sign-in does not fit.
enum SignInNonce {
    static func random() -> String {
        var bytes = [UInt8](repeating: 0, count: 24)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return hex(bytes)
    }

    static func hash(_ nonce: String) -> String { hex(SHA256.hash(data: Data(nonce.utf8))) }

    private static func hex(_ bytes: some Sequence<UInt8>) -> String {
        bytes.map { String(format: "%02x", $0) }.joined()
    }
}
