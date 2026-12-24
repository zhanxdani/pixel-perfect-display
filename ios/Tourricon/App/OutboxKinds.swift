import Foundation

/// Every kind of work the app puts in its queue (Core/Offline/Outbox.swift).
/// The queue sends only what it knows how to send, so all of them are told to
/// it when the app starts: work kept before a relaunch does not wait for its
/// section to be opened. A new kind is added here — scripts/ios-app.test.mjs
/// checks that none is left out.
@MainActor
enum OutboxKinds {
    static func register() {
        ChatOutbox.register(in: .shared)
        ClaimQueue.register(in: .shared)
        TourPhotoShelf.shared.register()
    }

    /// Somebody signed in: what waited for this very person goes now.
    static func signedIn(as userID: String) {
        ClaimQueue.signedIn(as: userID, in: .shared)
        TourPhotoShelf.shared.signedIn(as: userID)
    }
}
