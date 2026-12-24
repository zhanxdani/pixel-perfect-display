import Foundation
import Observation
import SwiftData

/// One thing that waits to be sent: an XP claim, a message, a photo.
@Model
final class OutboxItem {
    @Attribute(.unique) var id: UUID
    /// Which section's handler sends it: "xp.claim", "chat.message", …
    var kind: String
    /// The section's own description of the work, as JSON.
    var payload: Data
    /// Names of the files that go with it, in Outbox/<id>/.
    var fileNames: [String]
    var createdAt: Date
    /// How many times sending was tried.
    var attempts: Int
    /// Not tried again before this moment.
    var nextAttemptAt: Date
    var lastError: String?
    /// Set when the server said no for good: kept for the section to show,
    /// not sent again and not counted as pending.
    var failedAt: Date?

    init(id: UUID, kind: String, payload: Data, fileNames: [String], createdAt: Date) {
        self.id = id
        self.kind = kind
        self.payload = payload
        self.fileNames = fileNames
        self.createdAt = createdAt
        attempts = 0
        nextAttemptAt = createdAt
    }
}

/// A file that goes with an operation.
struct OutboxFile {
    let name: String
    let data: Data

    init(name: String, data: Data) {
        self.name = name
        self.data = data
    }
}

/// What a handler gets: the payload it enqueued and where its files are.
struct OutboxOperation {
    let id: UUID
    let kind: String
    let payload: Data
    let files: [URL]
    let createdAt: Date
    /// 1 on the first try.
    let attempt: Int

    func decode<P: Decodable>(_ type: P.Type = P.self) throws -> P {
        try JSONDecoder().decode(type, from: payload)
    }
}

enum OutboxError: Error {
    /// The server refused the operation (a rule of the database, a deleted
    /// tour): it is not retried by itself. The text is kept for the section to
    /// show; a section that knows the refusal was for a time offers `tryAgain`.
    case rejected(String)
}

/// The app's one queue of work to send later (docs/ios-native-plan.md).
///
/// A section registers how its kind of work is sent, once, and enqueues work
/// whenever the person does something, with or without a network:
///
///     Outbox.shared.register("xp.claim") { operation in
///         let claim = try operation.decode(ClaimDraft.self)
///         try await rpc(SubmitClaim(…))                    // throws → retried later
///     }
///     try Outbox.shared.enqueue("xp.claim", payload: draft, files: [OutboxFile(name: "photo.jpg", data: jpeg)])
///     Outbox.shared.pendingCount("xp.claim")               // for a badge
///
/// The work is kept on the phone (SwiftData and files), so it survives a
/// relaunch. It is sent one operation at a time, oldest first, and work of one
/// kind keeps its order: while an operation waits for its next try, later ones
/// of the same kind wait behind it. A failure is retried with a growing pause
/// (5 s, 10 s, 20 s … up to 15 min) and at once when the network comes back;
/// a handler that throws `OutboxError.rejected` ends the operation instead.
///
/// A handler must be safe to run twice: the app can be closed after the server
/// took the work and before the queue heard of it. Send a client-made id (the
/// operation's `id`) for the database to tell a repeat.
@MainActor
@Observable
final class Outbox {
    typealias Handler = (OutboxOperation) async throws -> Void

    static let shared = Outbox(
        container: OfflineStore.container("Outbox", for: [OutboxItem.self], dropIfUnreadable: false),
        filesDirectory: OfflineStore.directory.appendingPathComponent("Outbox", isDirectory: true)
    )

    /// How many operations of each kind wait to be sent.
    private(set) var pending: [String: Int] = [:]
    /// How many of each kind the server refused for good.
    private(set) var rejected: [String: Int] = [:]

    @ObservationIgnored private let context: ModelContext
    @ObservationIgnored private let filesDirectory: URL
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private let isOnline: () -> Bool
    @ObservationIgnored private var handlers: [String: Handler] = [:]
    @ObservationIgnored private var flushing = false
    @ObservationIgnored private var flushAgain = false
    @ObservationIgnored private var timer: Task<Void, Never>?
    /// False in tests: nothing is sent until `flush()` is called.
    @ObservationIgnored private let sendsByItself: Bool

    init(
        container: ModelContainer,
        filesDirectory: URL,
        now: @escaping () -> Date = Date.init,
        isOnline: @escaping () -> Bool = { true },
        sendsByItself: Bool = true
    ) {
        context = ModelContext(container)
        self.filesDirectory = filesDirectory
        self.now = now
        self.isOnline = isOnline
        self.sendsByItself = sendsByItself
        recount()
    }

    /// The pause before try number `attempts + 1`: 5 s, 10 s, 20 s … 15 min.
    static func backoff(afterAttempts attempts: Int) -> TimeInterval {
        min(900, 5 * pow(2, Double(max(0, attempts - 1))))
    }

    // MARK: - For sections

    /// How work of this kind is sent. Registering starts sending what waits.
    func register(_ kind: String, handler: @escaping Handler) {
        handlers[kind] = handler
        schedule()
    }

    /// Puts work in the queue and tries to send it at once.
    @discardableResult
    func enqueue<P: Encodable>(_ kind: String, payload: P, files: [OutboxFile] = []) throws -> UUID {
        let id = UUID()
        let data = try JSONEncoder().encode(payload)
        if !files.isEmpty {
            let folder = folder(of: id)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            for file in files {
                try file.data.write(to: folder.appendingPathComponent(file.name), options: .atomic)
            }
        }
        context.insert(OutboxItem(id: id, kind: kind, payload: data, fileNames: files.map(\.name), createdAt: now()))
        do {
            try context.save()
        } catch {
            try? FileManager.default.removeItem(at: folder(of: id))
            throw error
        }
        recount()
        schedule()
        return id
    }

    func pendingCount(_ kind: String) -> Int { pending[kind] ?? 0 }

    /// The operations of a kind that wait or were refused, oldest first.
    func operations(_ kind: String) -> [OutboxItem] {
        let descriptor = FetchDescriptor<OutboxItem>(
            predicate: #Predicate { $0.kind == kind },
            sortBy: [SortDescriptor(\.createdAt)]
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    /// Takes an operation out of the queue: the person cancelled it, or has
    /// seen that it was refused.
    func remove(_ id: UUID) {
        let descriptor = FetchDescriptor<OutboxItem>(predicate: #Predicate { $0.id == id })
        guard let item = try? context.fetch(descriptor).first else { return }
        delete(item)
        recount()
    }

    /// Whether the app knows how to send work of this kind.
    func handles(_ kind: String) -> Bool { handlers[kind] != nil }

    /// Puts a refused operation back in the queue, as if it was made now: the
    /// refusal was for a time (a limit), and the person asks again. Its files
    /// are still on the phone.
    func tryAgain(_ id: UUID) {
        let descriptor = FetchDescriptor<OutboxItem>(predicate: #Predicate { $0.id == id })
        guard let item = try? context.fetch(descriptor).first, item.failedAt != nil else { return }
        item.failedAt = nil
        item.lastError = nil
        item.attempts = 0
        item.nextAttemptAt = now()
        try? context.save()
        recount()
        schedule()
    }

    // MARK: - Sending

    /// Starts sending and keeps the queue moving: when the network comes back
    /// and when a pause ends. Called once, when the app starts.
    func start(following reachability: Reachability) {
        reachability.onChange { [weak self] online in
            if online { self?.retryNow() }
        }
        schedule()
    }

    /// The network is back, or the person asked: what waits is tried now.
    func retryNow() {
        for item in waiting() where item.nextAttemptAt > now() { item.nextAttemptAt = now() }
        try? context.save()
        schedule()
    }

    /// Sends everything that is due, in order. Returns when nothing more can
    /// be sent now. Safe to call at any time: one run at a time.
    func flush() async {
        if flushing {
            flushAgain = true
            return
        }
        flushing = true
        defer { flushing = false }
        repeat {
            flushAgain = false
            while isOnline(), let item = nextDue() {
                await send(item)
            }
        } while flushAgain
        recount()
    }

    private func send(_ item: OutboxItem) async {
        guard let handler = handlers[item.kind] else { return }
        let folder = folder(of: item.id)
        let operation = OutboxOperation(
            id: item.id,
            kind: item.kind,
            payload: item.payload,
            files: item.fileNames.map { folder.appendingPathComponent($0) },
            createdAt: item.createdAt,
            attempt: item.attempts + 1
        )
        do {
            try await handler(operation)
            delete(item)
        } catch OutboxError.rejected(let reason) {
            item.attempts += 1
            item.lastError = reason
            item.failedAt = now()
            try? context.save()
        } catch {
            item.attempts += 1
            item.lastError = String(describing: error)
            item.nextAttemptAt = now().addingTimeInterval(Outbox.backoff(afterAttempts: item.attempts))
            try? context.save()
        }
        recount()
    }

    /// The oldest operation that may be tried now. An operation that waits
    /// for its next try holds back the later ones of its kind.
    private func nextDue() -> OutboxItem? {
        let moment = now()
        var held: Set<String> = []
        for item in waiting() where handlers[item.kind] != nil && !held.contains(item.kind) {
            if item.nextAttemptAt <= moment { return item }
            held.insert(item.kind)
        }
        return nil
    }

    private func waiting() -> [OutboxItem] {
        let descriptor = FetchDescriptor<OutboxItem>(
            predicate: #Predicate { $0.failedAt == nil },
            sortBy: [SortDescriptor(\.createdAt)]
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    private func delete(_ item: OutboxItem) {
        try? FileManager.default.removeItem(at: folder(of: item.id))
        context.delete(item)
        try? context.save()
    }

    private func folder(of id: UUID) -> URL {
        filesDirectory.appendingPathComponent(id.uuidString, isDirectory: true)
    }

    private func recount() {
        let all = (try? context.fetch(FetchDescriptor<OutboxItem>())) ?? []
        var waiting: [String: Int] = [:], refused: [String: Int] = [:]
        for item in all {
            if item.failedAt == nil { waiting[item.kind, default: 0] += 1 } else { refused[item.kind, default: 0] += 1 }
        }
        if waiting != pending { pending = waiting }
        if refused != rejected { rejected = refused }
    }

    /// Sends what is due now and wakes up again when the next pause ends.
    private func schedule() {
        guard sendsByItself else { return }
        Task { [weak self] in
            await self?.flush()
            self?.arm()
        }
    }

    /// The timer is apart from the sending: cancelling it never cancels a
    /// request that is on its way.
    private func arm() {
        timer?.cancel()
        timer = nil
        // A running flush arms the timer itself when it ends; without a
        // network the queue waits for Reachability.
        guard !flushing, isOnline() else { return }
        let next = waiting().filter { handlers[$0.kind] != nil }.map(\.nextAttemptAt).min()
        guard let next else { return }
        let pause = max(1, next.timeIntervalSince(now()))
        timer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(pause))
            guard !Task.isCancelled else { return }
            self?.schedule()
        }
    }
}
