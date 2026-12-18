import Foundation

/// The ticket of a confirmed booking: the pass in Apple Wallet and the Live
/// Activity on the day of the tour (docs/ios-wallet.md; step 6 of
/// docs/ios-native-plan.md).
///
/// What other sections use, and nothing else of this folder:
///
///     WalletBookingCard(bookingID: booking.id, status: booking.status)   // on a booking's screen or card
///     navigator.open(.ticket(bookingID: id))                             // the ticket's own screen
///
/// The card hides itself when there is nothing to offer (the booking is not
/// confirmed, the server has no pass certificate, the device has no Wallet).
enum Wallet {
    /// Started once by the app: keeps the tickets on the phone fresh and the
    /// tour-day Live Activity in step with them, also when no screen of this
    /// section is ever opened.
    @MainActor
    static func start() { WalletLaunch.start() }
}

/// The section's words (Wallet.strings).
enum WalletText {
    static let table = "Wallet"

    static func string(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    /// «Сбор в {time}» with its values put in.
    static func string(_ key: String, _ values: [String: String]) -> String {
        values.reduce(string(key)) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }
}
