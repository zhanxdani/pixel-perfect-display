import Foundation
import ImageIO
import Observation
import SwiftData
import UIKit

/// A saved tour as other sections see it: its content and the photos kept on
/// the phone.
struct SavedTourSnapshot: Identifiable, Equatable, Sendable {
    var id: String { content.id }
    let content: SavedTourContent
    let savedAt: Date
    /// Files on the phone, cover first; may be empty.
    let photos: [URL]
}

/// The saved tours, for reading (docs/ios-native-plan.md, «Как добавить
/// экран»). «В походе» and any other section read them here and never touch
/// the store itself:
///
///     let tours = SavedTours.all()                  // newest first
///     let tour = SavedTours.tour(slug: "ala-archa")
///     NotificationCenter.default.addObserver(forName: SavedTours.didChange, …)
///
/// Everything here works without a network. A tour is opened with the usual
/// route, `navigator.open(.tour(slug:))`: its page shows the saved copy when
/// the network is away.
enum SavedTours {
    /// Posted on the main queue after a tour was saved or removed.
    static let didChange = Notification.Name("com.tourricon.app.tours.savedDidChange")

    static let container = OfflineStore.container("Tours", for: [SavedTour.self])

    /// How many photos of a tour are kept, and their longer side in pixels.
    static let photoLimit = 4
    static let photoSide = 1200

    /// Where the kept photos are.
    static let photosDirectory: URL = {
        let url = OfflineStore.directory.appendingPathComponent("TourPhotos", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    /// Every saved tour, the last saved first.
    @MainActor static func all() -> [SavedTourSnapshot] {
        let request = FetchDescriptor<SavedTour>(sortBy: [SortDescriptor(\.savedAt, order: .reverse)])
        return ((try? container.mainContext.fetch(request)) ?? []).compactMap(snapshot)
    }

    @MainActor static func tour(slug: String) -> SavedTourSnapshot? {
        row(slug: slug).flatMap(snapshot)
    }

    @MainActor static func isSaved(tourID: String) -> Bool { row(tourID: tourID) != nil }

    @MainActor static var count: Int {
        (try? container.mainContext.fetchCount(FetchDescriptor<SavedTour>())) ?? 0
    }

    // MARK: Inside the section

    @MainActor static func row(tourID: String) -> SavedTour? {
        var request = FetchDescriptor<SavedTour>(predicate: #Predicate { $0.tourID == tourID })
        request.fetchLimit = 1
        return try? container.mainContext.fetch(request).first
    }

    @MainActor static func row(slug: String) -> SavedTour? {
        var request = FetchDescriptor<SavedTour>(predicate: #Predicate { $0.slug == slug })
        request.fetchLimit = 1
        return try? container.mainContext.fetch(request).first
    }

    @MainActor static func snapshot(_ row: SavedTour) -> SavedTourSnapshot? {
        guard let content = try? JSONDecoder().decode(SavedTourContent.self, from: row.content) else { return nil }
        let photos = row.photoFiles
            .map { photosDirectory.appendingPathComponent($0) }
            .filter { FileManager.default.fileExists(atPath: $0.path) }
        return SavedTourSnapshot(content: content, savedAt: row.savedAt, photos: photos)
    }
}

/// «Сохранить» on a card and on a tour's page: keeps the tour's texts, its
/// departures and a few resized photos on the phone, and takes them away.
/// Saving needs no account: the copy lives on this phone only.
@MainActor
@Observable
final class SavedToursStore {
    static let shared = SavedToursStore()

    /// Ids of the saved tours: what the buttons on the cards read.
    private(set) var ids: Set<String> = []
    /// Tours being saved right now.
    private(set) var busy: Set<String> = []

    private init() {
        ids = Set(((try? SavedTours.container.mainContext.fetch(FetchDescriptor<SavedTour>())) ?? []).map(\.tourID))
    }

    func isSaved(_ tourID: String) -> Bool { ids.contains(tourID) }

    /// Saves the tour, or removes its copy. False: it could not be saved (no
    /// network while loading it).
    @discardableResult
    func toggle(tourID: String, slug: String, page: TourPageData? = nil, departures: TourDepartures? = nil) async -> Bool {
        if isSaved(tourID) {
            remove(tourID: tourID)
            return true
        }
        return await save(tourID: tourID, slug: slug, page: page, departures: departures)
    }

    @discardableResult
    func save(tourID: String, slug: String, page: TourPageData? = nil, departures: TourDepartures? = nil) async -> Bool {
        guard !busy.contains(tourID) else { return false }
        busy.insert(tourID)
        defer { busy.remove(tourID) }

        let language = ToursFormat.language
        var loaded = page
        if loaded == nil { loaded = (try? await rpc(GetTourPage(p_slug: slug, p_lang: language))) ?? nil }
        guard let loaded else { return false }
        var dates = departures
        if dates == nil, loaded.tour.format == "group" {
            dates = (try? await rpc(GetTourDepartures(p_tour_id: loaded.tour.id))) ?? nil
        }
        let content = SavedTourContent(page: loaded, departures: dates ?? .none, language: language)
        guard let encoded = try? JSONEncoder().encode(content) else { return false }

        // The texts first: the tour is saved even if its photos do not come.
        write(content: content, encoded: encoded, photoFiles: SavedTours.row(tourID: content.id)?.photoFiles ?? [])
        let files = await Self.keepPhotos(loaded.photos, tourID: content.id)
        if !files.isEmpty, isSaved(content.id) { write(content: content, encoded: encoded, photoFiles: files) }
        return true
    }

    /// The saved copy with what the page shows now (called when a saved
    /// tour's page loads): departures and texts stay fresh.
    func refresh(page: TourPageData, departures: TourDepartures) {
        guard let row = SavedTours.row(tourID: page.tour.id) else { return }
        let content = SavedTourContent(page: page, departures: departures, language: ToursFormat.language)
        guard let encoded = try? JSONEncoder().encode(content), encoded != row.content else { return }
        write(content: content, encoded: encoded, photoFiles: row.photoFiles)
    }

    func remove(tourID: String) {
        let context = SavedTours.container.mainContext
        if let row = SavedTours.row(tourID: tourID) {
            for file in row.photoFiles {
                try? FileManager.default.removeItem(at: SavedTours.photosDirectory.appendingPathComponent(file))
            }
            context.delete(row)
            try? context.save()
        }
        ids.remove(tourID)
        NotificationCenter.default.post(name: SavedTours.didChange, object: nil)
    }

    private func write(content: SavedTourContent, encoded: Data, photoFiles: [String]) {
        let context = SavedTours.container.mainContext
        if let row = SavedTours.row(tourID: content.id) {
            row.slug = content.slug
            row.title = content.title
            row.content = encoded
            row.photoFiles = photoFiles
        } else {
            context.insert(SavedTour(
                tourID: content.id, slug: content.slug, title: content.title,
                savedAt: Date(), content: encoded, photoFiles: photoFiles
            ))
        }
        try? context.save()
        ids.insert(content.id)
        NotificationCenter.default.post(name: SavedTours.didChange, object: nil)
    }

    // MARK: Photos

    /// Downloads the first photos, makes them smaller and writes them down.
    /// Returns the names of the files written, cover first.
    nonisolated static func keepPhotos(_ addresses: [String], tourID: String) async -> [String] {
        var files: [String] = []
        for (index, address) in addresses.prefix(SavedTours.photoLimit).enumerated() {
            guard let url = ToursImage.url(address, width: SavedTours.photoSide),
                  let (data, answer) = try? await URLSession.shared.data(from: url),
                  (answer as? HTTPURLResponse)?.statusCode == 200,
                  let small = resized(data, side: SavedTours.photoSide) else { continue }
            let name = "\(tourID)-\(index).jpg"
            do {
                try small.write(to: SavedTours.photosDirectory.appendingPathComponent(name), options: .atomic)
                files.append(name)
            } catch {
                continue
            }
        }
        return files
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
}
