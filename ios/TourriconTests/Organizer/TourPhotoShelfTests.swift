import Foundation
import Supabase
import Testing
@testable import Tourricon

/// Photos of tours on their way (Features/Organizer/TourPhotoShelf.swift). The
/// queue sends them from the start of the app on, whoever is signed in.
@MainActor
@Suite struct TourPhotoShelfTests {
    /// The phone: who is signed in and what the site's bucket has.
    final class Phone {
        var user: String? = "guide"
        var uploaded: [String] = []
        /// How many times it was asked, and what it answers to everybody.
        var asked = 0
        var refusal: Error?
    }

    private func shelf(_ bench: OutboxTests.Bench, _ outbox: Outbox, _ phone: Phone) -> TourPhotoShelf {
        TourPhotoShelf(
            directory: bench.directory.appendingPathComponent("shelf", isDirectory: true),
            outbox: outbox,
            currentUser: { phone.user },
            upload: { _, path in
                phone.asked += 1
                if let refusal = phone.refusal { throw refusal }
                phone.uploaded.append(path)
                return "https://site/\(path)"
            }
        )
    }

    @Test func aPhotoKeptBeforeARelaunchGoesWithoutTheCabinet() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        bench.online = false
        try shelf(bench, bench.outbox(), phone).add(jpeg: Data([1]), owner: "guide", tour: "t1")

        // The app was closed; the next one only registers its queues.
        bench.online = true
        let outbox = bench.outbox()
        let shelf = shelf(bench, outbox, phone)
        shelf.register()
        #expect(outbox.handles(TourPhotoShelf.outboxKind))
        await outbox.flush()
        #expect(phone.uploaded.count == 1)
        #expect(shelf.takeArrived(owner: "guide", tour: "t1").count == 1)
    }

    /// Every launch is a sign-in for the shelf: what the site refused for good is not sent each time.
    @Test func aRefusedPhotoIsNotSentAtEveryLaunch() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        phone.refusal = StorageError(statusCode: "413", message: "too large", error: "Payload too large")
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        await outbox.flush()
        #expect(phone.asked == 1)
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == true)

        shelf.signedIn(as: "guide")
        await outbox.flush()
        #expect(phone.asked == 1)
    }

    /// The site refuses a file in another person's folder, and a refusal would end the photo.
    @Test func aPhotoWaitsForItsOwner() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")

        phone.user = nil
        await outbox.flush()
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == false)

        // Another organizer on this phone: their own photo is not held up.
        phone.user = "other"
        try shelf.add(jpeg: Data([2]), owner: "other", tour: "t2")
        bench.clock += 5
        await outbox.flush()
        #expect(phone.uploaded.allSatisfy { $0.hasPrefix("other/") })
        #expect(phone.uploaded.count == 1)
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == false)

        phone.user = "guide"
        shelf.signedIn(as: "guide")
        await outbox.flush()
        #expect(phone.uploaded.count == 2)
        #expect(shelf.takeArrived(owner: "guide", tour: "t1").count == 1)
        #expect(outbox.operations(TourPhotoShelf.outboxKind).isEmpty)
    }
}
