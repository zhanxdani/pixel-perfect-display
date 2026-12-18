import Foundation
import SwiftData

/// A saved tour on the phone (the store «Tours», Core/Offline). The content
/// is one encoded value: a new field of it needs no migration of the store.
@Model
final class SavedTour {
    @Attribute(.unique) var tourID: String
    var slug: String
    var title: String
    var savedAt: Date
    /// SavedTourContent as JSON.
    var content: Data
    /// File names of the kept photos (SavedTours.photosDirectory), cover first.
    var photoFiles: [String]

    init(tourID: String, slug: String, title: String, savedAt: Date, content: Data, photoFiles: [String]) {
        self.tourID = tourID
        self.slug = slug
        self.title = title
        self.savedAt = savedAt
        self.content = content
        self.photoFiles = photoFiles
    }
}
