import Foundation
import ImageIO
import Supabase
import UIKit

// The tour editor's calls: the same functions and reads as the site's
// (src/lib/tours.ts — useEditableTour, useSaveTour, useCategories,
// useLocations, uploadTourPhoto).

// MARK: - Saving

/// save_tour(_tour_id, _data): creates a tour when the id is null, answers
/// the tour's id. The id is always sent, as null too.
struct SaveTour: RpcFunction {
    static let name = "save_tour"
    typealias Answer = String
    var _tour_id: String?
    var _data: TourPayload

    private enum CodingKeys: String, CodingKey { case _tour_id, _data }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(_tour_id, forKey: ._tour_id)
        try c.encode(_data, forKey: ._data)
    }
}

/// The tour's own WhatsApp (docs/whatsapp-button.md): digits, "" clears it.
/// Not moderated: it is the organizer's contact.
struct SetTourWhatsapp: RpcFunction {
    static let name = "set_tour_whatsapp"
    typealias Answer = NoAnswer
    var _tour_id: String
    var _whatsapp: String
}

/// «Лучший сезон»: months 1–12, [] clears them. Not moderated either.
struct SetTourSeason: RpcFunction {
    static let name = "set_tour_season"
    typealias Answer = NoAnswer
    var _tour_id: String
    var _months: [Int]
}

// MARK: - Reading

/// A name of the site's reference lists in the app's language (refName in
/// src/i18n/index.ts): name_en for English, names.ky for Kyrgyz, else Russian.
struct RefName: Decodable, Sendable, Equatable, Hashable {
    let name_ru: String
    let name_en: String?
    let ky: String?

    private enum CodingKeys: String, CodingKey { case name_ru, name_en, names }

    init(name_ru: String, name_en: String? = nil, ky: String? = nil) {
        self.name_ru = name_ru
        self.name_en = name_en
        self.ky = ky
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name_ru = try c.decode(String.self, forKey: .name_ru)
        name_en = (try? c.decodeIfPresent(String.self, forKey: .name_en)) ?? nil
        let names = (try? c.decodeIfPresent([String: String].self, forKey: .names)) ?? nil
        ky = names?["ky"]
    }

    func text(_ language: String = AppConfig.language) -> String {
        switch language {
        case "en": name_en.flatMap { $0.isEmpty ? nil : $0 } ?? name_ru
        case "ky": ky.flatMap { $0.trimmed.isEmpty ? nil : $0 } ?? name_ru
        default: name_ru
        }
    }
}

/// A kind of tour (categories).
struct TourKind: Decodable, Sendable, Equatable, Identifiable, Hashable {
    /// «Вокруг света» (docs/world-tours.md): its form is the site's.
    static let worldSlug = "type-agencies"
    /// «Снаряжение» is a shop, not a kind of tour.
    static let shopSlug = "type-gear"
    /// «Отели» is a section of its own to come (HOTELS_CATEGORY_SLUG in src/lib/hotelsCategory.ts).
    static let hotelsSlug = "type-hotels"

    let id: String
    let slug: String?
    let name: RefName

    var isWorld: Bool { slug == Self.worldSlug }

    private enum CodingKeys: String, CodingKey { case id, slug }

    init(id: String, slug: String?, name: RefName) {
        self.id = id
        self.slug = slug
        self.name = name
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        slug = try c.decodeIfPresent(String.self, forKey: .slug)
        name = try RefName(from: decoder)
    }
}

/// A place of the route (locations) and its region.
struct TourPlace: Decodable, Sendable, Equatable, Identifiable, Hashable {
    let id: String
    let region_id: String?
    let name: RefName

    private enum CodingKeys: String, CodingKey { case id, region_id }

    init(id: String, region_id: String?, name: RefName) {
        self.id = id
        self.region_id = region_id
        self.name = name
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        region_id = try c.decodeIfPresent(String.self, forKey: .region_id)
        name = try RefName(from: decoder)
    }
}

struct TourRegion: Decodable, Sendable, Equatable, Identifiable, Hashable {
    let id: String
    let name: RefName

    private enum CodingKeys: String, CodingKey { case id }

    init(id: String, name: RefName) {
        self.id = id
        self.name = name
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try RefName(from: decoder)
    }
}

/// A tour as its form needs it: what is around the form, and the form.
struct EditableTour: Sendable, Equatable {
    let id: String
    let slug: String
    let status: TourStatus
    let rejection_reason: String?
    let rejection_codes: [String]
    let admin_hidden_reason: String?
    /// The tour's own WhatsApp as digits.
    let whatsapp: String?
    let draft: TourDraft
}

extension EditableTour: Decodable {
    private struct Day: Decodable {
        let day_number: Int
        let title: String?
        let description: String?
    }
    private struct Media: Decodable {
        let url: String
        let is_cover: Bool
        let sort_order: Int
    }
    private struct KindLink: Decodable { let category_id: String }
    private struct PlaceLink: Decodable { let location_id: String }

    private enum CodingKeys: String, CodingKey {
        case id, slug, status, rejection_reason, rejection_codes, admin_hidden_reason, whatsapp, title
        case short_description, description, format, start_point, end_point, duration_hours, min_participants
        case max_participants, price_kgs, difficulty, min_age, requirements, included, not_included
        case what_to_bring, season_months, tour_days, tour_media, tour_categories, tour_locations
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func text(_ key: CodingKeys) -> String { ((try? c.decodeIfPresent(String.self, forKey: key)) ?? nil) ?? "" }
        /// A number of the database as the form's string: "" for null.
        func number(_ key: CodingKeys) -> String {
            guard let value = (try? c.decodeIfPresent(Double.self, forKey: key)) ?? nil else { return "" }
            return value == value.rounded() ? String(Int(value)) : String(value)
        }
        func list(_ key: CodingKeys) -> String {
            (((try? c.decodeIfPresent([String].self, forKey: key)) ?? nil) ?? []).joined(separator: "\n")
        }

        id = try c.decode(String.self, forKey: .id)
        slug = try c.decode(String.self, forKey: .slug)
        status = TourStatus(rawValue: try c.decode(String.self, forKey: .status)) ?? .other
        rejection_reason = try c.decodeIfPresent(String.self, forKey: .rejection_reason)
        // Columns of later migrations: a database without them still opens the form.
        rejection_codes = ((try? c.decodeIfPresent([String].self, forKey: .rejection_codes)) ?? nil) ?? []
        admin_hidden_reason = (try? c.decodeIfPresent(String.self, forKey: .admin_hidden_reason)) ?? nil
        whatsapp = (try? c.decodeIfPresent(String.self, forKey: .whatsapp)) ?? nil

        var d = TourDraft()
        d.title = try c.decode(String.self, forKey: .title)
        d.short_description = text(.short_description)
        d.description = text(.description)
        d.format = TourDraft.Format(rawValue: text(.format)) ?? .group
        d.start_point = text(.start_point)
        d.end_point = text(.end_point)
        d.duration_hours = number(.duration_hours)
        d.min_participants = number(.min_participants)
        d.max_participants = number(.max_participants)
        d.price_kgs = number(.price_kgs)
        d.difficulty = TourDraft.Difficulty(rawValue: text(.difficulty)) ?? .easy
        d.min_age = number(.min_age)
        d.requirements = text(.requirements)
        d.included = list(.included)
        d.not_included = list(.not_included)
        d.what_to_bring = list(.what_to_bring)
        let days = (((try? c.decodeIfPresent([Day].self, forKey: .tour_days)) ?? nil) ?? [])
            .sorted { $0.day_number < $1.day_number }
            .map { TourDay(title: $0.title ?? "", description: $0.description ?? "") }
        d.days = days.isEmpty ? [TourDay()] : days
        // The cover first, then the order the organizer set (as the site sorts).
        d.photos = (((try? c.decodeIfPresent([Media].self, forKey: .tour_media)) ?? nil) ?? [])
            .sorted { a, b in a.is_cover != b.is_cover ? a.is_cover : a.sort_order < b.sort_order }
            .map(\.url)
        d.category_ids = (((try? c.decodeIfPresent([KindLink].self, forKey: .tour_categories)) ?? nil) ?? [])
            .map(\.category_id)
        d.location_ids = (((try? c.decodeIfPresent([PlaceLink].self, forKey: .tour_locations)) ?? nil) ?? [])
            .map(\.location_id)
        d.season_months = SeasonRules.normalize(
            ((try? c.decodeIfPresent([Int].self, forKey: .season_months)) ?? nil) ?? []
        )
        draft = d
    }
}

enum TourEditorReads {
    /// The tour with its days, photos, kinds and places; nil — no such tour
    /// (deleted, or not this organizer's).
    static func tour(id: String) async throws -> EditableTour? {
        let rows: [EditableTour] = try await Backend.client
            .from("tours")
            .select(
                "*, tour_days(day_number, title, description), tour_media(url, is_cover, sort_order), "
                    + "tour_categories(category_id), tour_locations(location_id)"
            )
            .eq("id", value: id)
            .is("deleted_at", value: nil)
            .limit(1)
            .execute()
            .value
        return rows.first
    }

    /// The kinds of tour: active ones in their order, without the shop and the hotels.
    static func kinds() async throws -> [TourKind] {
        try await Backend.client
            .from("categories")
            .select("id, name_ru, name_en, names, slug")
            .eq("is_active", value: true)
            .neq("slug", value: TourKind.shopSlug)
            .neq("slug", value: TourKind.hotelsSlug)
            .order("sort_order")
            .execute()
            .value
    }

    static func places() async throws -> [TourPlace] {
        try await Backend.client
            .from("locations")
            .select("id, name_ru, name_en, names, region_id")
            .order("name_ru")
            .execute()
            .value
    }

    static func regions() async throws -> [TourRegion] {
        try await Backend.client
            .from("regions")
            .select("id, name_ru, name_en, names")
            .order("name_ru")
            .execute()
            .value
    }

    private struct Contacts: Decodable, Sendable { let public_whatsapp: String? }

    /// The number of the organizer's profile shown to everyone, as digits:
    /// the tour's button uses it while the tour has no number of its own.
    static func profileWhatsapp() async -> String? {
        struct Call: RpcFunction {
            static let name = "get_my_organizer_profile"
            typealias Answer = [Contacts]
        }
        return ((try? await rpc(Call())) ?? []).first?.public_whatsapp
    }
}

// MARK: - Photos

enum TourPhotoFile {
    /// A photo as it is sent: at most 1600 px on the long side, JPEG, turned
    /// the way it was taken (preparePhoto on the site). nil — not a picture.
    static func prepare(_ data: Data, maxSide: Int = TourPhotoRules.maxSide) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxSide,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.85)
    }

    /// Puts the file into the site's bucket and answers its public address.
    /// A file already there is the same photo sent twice: not a failure.
    static func upload(_ jpeg: Data, path: String) async throws -> String {
        let bucket = Backend.client.storage.from(TourPhotoRules.bucket)
        do {
            try await bucket.upload(
                path,
                data: jpeg,
                options: FileOptions(cacheControl: "31536000", contentType: "image/jpeg", upsert: false)
            )
        } catch let error as StorageError where error.statusCode == "409" || error.error == "Duplicate" {
            // Sent before, and the answer was lost on the way.
        }
        return try bucket.getPublicURL(path: path).absoluteString
    }
}
