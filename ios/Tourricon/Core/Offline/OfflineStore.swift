import Foundation
import SwiftData

/// What the app keeps on the phone to work without a network (SwiftData).
///
/// Every section keeps its own models in its own store, so two sections never
/// meet in one schema:
///
///     // Features/Hike/HikeStore.swift
///     @Model final class SavedArticle { … }
///     enum HikeStore { static let container = OfflineStore.container("Hike", for: [SavedArticle.self]) }
///     // the section's root view:  .modelContainer(HikeStore.container)
///
/// Nothing of any section lives here: this file only makes the stores. The
/// outbox (Outbox.swift) has a store of its own.
enum OfflineStore {
    /// Application Support/Offline: not in the Files app, kept between launches.
    static let directory: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let url = base.appendingPathComponent("Offline", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    /// The store «name» with these models. When the file on the phone cannot
    /// be opened (a model changed without a migration plan) it is dropped and
    /// made again: what is kept here is a copy of the server's data or work
    /// that waits to be sent, and the caller decides which it can lose.
    static func container(
        _ name: String,
        for models: [any PersistentModel.Type],
        in directory: URL = OfflineStore.directory,
        dropIfUnreadable: Bool = true
    ) -> ModelContainer {
        let schema = Schema(models)
        let url = directory.appendingPathComponent("\(name).store")
        let onDisk = ModelConfiguration(name, schema: schema, url: url)
        if let container = try? ModelContainer(for: schema, configurations: [onDisk]) { return container }
        if dropIfUnreadable {
            for suffix in ["", "-shm", "-wal"] {
                try? FileManager.default.removeItem(at: URL(fileURLWithPath: url.path + suffix))
            }
            if let container = try? ModelContainer(for: schema, configurations: [onDisk]) { return container }
        }
        // The disk is unusable: the section still works, until the app closes.
        let inMemory = ModelConfiguration(name, schema: schema, isStoredInMemoryOnly: true)
        return try! ModelContainer(for: schema, configurations: [inMemory])
    }
}
