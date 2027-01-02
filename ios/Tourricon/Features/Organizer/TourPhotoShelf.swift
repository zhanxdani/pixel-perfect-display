import Foundation
import Observation
import Supabase
import UIKit

/// The photos of tours that are on their way to the site.
///
/// A photo picked in the editor is made small, put here and handed to the
/// app's outbox (Core/Offline): with a network it is sent at once, without
/// one it waits on the phone and goes when the connection is back, also after
/// the app was closed. A photo that arrived stays here until the tour's
/// editor takes its address into the form.
@MainActor
@Observable
final class TourPhotoShelf {
    static let shared = TourPhotoShelf(
        directory: OfflineStore.directory.appendingPathComponent("OrganizerPhotos", isDirectory: true)
    )
    static let outboxKind = "organizer.tour.photo"
    /// The key of a tour that is not in the database yet.
    static let newTourKey = "new"
    /// Not a failure of the photo: it was made in another account and goes
    /// when that one is signed in (`signedIn`).
    private static let waitsForOwner = "app_other_account: "
    /// A storage that answers with a failure of its own (it is down, it is
    /// busy) is asked this many times: longer, the photo would hold back the
    /// ones after it. Tries without a network are not counted.
    static let maxAttempts = 8

    struct Item: Codable, Equatable, Identifiable, Sendable {
        let id: UUID
        /// Whose photo it is: another person on the same phone does not see it.
        let owner: String
        /// The tour's id, or `newTourKey`.
        var tour: String
        /// Where it goes in the bucket.
        let path: String
        /// The outbox's operation, to take it back.
        var operation: UUID?
        /// Set when it arrived.
        var url: String?
        /// It is not being sent: refused, or the storage was down for too long.
        var failed = false
        /// Why it failed will not change: it is not sent by itself any more.
        /// Nothing here — a list of an earlier version, which did not ask why.
        var forGood: Bool?
        /// How many times the storage answered with a failure of its own.
        var answers: Int?

        /// It is sent again, as if it was added now.
        mutating func startOver() {
            failed = false
            forGood = nil
            answers = nil
        }
    }

    /// What the outbox keeps with the file.
    private struct Job: Codable {
        let item: UUID
        let path: String
    }

    private(set) var items: [Item] = []
    @ObservationIgnored private let directory: URL
    @ObservationIgnored private let outbox: Outbox?
    @ObservationIgnored private let currentUser: @MainActor () -> String?
    @ObservationIgnored private let renewSignIn: @MainActor () async throws -> Void
    @ObservationIgnored private let upload: @MainActor (Data, String) async throws -> String
    @ObservationIgnored private var registered = false

    /// `outbox: nil` — for previews: nothing is sent. Tests pass their own
    /// person and their own site.
    init(
        directory: URL,
        outbox: Outbox? = .shared,
        currentUser: @escaping @MainActor () -> String? = { SessionStore.shared.user?.id.uuidString.lowercased() },
        renewSignIn: @escaping @MainActor () async throws -> Void = { _ = try await Backend.client.auth.session },
        upload: @escaping @MainActor (Data, String) async throws -> String = { try await TourPhotoFile.upload($0, path: $1) }
    ) {
        self.directory = directory
        self.outbox = outbox
        self.currentUser = currentUser
        self.renewSignIn = renewSignIn
        self.upload = upload
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        if let data = try? Data(contentsOf: listURL), let saved = try? JSONDecoder().decode([Item].self, from: data) {
            items = saved
        }
    }

    private var listURL: URL { directory.appendingPathComponent("shelf.json") }
    private func fileURL(_ id: UUID) -> URL { directory.appendingPathComponent("\(id.uuidString).jpg") }

    private func save() {
        guard let data = try? JSONEncoder().encode(items) else { return }
        try? data.write(to: listURL, options: .atomic)
    }

    /// Tells the outbox how a photo is sent. Called when the app starts
    /// (OutboxKinds): a photo that waited through a restart waits for no screen.
    func register() {
        guard !registered, let outbox else { return }
        registered = true
        outbox.register(Self.outboxKind) { [weak self] operation in
            guard let self else { throw CancellationError() }
            try await self.send(operation)
        }
    }

    /// Somebody signed in, or the app started: the photos that waited for this
    /// person go now. What the site refused for good is not sent again.
    func signedIn(as user: String) {
        guard let outbox else { return }
        for item in items where item.owner == user && item.url == nil && item.forGood != true {
            guard let operation = item.operation else { continue }
            if item.failed { mark(item.id) { $0.startOver() } }
            outbox.tryAgain(operation)
        }
    }

    // MARK: - For the editor

    func waiting(owner: String, tour: String) -> [Item] {
        items.filter { $0.owner == owner && $0.tour == tour && $0.url == nil }
    }

    /// The picture of a photo that is not on the site yet.
    func picture(_ item: Item) -> UIImage? {
        UIImage(contentsOfFile: fileURL(item.id).path)
    }

    /// Takes a prepared photo: keeps it and queues the upload.
    func add(jpeg: Data, owner: String, tour: String) throws {
        register()
        let id = UUID()
        let path = TourPhotoRules.path(userID: owner)
        try jpeg.write(to: fileURL(id), options: .atomic)
        var item = Item(id: id, owner: owner, tour: tour, path: path)
        item.operation = try outbox?.enqueue(
            Self.outboxKind,
            payload: Job(item: id, path: path),
            files: [OutboxFile(name: "photo.jpg", data: jpeg)]
        )
        items.append(item)
        save()
    }

    /// The addresses of the photos that arrived for a tour, oldest first;
    /// they leave the shelf.
    func takeArrived(owner: String, tour: String) -> [String] {
        let arrived = items.filter { $0.owner == owner && $0.tour == tour && $0.url != nil }
        guard !arrived.isEmpty else { return [] }
        let ids = Set(arrived.map(\.id))
        items.removeAll { ids.contains($0.id) }
        for id in ids { try? FileManager.default.removeItem(at: fileURL(id)) }
        save()
        return arrived.compactMap(\.url)
    }

    /// A new tour got its id: its photos follow it.
    func rename(owner: String, from old: String, to new: String) {
        guard items.contains(where: { $0.owner == owner && $0.tour == old }) else { return }
        for index in items.indices where items[index].owner == owner && items[index].tour == old {
            items[index].tour = new
        }
        save()
    }

    /// «Отправить ещё раз» on a photo that failed: as if it was added now.
    func sendAgain(_ id: UUID) {
        guard let item = items.first(where: { $0.id == id && $0.failed }), let operation = item.operation else { return }
        mark(id) { $0.startOver() }
        outbox?.tryAgain(operation)
    }

    /// The person took a photo back, or has seen that it was refused.
    func remove(_ id: UUID) {
        guard let item = items.first(where: { $0.id == id }) else { return }
        if let operation = item.operation { outbox?.remove(operation) }
        items.removeAll { $0.id == id }
        try? FileManager.default.removeItem(at: fileURL(id))
        save()
    }

    func removeAll(owner: String, tour: String) {
        for item in items where item.owner == owner && item.tour == tour { remove(item.id) }
    }

    // MARK: - Sending

    /// The outbox's handler. Safe to run twice: the path is made once, and a
    /// file already there counts as sent.
    private func send(_ operation: OutboxOperation) async throws {
        let job = try operation.decode(Job.self)
        // Taken back while it waited.
        guard let item = items.first(where: { $0.id == job.item }) else { return }
        // The bucket takes a photo only into the folder of who is signed in:
        // for anybody else it would be a refusal for good.
        guard currentUser() == item.owner else { throw OutboxError.rejected(Self.waitsForOwner) }
        guard let file = operation.files.first, let jpeg = try? Data(contentsOf: file) else {
            fail(job.item, forGood: true)
            throw OutboxError.rejected("no file")
        }
        // A sign-in that ran out and could not be renewed (no network, a busy
        // server) is thrown on, and tried again. Sent with it, the photo would
        // be a stranger's for the site, and refused for good.
        try await renewSignIn()
        do {
            let url = try await upload(jpeg, job.path)
            mark(job.item) {
                $0.url = url
                $0.operation = nil
            }
        } catch {
            // No network, a timeout: the outbox tries again for as long as it takes.
            if error is URLError || error is CancellationError { throw error }
            let forGood = (error as? StorageError).map(Self.isForGood) ?? false
            let answers = (item.answers ?? 0) + 1
            guard forGood || answers >= Self.maxAttempts else {
                mark(job.item) { $0.answers = answers }
                throw error
            }
            fail(job.item, forGood: forGood)
            throw OutboxError.rejected((error as? StorageError)?.message ?? String(describing: error))
        }
    }

    /// The site's no to this photo: it is too large, of a kind the bucket does
    /// not take, or this person may not put it there. Any other answer of the
    /// storage — it is down, it is busy, the sign-in has just run out — is not
    /// about the photo, and passes.
    static func isForGood(_ error: StorageError) -> Bool {
        switch error.statusCode {
        case "413", "415": true
        case "403": error.message.localizedCaseInsensitiveContains("row-level security")
        default: false
        }
    }

    private func fail(_ id: UUID, forGood: Bool) {
        mark(id) {
            $0.failed = true
            $0.forGood = forGood
        }
    }

    private func mark(_ id: UUID, _ change: (inout Item) -> Void) {
        guard let index = items.firstIndex(where: { $0.id == id }) else { return }
        change(&items[index])
        save()
    }
}
