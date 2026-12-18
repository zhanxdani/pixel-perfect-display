import Foundation
import Supabase

// The database calls of the cabinet's third part: reviews with replies, reply
// templates, the organizer's profile with its translations, a tour's
// statistics. The same functions the site calls (src/lib/organizer.ts,
// src/lib/reviews.ts, src/lib/replyTemplates.ts, src/lib/tourStats.ts,
// src/lib/translations.ts).

// MARK: - Reviews

/// A review of one of the organizer's tours (organizer_reviews).
struct OrganizerReview: Decodable, Identifiable, Sendable, Equatable {
    let id: String
    let rating: Int
    let text: String?
    var organizer_reply: String?
    let created_at: String
    let tour_id: String?
    let tour_title: String?
    let author_name: String?
}

struct OrganizerReviewsCall: RpcFunction {
    static let name = "organizer_reviews"
    typealias Answer = [OrganizerReview]
    var _limit: Int
}

/// The organizer's one reply to a review.
struct ReplyToReview: RpcFunction {
    static let name = "reply_to_review"
    typealias Answer = NoAnswer
    var review_id: String
    var reply: String
}

// MARK: - Reply templates

/// A ready answer for a booking's chat (docs/booking-chat.md, «Шаблоны
/// ответов»). `id` is «starter-N» for the starter set that is not saved yet.
struct ReplyTemplate: Decodable, Identifiable, Sendable, Equatable {
    var id: String
    var title: String
    var body: String
    var lang: String

    init(id: String, title: String, body: String, lang: String) {
        self.id = id
        self.title = title
        self.body = body
        self.lang = ReplyTemplateRules.language(lang)
    }

    private enum CodingKeys: String, CodingKey { case id, title, body, lang }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: try c.decode(String.self, forKey: .id),
            title: (try? c.decode(String.self, forKey: .title)) ?? "",
            body: (try? c.decode(String.self, forKey: .body)) ?? "",
            lang: (try? c.decode(String.self, forKey: .lang)) ?? "ru"
        )
    }
}

/// `started` — the list is in the database; false — nothing is saved yet and
/// the app shows the starter set.
struct ReplyTemplatesAnswer: Decodable, Sendable, Equatable {
    let started: Bool
    let templates: [ReplyTemplate]

    private enum CodingKeys: String, CodingKey { case started, templates }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        started = (try? c.decode(Bool.self, forKey: .started)) ?? false
        templates = (try? c.decode([ReplyTemplate].self, forKey: .templates)) ?? []
    }
}

struct MyReplyTemplates: RpcFunction {
    static let name = "my_reply_templates"
    typealias Answer = ReplyTemplatesAnswer
}

/// The first change of the starter set: the whole list as it is after it.
struct StartReplyTemplates: RpcFunction {
    struct Item: Encodable, Sendable, Equatable {
        var title: String
        var body: String
        var lang: String
    }

    static let name = "start_reply_templates"
    typealias Answer = ReplyTemplatesAnswer
    var p_templates: [Item]
}

/// `p_id` nil — a new template; it is sent as null, as the site sends it.
struct SaveReplyTemplate: RpcFunction {
    static let name = "save_reply_template"
    typealias Answer = NoAnswer
    var p_id: String?
    var p_title: String
    var p_body: String
    var p_lang: String

    private enum CodingKeys: String, CodingKey { case p_id, p_title, p_body, p_lang }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        if let p_id { try c.encode(p_id, forKey: .p_id) } else { try c.encodeNil(forKey: .p_id) }
        try c.encode(p_title, forKey: .p_title)
        try c.encode(p_body, forKey: .p_body)
        try c.encode(p_lang, forKey: .p_lang)
    }
}

struct DeleteReplyTemplate: RpcFunction {
    static let name = "delete_reply_template"
    typealias Answer = NoAnswer
    var p_id: String
}

struct ReorderReplyTemplates: RpcFunction {
    static let name = "reorder_reply_templates"
    typealias Answer = NoAnswer
    var p_ids: [String]
}

// MARK: - A tour's statistics

/// One own tour over the period (my_tour_stats; docs/funnel.md, «Аналитика
/// тура для организатора»).
struct TourStatsRow: Decodable, Identifiable, Sendable, Equatable {
    let tour_id: String
    let slug: String
    let title: String
    let status: String
    let has_cover: Bool
    let views: Int
    let clicks: Int
    let whatsapp: Int
    /// New 👍 in the period; `likes_total` — all of them.
    let likes: Int
    let likes_total: Int
    let bookings: Int
    let accepted: Int
    let answered: Int
    /// Requests per 100 views; nil without views.
    let conversion: Double?
    /// The median minutes to the first answer; nil — nothing answered.
    let response_minutes: Double?
    /// The median conversion of similar tours; nil when fewer than five.
    let peer_conversion: Double?

    var id: String { tour_id }

    private enum CodingKeys: String, CodingKey {
        case tour_id, slug, title, status, has_cover, views, clicks, whatsapp, likes, likes_total
        case bookings, accepted, answered, conversion, response_minutes, peer_conversion
    }

    init(
        tour_id: String, slug: String, title: String, status: String, has_cover: Bool,
        views: Int, clicks: Int, whatsapp: Int, likes: Int, likes_total: Int,
        bookings: Int, accepted: Int, answered: Int,
        conversion: Double?, response_minutes: Double?, peer_conversion: Double?
    ) {
        self.tour_id = tour_id
        self.slug = slug
        self.title = title
        self.status = status
        self.has_cover = has_cover
        self.views = views
        self.clicks = clicks
        self.whatsapp = whatsapp
        self.likes = likes
        self.likes_total = likes_total
        self.bookings = bookings
        self.accepted = accepted
        self.answered = answered
        self.conversion = conversion
        self.response_minutes = response_minutes
        self.peer_conversion = peer_conversion
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func int(_ key: CodingKeys) -> Int { (try? c.decode(Int.self, forKey: key)) ?? 0 }
        self.init(
            tour_id: try c.decode(String.self, forKey: .tour_id),
            slug: (try? c.decode(String.self, forKey: .slug)) ?? "",
            title: (try? c.decode(String.self, forKey: .title)) ?? "",
            status: (try? c.decode(String.self, forKey: .status)) ?? "",
            has_cover: (try? c.decode(Bool.self, forKey: .has_cover)) ?? false,
            views: int(.views), clicks: int(.clicks), whatsapp: int(.whatsapp),
            likes: int(.likes), likes_total: int(.likes_total),
            bookings: int(.bookings), accepted: int(.accepted), answered: int(.answered),
            conversion: try? c.decode(Double.self, forKey: .conversion),
            response_minutes: try? c.decode(Double.self, forKey: .response_minutes),
            peer_conversion: try? c.decode(Double.self, forKey: .peer_conversion)
        )
    }
}

struct TourStats: Decodable, Sendable, Equatable {
    /// The period's first and last day, yyyy-MM-dd, by Bishkek time.
    let from: String
    let to: String
    let tours: [TourStatsRow]
}

struct MyTourStats: RpcFunction {
    static let name = "my_tour_stats"
    typealias Answer = TourStats
    var p_days: Int
}

/// One tour by day, for the charts.
struct TourStatsDay: Decodable, Identifiable, Sendable, Equatable {
    let day: String
    let views: Int
    let clicks: Int
    let whatsapp: Int
    let bookings: Int
    let accepted: Int

    var id: String { day }
}

struct MyTourStatsDaily: RpcFunction {
    static let name = "my_tour_stats_daily"
    typealias Answer = [TourStatsDay]?
    var p_tour_id: String
    var p_days: Int
}

// MARK: - The organizer's profile

/// The profile as its form needs it: the same row get_my_organizer_profile
/// gives the cabinet, with the fields the organizer edits.
struct OrganizerProfileDetails: Decodable, Sendable, Equatable {
    let id: String
    let slug: String
    var display_name: String
    var type: String
    var description: String?
    var logo_url: String?
    var region_id: String?
    var city: String?
    var phone: String?
    var whatsapp: String?
    var telegram: String?
    var whatsapp_public: Bool
    var instagram: String?
    var tiktok: String?
    var facebook: String?
    var website: String?
    var original_language: String

    private enum CodingKeys: String, CodingKey {
        case id, slug, display_name, type, description, logo_url, region_id, city, phone, whatsapp
        case telegram, whatsapp_public, instagram, tiktok, facebook, website, original_language
    }

    init(
        id: String, slug: String, display_name: String, type: String = "individual",
        description: String? = nil, logo_url: String? = nil, region_id: String? = nil, city: String? = nil,
        phone: String? = nil, whatsapp: String? = nil, telegram: String? = nil, whatsapp_public: Bool = false,
        instagram: String? = nil, tiktok: String? = nil, facebook: String? = nil, website: String? = nil,
        original_language: String = "ru"
    ) {
        self.id = id
        self.slug = slug
        self.display_name = display_name
        self.type = type
        self.description = description
        self.logo_url = logo_url
        self.region_id = region_id
        self.city = city
        self.phone = phone
        self.whatsapp = whatsapp
        self.telegram = telegram
        self.whatsapp_public = whatsapp_public
        self.instagram = instagram
        self.tiktok = tiktok
        self.facebook = facebook
        self.website = website
        self.original_language = original_language
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func text(_ key: CodingKeys) -> String? { try? c.decode(String.self, forKey: key) }
        self.init(
            id: try c.decode(String.self, forKey: .id),
            slug: text(.slug) ?? "",
            display_name: text(.display_name) ?? "",
            type: text(.type) ?? "individual",
            description: text(.description),
            logo_url: text(.logo_url),
            region_id: text(.region_id),
            city: text(.city),
            phone: text(.phone),
            whatsapp: text(.whatsapp),
            telegram: text(.telegram),
            whatsapp_public: (try? c.decode(Bool.self, forKey: .whatsapp_public)) ?? false,
            instagram: text(.instagram),
            tiktok: text(.tiktok),
            facebook: text(.facebook),
            website: text(.website),
            original_language: text(.original_language) ?? "ru"
        )
    }
}

struct GetMyOrganizerProfileDetails: RpcFunction {
    static let name = "get_my_organizer_profile"
    typealias Answer = [OrganizerProfileDetails]
}

/// What the form saves: every field is sent, an empty one as null, as the
/// site's form sends it.
struct OrganizerProfileValues: Encodable, Sendable, Equatable {
    var display_name: String
    var type: String
    var region_id: String?
    var city: String?
    var description: String?
    var logo_url: String?
    var phone: String?
    var whatsapp: String?
    var telegram: String?
    var whatsapp_public: Bool
    var instagram: String?
    var tiktok: String?
    var facebook: String?
    var website: String?

    private enum CodingKeys: String, CodingKey {
        case display_name, type, region_id, city, description, logo_url, phone, whatsapp
        case telegram, whatsapp_public, instagram, tiktok, facebook, website
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        func put(_ value: String?, _ key: CodingKeys) throws {
            if let value { try c.encode(value, forKey: key) } else { try c.encodeNil(forKey: key) }
        }
        try c.encode(display_name, forKey: .display_name)
        try c.encode(type, forKey: .type)
        try put(region_id, .region_id)
        try put(city, .city)
        try put(description, .description)
        try put(logo_url, .logo_url)
        try put(phone, .phone)
        try put(whatsapp, .whatsapp)
        try put(telegram, .telegram)
        try c.encode(whatsapp_public, forKey: .whatsapp_public)
        try put(instagram, .instagram)
        try put(tiktok, .tiktok)
        try put(facebook, .facebook)
        try put(website, .website)
    }
}

/// The organizer's description in another language of the site.
struct OrganizerTranslation: Sendable, Equatable {
    var lang: String
    var description: String
    /// A demo row is an editorial text until the organizer saves their own.
    var isAuto: Bool
}

/// Empty text removes the translation: the page then shows the profile's own
/// description.
struct UpsertOrganizerTranslation: RpcFunction {
    static let name = "upsert_organizer_translation"
    typealias Answer = NoAnswer
    var p_lang: String
    var p_description: String
}

/// The profile has no function for a change, and its translations none for
/// reading: the site updates and reads the rows under the row rules
/// (useSaveOrganizerProfile in src/lib/organizer.ts, useOrganizerTranslation
/// in src/lib/translations.ts), and the app does the same.
enum OrganizerProfileStore {
    static let logoBucket = "organizer-logos"

    static func load() async throws -> OrganizerProfileDetails? {
        try await rpc(GetMyOrganizerProfileDetails()).first
    }

    static func save(_ values: OrganizerProfileValues, profileID: String) async throws {
        try await Backend.client
            .from("organizer_profiles")
            .update(values)
            .eq("id", value: profileID)
            .execute()
    }

    private struct TranslationRow: Decodable {
        let description: String?
        let is_demo: Bool?
    }

    static func translation(organizerID: String, lang: String) async throws -> OrganizerTranslation {
        let rows: [TranslationRow] = try await Backend.client
            .from("organizer_translations")
            .select("description, is_demo")
            .eq("organizer_id", value: organizerID)
            .eq("lang", value: lang)
            .limit(1)
            .execute()
            .value
        return OrganizerTranslation(
            lang: lang,
            description: rows.first?.description ?? "",
            isAuto: rows.first?.is_demo ?? false
        )
    }

    /// Sends the logo and returns its public address. The profile's row points
    /// to it when the form is saved.
    static func uploadLogo(jpeg: Data, userID: String, now: Date = Date()) async throws -> String {
        let path = ProfileRules.logoPath(userID: userID, now: now)
        try await Backend.client.storage
            .from(logoBucket)
            .upload(path, data: jpeg, options: FileOptions(cacheControl: "31536000", contentType: "image/jpeg", upsert: false))
        return try Backend.client.storage.from(logoBucket).getPublicURL(path: path).absoluteString
    }

    /// Removes the person's logo files except the one in use, as the site does
    /// after a save. A failure is not shown: an old file harms nothing.
    static func removeOldLogos(userID: String, keep: String?) async {
        guard let files = try? await Backend.client.storage.from(logoBucket).list(path: userID) else { return }
        var paths: [String] = []
        for file in files {
            let path = "\(userID)/\(file.name)"
            if path != keep { paths.append(path) }
        }
        guard !paths.isEmpty else { return }
        _ = try? await Backend.client.storage.from(logoBucket).remove(paths: paths)
    }
}
