import Foundation
import SwiftData
import Testing
@testable import Tourricon

/// The queue of work to send later (Core/Offline/Outbox.swift). Nothing is
/// sent by itself here: every test calls `flush()` and moves the clock.
@MainActor
@Suite struct OutboxTests {
    struct Note: Codable, Equatable { let text: String }
    struct Boom: Error {}

    /// A queue on its own files in a temporary folder, with a clock and a
    /// network the test controls.
    final class Bench {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("outbox-tests-\(UUID().uuidString)", isDirectory: true)
        var clock = Date(timeIntervalSince1970: 1_800_000_000)
        var online = true

        init() {
            try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        }

        deinit { try? FileManager.default.removeItem(at: directory) }

        var files: URL { directory.appendingPathComponent("files", isDirectory: true) }

        /// A new queue on the same files: what the app has after a relaunch.
        @MainActor func outbox() -> Outbox {
            let container = OfflineStore.container("Outbox", for: [OutboxItem.self], in: directory, dropIfUnreadable: false)
            return Outbox(
                container: container,
                filesDirectory: files,
                now: { [unowned self] in self.clock },
                isOnline: { [unowned self] in self.online },
                sendsByItself: false
            )
        }
    }

    @Test func workIsSentInOrderAndLeavesTheQueue() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        var sent: [String] = []
        outbox.register("note") { sent.append(try $0.decode(Note.self).text) }

        try outbox.enqueue("note", payload: Note(text: "one"))
        bench.clock += 1
        try outbox.enqueue("note", payload: Note(text: "two"))
        #expect(outbox.pendingCount("note") == 2)
        #expect(outbox.pendingCount("photo") == 0)

        await outbox.flush()
        #expect(sent == ["one", "two"])
        #expect(outbox.pendingCount("note") == 0)
        #expect(outbox.operations("note").isEmpty)
    }

    @Test func countsAreKeptPerKind() throws {
        let bench = Bench()
        let outbox = bench.outbox()
        try outbox.enqueue("note", payload: Note(text: "a"))
        try outbox.enqueue("photo", payload: Note(text: "b"))
        try outbox.enqueue("photo", payload: Note(text: "c"))
        #expect(outbox.pending == ["note": 1, "photo": 2])
    }

    @Test func aFailureIsRetriedWithAGrowingPause() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        var tries = 0
        outbox.register("note") { operation in
            tries += 1
            #expect(operation.attempt == tries)
            if tries < 3 { throw Boom() }
        }
        try outbox.enqueue("note", payload: Note(text: "x"))

        await outbox.flush()
        #expect(tries == 1)
        #expect(outbox.pendingCount("note") == 1)
        #expect(outbox.operations("note").first?.lastError != nil)

        // Not before the pause is over: 5 seconds after the first failure.
        bench.clock += 4
        await outbox.flush()
        #expect(tries == 1)
        bench.clock += 1
        await outbox.flush()
        #expect(tries == 2)

        // 10 seconds after the second.
        bench.clock += 9
        await outbox.flush()
        #expect(tries == 2)
        bench.clock += 1
        await outbox.flush()
        #expect(tries == 3)
        #expect(outbox.pendingCount("note") == 0)
    }

    @Test func thePauseGrowsUpToFifteenMinutes() {
        #expect(Outbox.backoff(afterAttempts: 1) == 5)
        #expect(Outbox.backoff(afterAttempts: 2) == 10)
        #expect(Outbox.backoff(afterAttempts: 3) == 20)
        #expect(Outbox.backoff(afterAttempts: 8) == 640)
        #expect(Outbox.backoff(afterAttempts: 9) == 900)
        #expect(Outbox.backoff(afterAttempts: 40) == 900)
    }

    @Test func nothingIsSentWithoutANetworkAndAllOfItWhenItIsBack() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        var sent = 0
        outbox.register("note") { _ in sent += 1 }
        bench.online = false
        try outbox.enqueue("note", payload: Note(text: "x"))

        await outbox.flush()
        #expect(sent == 0)
        #expect(outbox.pendingCount("note") == 1)

        bench.online = true
        await outbox.flush()
        #expect(sent == 1)
        #expect(outbox.pendingCount("note") == 0)
    }

    @Test func retryNowDoesNotWaitForThePause() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        var tries = 0
        outbox.register("note") { _ in
            tries += 1
            if tries == 1 { throw Boom() }
        }
        try outbox.enqueue("note", payload: Note(text: "x"))
        await outbox.flush()
        #expect(tries == 1)

        outbox.retryNow()
        await outbox.flush()
        #expect(tries == 2)
    }

    @Test func aWaitingOperationHoldsBackItsKindOnly() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        var notes: [String] = []
        var photos = 0
        outbox.register("note") { operation in
            let text = try operation.decode(Note.self).text
            if text == "first", operation.attempt == 1 { throw Boom() }
            notes.append(text)
        }
        outbox.register("photo") { _ in photos += 1 }

        try outbox.enqueue("note", payload: Note(text: "first"))
        bench.clock += 1
        try outbox.enqueue("note", payload: Note(text: "second"))
        bench.clock += 1
        try outbox.enqueue("photo", payload: Note(text: "p"))

        await outbox.flush()
        // «second» waits behind «first»; the photo does not.
        #expect(notes.isEmpty)
        #expect(photos == 1)
        #expect(outbox.pendingCount("note") == 2)

        bench.clock += 5
        await outbox.flush()
        #expect(notes == ["first", "second"])
    }

    @Test func theQueueSurvivesARelaunchWithItsFiles() async throws {
        let bench = Bench()
        let photo = Data([1, 2, 3, 4])
        let id: UUID
        do {
            let before = bench.outbox()
            id = try before.enqueue("photo", payload: Note(text: "summit"), files: [OutboxFile(name: "photo.jpg", data: photo)])
            #expect(before.pendingCount("photo") == 1)
        }

        let after = bench.outbox()
        #expect(after.pendingCount("photo") == 1)
        var seen: OutboxOperation?
        var read: Data?
        after.register("photo") { operation in
            seen = operation
            read = try Data(contentsOf: operation.files[0])
        }
        await after.flush()

        #expect(seen?.id == id)
        #expect(try seen?.decode(Note.self) == Note(text: "summit"))
        #expect(read == photo)
        // Sent: the operation and its files are gone.
        #expect(after.pendingCount("photo") == 0)
        #expect(!FileManager.default.fileExists(atPath: bench.files.appendingPathComponent(id.uuidString).path))
        #expect(bench.outbox().pendingCount("photo") == 0)
    }

    @Test func aRefusedOperationIsKeptButNotSentAgain() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        var tries = 0
        outbox.register("note") { _ in
            tries += 1
            throw OutboxError.rejected("tour is closed")
        }
        let id = try outbox.enqueue("note", payload: Note(text: "x"))

        await outbox.flush()
        bench.clock += 3600
        await outbox.flush()
        #expect(tries == 1)
        #expect(outbox.pendingCount("note") == 0)
        #expect(outbox.rejected == ["note": 1])
        #expect(outbox.operations("note").first?.lastError == "tour is closed")

        outbox.remove(id)
        #expect(outbox.rejected.isEmpty)
        #expect(outbox.operations("note").isEmpty)
    }

    /// Refused for now (a limit): the person asks again later, and the files are still there.
    @Test func aRefusedOperationIsSentAgainWhenAsked() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        var tries = 0
        outbox.register("note") { operation in
            tries += 1
            #expect(operation.attempt == 1)
            #expect(try Data(contentsOf: #require(operation.files.first)) == Data([1, 2, 3]))
            if tries == 1 { throw OutboxError.rejected("limit") }
        }
        let id = try outbox.enqueue("note", payload: Note(text: "x"), files: [OutboxFile(name: "a.bin", data: Data([1, 2, 3]))])
        await outbox.flush()
        #expect(outbox.rejected["note"] == 1)

        outbox.tryAgain(id)
        #expect(outbox.rejected["note"] == nil)
        #expect(outbox.pendingCount("note") == 1)
        #expect(outbox.operations("note").first?.lastError == nil)
        await outbox.flush()
        #expect(tries == 2)
        #expect(outbox.operations("note").isEmpty)
        // Nothing to try: no harm.
        outbox.tryAgain(id)
    }

    @Test func workWithoutAHandlerWaits() async throws {
        let bench = Bench()
        let outbox = bench.outbox()
        try outbox.enqueue("later", payload: Note(text: "x"))
        await outbox.flush()
        #expect(outbox.pendingCount("later") == 1)

        var sent = 0
        outbox.register("later") { _ in sent += 1 }
        await outbox.flush()
        #expect(sent == 1)
    }
}
