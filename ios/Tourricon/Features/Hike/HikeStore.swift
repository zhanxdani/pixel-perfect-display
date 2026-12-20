import Foundation
import ImageIO
import SwiftData
import UIKit

/// An article kept on the phone. The article itself is one encoded value
/// (HikeGuide as JSON): a new field of it needs no migration of the store.
@Model
final class HikeArticleRow {
    @Attribute(.unique) var id: String
    var payload: Data
    /// The file of the cover in HikeStore.coversDirectory, once it was downloaded.
    var coverFile: String?
    /// The address the kept cover came from: a new address means a new picture.
    var coverSource: String?

    init(id: String, payload: Data) {
        self.id = id
        self.payload = payload
    }
}

/// A trip of the signed-in person (HikeTrip as JSON). Personal: wiped on sign-out.
@Model
final class HikeTripRow {
    @Attribute(.unique) var bookingID: String
    var payload: Data

    init(bookingID: String, payload: Data) {
        self.bookingID = bookingID
        self.payload = payload
    }
}

/// The person's ticks and meeting time of a trip. Personal: wiped on sign-out.
@Model
final class HikeNoteRow {
    @Attribute(.unique) var bookingID: String
    var ticks: [String]
    /// Minutes from midnight in Bishkek; -1 — not set.
    var meetingMinutes: Int

    init(bookingID: String, ticks: [String] = [], meetingMinutes: Int = -1) {
        self.bookingID = bookingID
        self.ticks = ticks
        self.meetingMinutes = meetingMinutes
    }
}

/// What «В походе» keeps on the phone (the store «Hike», Core/Offline) and
/// the covers of the articles as files next to it.
@MainActor
enum HikeStore {
    static let container = OfflineStore.container(
        "Hike", for: [HikeArticleRow.self, HikeTripRow.self, HikeNoteRow.self]
    )

    private static var context: ModelContext { container.mainContext }

    // MARK: The state of the copy

    private static let stateKey = "tourricon.hike.guidesState"
    private static let ownerKey = "tourricon.hike.owner"

    static var guidesState: HikeGuidesState {
        get {
            UserDefaults.standard.data(forKey: stateKey)
                .flatMap { try? JSONDecoder().decode(HikeGuidesState.self, from: $0) } ?? HikeGuidesState()
        }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: stateKey) }
    }

    /// The account the kept trips belong to.
    static var owner: String? {
        get { UserDefaults.standard.string(forKey: ownerKey) }
        set { UserDefaults.standard.set(newValue, forKey: ownerKey) }
    }

    // MARK: Articles

    static func guides() -> [HikeGuide] {
        let rows = (try? context.fetch(FetchDescriptor<HikeArticleRow>())) ?? []
        return HikeGuidesRules.sorted(rows.compactMap { try? JSONDecoder().decode(HikeGuide.self, from: $0.payload) })
    }

    /// The files of the kept covers by the article's id.
    static func covers() -> [String: URL] {
        var covers: [String: URL] = [:]
        for row in (try? context.fetch(FetchDescriptor<HikeArticleRow>())) ?? [] {
            guard let file = row.coverFile else { continue }
            let url = coversDirectory.appendingPathComponent(file)
            if FileManager.default.fileExists(atPath: url.path) { covers[row.id] = url }
        }
        return covers
    }

    /// Writes an answer of the server into the copy (HikeGuidesRules.changes).
    static func apply(write: [HikeGuide], remove: [String]) {
        let rows = (try? context.fetch(FetchDescriptor<HikeArticleRow>())) ?? []
        var byID = Dictionary(rows.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        for id in remove {
            guard let row = byID.removeValue(forKey: id) else { continue }
            dropCover(of: row)
            context.delete(row)
        }
        for guide in write {
            guard let payload = try? JSONEncoder().encode(guide) else { continue }
            if let row = byID[guide.id] {
                row.payload = payload
                // The picture changed or went away: the old file is not shown under the new text.
                if row.coverSource != guide.coverURL { dropCover(of: row) }
            } else {
                let row = HikeArticleRow(id: guide.id, payload: payload)
                context.insert(row)
                byID[guide.id] = row
            }
        }
        try? context.save()
    }

    // MARK: Covers

    /// The longer side of a kept cover, in pixels.
    static let coverSide = 1200
    /// All covers together take no more than this; past it new covers are not
    /// kept and their articles are shown without a picture.
    static let coversBudget = 40 * 1024 * 1024

    static let coversDirectory: URL = {
        let url = OfflineStore.directory.appendingPathComponent("HikeCovers", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    private static func dropCover(of row: HikeArticleRow) {
        if let file = row.coverFile {
            try? FileManager.default.removeItem(at: coversDirectory.appendingPathComponent(file))
        }
        row.coverFile = nil
        row.coverSource = nil
    }

    /// The covers that are not on the phone yet: the article's id and the address.
    static func missingCovers() -> [(id: String, address: String)] {
        let rows = (try? context.fetch(FetchDescriptor<HikeArticleRow>())) ?? []
        return rows.compactMap { row in
            guard let guide = try? JSONDecoder().decode(HikeGuide.self, from: row.payload),
                  let address = guide.coverURL else { return nil }
            if row.coverSource == address, let file = row.coverFile,
               FileManager.default.fileExists(atPath: coversDirectory.appendingPathComponent(file).path) { return nil }
            return (row.id, address)
        }
    }

    static func coversSize() -> Int {
        let files = (try? FileManager.default.contentsOfDirectory(
            at: coversDirectory, includingPropertiesForKeys: [.fileSizeKey]
        )) ?? []
        return files.reduce(0) { $0 + ((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
    }

    /// Remembers a downloaded cover. False: the article is gone or its picture changed meanwhile.
    @discardableResult
    static func keepCover(_ data: Data, of id: String, from address: String) -> Bool {
        var request = FetchDescriptor<HikeArticleRow>(predicate: #Predicate { $0.id == id })
        request.fetchLimit = 1
        guard let row = try? context.fetch(request).first,
              (try? JSONDecoder().decode(HikeGuide.self, from: row.payload))?.coverURL == address else { return false }
        // A new name every time: a view that shows the old file never shows a half-written one.
        let file = "\(id)-\(Int(Date().timeIntervalSince1970)).jpg"
        do {
            try data.write(to: coversDirectory.appendingPathComponent(file), options: .atomic)
        } catch {
            return false
        }
        dropCover(of: row)
        row.coverFile = file
        row.coverSource = address
        try? context.save()
        return true
    }

    /// The address of a cover: the site's own path gets the site's host.
    nonisolated static func coverURL(_ address: String) -> URL? {
        if address.hasPrefix("/") { return URL(string: address, relativeTo: AppConfig.startURL)?.absoluteURL }
        guard let url = URL(string: address), url.scheme == "https" else { return nil }
        return url
    }

    /// A JPEG no longer than `side` pixels on its longer side; nil — not a picture.
    nonisolated static func resized(_ data: Data, side: Int) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: side,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.72)
    }

    // MARK: Trips (personal)

    static func trips() -> [HikeTrip] {
        ((try? context.fetch(FetchDescriptor<HikeTripRow>())) ?? [])
            .compactMap { try? JSONDecoder().decode(HikeTrip.self, from: $0.payload) }
    }

    static func replaceTrips(_ trips: [HikeTrip]) {
        for row in (try? context.fetch(FetchDescriptor<HikeTripRow>())) ?? [] { context.delete(row) }
        for trip in trips {
            guard let payload = try? JSONEncoder().encode(trip) else { continue }
            context.insert(HikeTripRow(bookingID: trip.bookingID, payload: payload))
        }
        // Notes of trips that are over go with them.
        let ids = Set(trips.map(\.bookingID))
        for row in (try? context.fetch(FetchDescriptor<HikeNoteRow>())) ?? [] where !ids.contains(row.bookingID) {
            context.delete(row)
        }
        try? context.save()
    }

    static func notes() -> [String: HikeTripNote] {
        var notes: [String: HikeTripNote] = [:]
        for row in (try? context.fetch(FetchDescriptor<HikeNoteRow>())) ?? [] {
            notes[row.bookingID] = HikeTripNote(
                bookingID: row.bookingID, ticks: Set(row.ticks),
                meetingMinutes: row.meetingMinutes >= 0 ? row.meetingMinutes : nil
            )
        }
        return notes
    }

    static func save(_ note: HikeTripNote) {
        let id = note.bookingID
        var request = FetchDescriptor<HikeNoteRow>(predicate: #Predicate { $0.bookingID == id })
        request.fetchLimit = 1
        let row: HikeNoteRow
        if let found = try? context.fetch(request).first {
            row = found
        } else {
            row = HikeNoteRow(bookingID: id)
            context.insert(row)
        }
        row.ticks = note.ticks.sorted()
        row.meetingMinutes = note.meetingMinutes ?? -1
        try? context.save()
    }

    /// Sign-out, or another account on this phone: trips, ticks and meeting
    /// times go. The articles are everyone's and stay.
    static func wipePersonal() {
        for row in (try? context.fetch(FetchDescriptor<HikeTripRow>())) ?? [] { context.delete(row) }
        for row in (try? context.fetch(FetchDescriptor<HikeNoteRow>())) ?? [] { context.delete(row) }
        try? context.save()
        owner = nil
    }
}
