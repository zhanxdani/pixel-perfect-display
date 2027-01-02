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
        /// Why the sign-in could not be renewed.
        var signInFailure: Error?
    }

    private struct Gateway: Error {}

    private func shelf(_ bench: OutboxTests.Bench, _ outbox: Outbox, _ phone: Phone) -> TourPhotoShelf {
        TourPhotoShelf(
            directory: bench.directory.appendingPathComponent("shelf", isDirectory: true),
            outbox: outbox,
            currentUser: { phone.user },
            renewSignIn: { if let failure = phone.signInFailure { throw failure } },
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

    /// The storage answered, but not about the photo: it goes by itself at the next try.
    @Test(arguments: [
        StorageError(statusCode: "500", message: "Internal Server Error", error: "Internal"),
        StorageError(statusCode: "503", message: "The database is busy", error: "SlowDown"),
        StorageError(statusCode: "429", message: "Too many requests", error: "Too many requests"),
        StorageError(statusCode: "403", message: "\"exp\" claim timestamp check failed", error: "Unauthorized"),
        StorageError(statusCode: nil, message: "Bad gateway", error: nil),
    ])
    func aPhotoRefusedForAMomentGoesByItself(_ refusal: StorageError) async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        phone.refusal = refusal
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        await outbox.flush()
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == false)

        phone.refusal = nil
        bench.clock += 5
        await outbox.flush()
        #expect(phone.uploaded.count == 1)
        #expect(shelf.takeArrived(owner: "guide", tour: "t1").count == 1)
    }

    @Test(arguments: [
        StorageError(statusCode: "413", message: "The object exceeded the maximum allowed size", error: "Payload too large"),
        StorageError(statusCode: "415", message: "mime type text/plain is not supported", error: "invalid_mime_type"),
        StorageError(statusCode: "403", message: "new row violates row-level security policy", error: "Unauthorized"),
    ])
    func sizeKindAndRightsAreRefusalsForGood(_ refusal: StorageError) async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        phone.refusal = refusal
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        await outbox.flush()
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == true)
        bench.clock += 3600
        await outbox.flush()
        #expect(phone.asked == 1)
    }

    /// A storage that is broken for long does not hold the next photos for ever:
    /// the photo says «Не загрузилось», and goes when asked or at the next launch.
    @Test func aPhotoThatGaveUpGoesAgainWhenAskedAndAtTheNextLaunch() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        phone.refusal = StorageError(statusCode: "500", message: "Internal Server Error", error: "Internal")
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        func giveUp() async {
            for _ in 0..<TourPhotoShelf.maxAttempts {
                bench.clock += 900
                await outbox.flush()
            }
        }
        await giveUp()
        #expect(phone.asked == TourPhotoShelf.maxAttempts)
        let refused = try #require(shelf.waiting(owner: "guide", tour: "t1").first)
        #expect(refused.failed)

        // «Отправить ещё раз»: not «Не загрузилось» while it is tried.
        shelf.sendAgain(refused.id)
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == false)
        await giveUp()
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == true)

        phone.refusal = nil
        shelf.signedIn(as: "guide")
        await outbox.flush()
        #expect(phone.uploaded.count == 1)
        #expect(shelf.takeArrived(owner: "guide", tour: "t1").count == 1)
    }

    /// Hours in the mountains are not answers of the storage: its first «no»
    /// after them is the first of eight.
    @Test func hoursWithoutANetworkDoNotUseUpTheTries() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        phone.refusal = URLError(.notConnectedToInternet)
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        for _ in 0..<(TourPhotoShelf.maxAttempts * 2) {
            bench.clock += 900
            await outbox.flush()
        }
        #expect(phone.asked == TourPhotoShelf.maxAttempts * 2)
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == false)

        phone.refusal = StorageError(statusCode: "500", message: "Internal Server Error", error: "Internal")
        bench.clock += 900
        await outbox.flush()
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == false)

        phone.refusal = nil
        bench.clock += 900
        await outbox.flush()
        #expect(phone.uploaded.count == 1)
    }

    /// A gateway answers for the storage with a page, which is no `StorageError`:
    /// such a photo gives up too, and does not hold the next ones.
    @Test func aGatewaysPageIsAnAnswerToo() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        phone.refusal = Gateway()
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        for _ in 0..<(TourPhotoShelf.maxAttempts + 2) {
            bench.clock += 900
            await outbox.flush()
        }
        #expect(phone.asked == TourPhotoShelf.maxAttempts)
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == true)
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.forGood == false)
    }

    /// With a sign-in that could not be renewed the site would see a stranger and
    /// refuse for good: the photo is not sent, and waits for the sign-in.
    @Test func aPhotoIsNotSentWithASignInThatRanOut() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        let outbox = bench.outbox()
        phone.signInFailure = Gateway()
        let shelf = shelf(bench, outbox, phone)
        try shelf.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        for _ in 0..<(TourPhotoShelf.maxAttempts * 2) {
            bench.clock += 900
            await outbox.flush()
        }
        #expect(phone.asked == 0)
        #expect(shelf.waiting(owner: "guide", tour: "t1").first?.failed == false)

        phone.signInFailure = nil
        bench.clock += 900
        await outbox.flush()
        #expect(phone.uploaded.count == 1)
    }

    /// The list of an earlier version does not say why a photo failed: it is tried once more.
    @Test func aPhotoThatFailedInAnEarlierVersionIsTriedOnceMore() async throws {
        let bench = OutboxTests.Bench(), phone = Phone()
        phone.refusal = StorageError(statusCode: "413", message: "too large", error: "Payload too large")
        let before = bench.outbox()
        let earlier = shelf(bench, before, phone)
        try earlier.add(jpeg: Data([1]), owner: "guide", tour: "t1")
        await before.flush()
        #expect(earlier.waiting(owner: "guide", tour: "t1").first?.failed == true)
        let list = bench.directory.appendingPathComponent("shelf/shelf.json")
        var saved = try #require(JSONSerialization.jsonObject(with: Data(contentsOf: list)) as? [[String: Any]])
        try #require(saved.first?["failed"] as? Bool == true)
        for index in saved.indices { saved[index]["forGood"] = nil }
        try JSONSerialization.data(withJSONObject: saved).write(to: list)

        phone.refusal = nil
        let outbox = bench.outbox()
        let shelf = shelf(bench, outbox, phone)
        shelf.register()
        shelf.signedIn(as: "guide")
        await outbox.flush()
        #expect(phone.uploaded.count == 1)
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
