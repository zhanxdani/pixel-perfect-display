import Foundation
import Testing
@testable import Tourricon

/// Whose things the phone keeps (Core/Backend/PhoneOwner.swift).
@Suite struct PhoneOwnerTests {
    private func defaults() -> UserDefaults {
        let name = "phone-owner-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    @Test func thingsGoWithTheirPerson() {
        let owner = PhoneOwner(defaults: defaults())
        var cleaned = 0
        func now(_ user: String?) { owner.change(to: user) { cleaned += 1 } }

        now(nil)
        now("a")
        #expect(cleaned == 0)
        // The next launch, and a renewed session: the same person.
        now("a")
        #expect(cleaned == 0)
        // «Выйти», here or on the site; a session the server ended.
        now(nil)
        #expect(cleaned == 1)
        now(nil)
        #expect(cleaned == 1)
        now("a")
        now("b")
        #expect(cleaned == 2)
    }

    /// The app was closed in the middle of the cleaning: the next launch does it.
    @Test func aCleaningThatDidNotFinishIsDoneAgain() {
        let owner = PhoneOwner(defaults: defaults())
        owner.change(to: "a") {}
        var stillNamed = false
        owner.change(to: nil) { stillNamed = owner.person == "a" }
        #expect(stillNamed)
        #expect(owner.person == nil)
    }
}
