import Foundation
import Supabase

// The database's side of the «Туры» section: the same functions the site
// calls (src/lib/tours.ts, booking.ts, departures.ts, reviews.ts, likes.ts)
// and the shapes of their answers. Where the site reads a table through its
// own read rule (the tour types, the regions, a person's own bookings), the
// app reads the same columns the same way.

// MARK: - Lenient reading

/// Numbers can arrive as strings from numeric columns, arrays as null
/// (toTourCardRow in src/lib/tours.ts).
private extension KeyedDecodingContainer {
    func number(_ key: Key) -> Double? {
        if let value = try? decodeIfPresent(Double.self, forKey: key) { return value }
        if let text = try? decodeIfPresent(String.self, forKey: key) { return Double(text) }
        return nil
    }

    func integer(_ key: Key) -> Int? {
        guard let value = number(key), value.isFinite else { return nil }
        return Int(value.rounded())
    }

    func text(_ key: Key) -> String? {
        guard let value = try? decodeIfPresent(String.self, forKey: key) else { return nil }
        return value
    }

    func flag(_ key: Key) -> Bool {
        (try? decodeIfPresent(Bool.self, forKey: key)) ?? false
    }

    func strings(_ key: Key) -> [String] {
        (try? decodeIfPresent([String].self, forKey: key)) ?? []
    }

    func list<T: Decodable>(_ key: Key, of type: T.Type = T.self) -> [T] {
        (try? decodeIfPresent([T].self, forKey: key)) ?? []
    }
}

// MARK: - A tour card

/// A trip abroad («Вокруг света», docs/world-tours.md): its route and
/// activities, as tour_card.world and get_tour_page().world carry them.
struct TourWorld: Decodable, Hashable, Sendable {
    struct Stop: Decodable, Hashable, Sendable {
        let country: String
        let country_name: String
        let continent: String?
        let city: String?
        let city_name: String?
        let nights: Int?

        enum CodingKeys: String, CodingKey { case country, country_name, continent, city, city_name, nights }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            country = c.text(.country) ?? ""
            country_name = c.text(.country_name) ?? ""
            continent = c.text(.continent)
            city = c.text(.city)
            city_name = c.text(.city_name)
            nights = c.integer(.nights)
        }

        init(country: String, country_name: String, city_name: String? = nil) {
            self.country = country
            self.country_name = country_name
            continent = nil
            city = nil
            self.city_name = city_name
            nights = nil
        }
    }

    struct Activity: Decodable, Hashable, Sendable {
        let slug: String?
        let name: String

        enum CodingKeys: String, CodingKey { case slug, name }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            slug = c.text(.slug)
            name = c.text(.name) ?? ""
        }
    }

    let stops: [Stop]
    let activities: [Activity]

    enum CodingKeys: String, CodingKey { case stops, activities }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        stops = c.list(.stops)
        activities = c.list(.activities)
    }

    init(stops: [Stop]) {
        self.stops = stops
        activities = []
    }

    /// «Турция, Грузия»: the countries of the route, once each, in order.
    var countryNames: [String] {
        var seen = Set<String>()
        return stops.compactMap { seen.insert($0.country).inserted ? $0.country_name : nil }.filter { !$0.isEmpty }
    }
}

/// One tour card, as get_tour_cards() and search_tours() return it
/// (TourCardRow in src/types/carousels.ts): the card plus what the catalogue
/// searches and filters by.
struct CatalogTour: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let slug: String
    let title: String
    let short_description: String?
    /// The region most of the tour's places are in; a trip abroad: its countries.
    let region_name: String?
    let duration_hours: Int?
    let max_participants: Int?
    /// "group" or "individual".
    let format: String
    let price_kgs: Double
    /// 0 while there are no reviews.
    let average_rating: Double
    let total_reviews: Int
    /// True only while the promotion is active.
    let is_promoted: Bool
    let organizer_display_name: String
    let organizer_slug: String
    /// Cover first; at most 5; may be empty.
    let photos: [String]
    let published_at: String?
    let region_ids: [String]
    let location_names: [String]
    let category_ids: [String]
    let world: TourWorld?

    var cover: String? { photos.first }
    var isIndividual: Bool { format == "individual" }

    enum CodingKeys: String, CodingKey {
        case id, slug, title, short_description, region_name, duration_hours, max_participants, format
        case price_kgs, average_rating, total_reviews, is_promoted, organizer_display_name, organizer_slug
        case photos, published_at, region_ids, location_names, category_ids, world
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        slug = try c.decode(String.self, forKey: .slug)
        title = c.text(.title) ?? ""
        short_description = c.text(.short_description)
        region_name = c.text(.region_name)
        duration_hours = c.integer(.duration_hours)
        max_participants = c.integer(.max_participants)
        format = c.text(.format) ?? "group"
        price_kgs = c.number(.price_kgs) ?? 0
        average_rating = c.number(.average_rating) ?? 0
        total_reviews = c.integer(.total_reviews) ?? 0
        is_promoted = c.flag(.is_promoted)
        organizer_display_name = c.text(.organizer_display_name) ?? ""
        organizer_slug = c.text(.organizer_slug) ?? ""
        photos = c.strings(.photos)
        published_at = c.text(.published_at)
        region_ids = c.strings(.region_ids)
        location_names = c.strings(.location_names)
        category_ids = c.strings(.category_ids)
        world = try? c.decodeIfPresent(TourWorld.self, forKey: .world)
    }

    /// For previews and tests.
    init(
        id: String,
        slug: String? = nil,
        title: String,
        short_description: String? = nil,
        region_name: String? = nil,
        duration_hours: Int? = nil,
        max_participants: Int? = nil,
        format: String = "group",
        price_kgs: Double = 0,
        average_rating: Double = 0,
        total_reviews: Int = 0,
        is_promoted: Bool = false,
        organizer_display_name: String = "",
        photos: [String] = [],
        published_at: String? = nil,
        region_ids: [String] = [],
        location_names: [String] = [],
        category_ids: [String] = [],
        world: TourWorld? = nil
    ) {
        self.id = id
        self.slug = slug ?? id
        self.title = title
        self.short_description = short_description
        self.region_name = region_name
        self.duration_hours = duration_hours
        self.max_participants = max_participants
        self.format = format
        self.price_kgs = price_kgs
        self.average_rating = average_rating
        self.total_reviews = total_reviews
        self.is_promoted = is_promoted
        self.organizer_display_name = organizer_display_name
        organizer_slug = ""
        self.photos = photos
        self.published_at = published_at
        self.region_ids = region_ids
        self.location_names = location_names
        self.category_ids = category_ids
        self.world = world
    }
}

/// All public tours with texts and place names in a language (fetchCatalogTours).
struct GetTourCards: RpcFunction {
    static let name = "get_tour_cards"
    typealias Answer = [CatalogTour]
    var p_lang: String?
}

/// The tours matching a text, best first (fetchTourSearch): the site reads
/// only their ids, in this order.
struct SearchTours: RpcFunction {
    struct Hit: Decodable, Sendable { let id: String }

    static let name = "search_tours"
    typealias Answer = [Hit]
    var p_query: String
    var p_lang: String
    var p_limit = 200
}

/// A tour type (the chips) or a region, with its name in three languages
/// (fetchCatalogCategories, fetchRegions).
struct CatalogRef: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let slug: String?
    let name_ru: String
    let name_en: String?
    let names: [String: String]?

    enum CodingKeys: String, CodingKey { case id, slug, name_ru, name_en, names }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        slug = c.text(.slug)
        name_ru = c.text(.name_ru) ?? ""
        name_en = c.text(.name_en)
        names = try? c.decodeIfPresent([String: String].self, forKey: .names)
    }

    init(id: String, name: String, slug: String? = nil) {
        self.id = id
        self.slug = slug
        name_ru = name
        name_en = nil
        names = nil
    }

    /// The name in a language: the same rule as refName on the site
    /// (i18n_ref_name in the database).
    func name(in language: String) -> String {
        func filled(_ value: String?) -> String? {
            guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
            return value
        }
        switch language {
        case "en": return filled(name_en) ?? name_ru
        case "ky": return filled(names?["ky"]) ?? name_ru
        default: return name_ru
        }
    }
}

enum CatalogReference {
    /// «Снаряжение» is the shop's link among the tour types, not a kind of
    /// tour (SHOP_CATEGORY_SLUG in src/lib/shopCategory.ts). The app has no shop.
    static let shopSlug = "type-gear"
    /// «Отели» is a section of its own to come, not a kind of tour either
    /// (HOTELS_CATEGORY_SLUG in src/lib/hotelsCategory.ts).
    static let hotelsSlug = "type-hotels"

    /// The tour types shown as chips: the active ones, in their order.
    static func categories() async throws -> [CatalogRef] {
        let rows: [CatalogRef] = try await Backend.client
            .from("categories")
            .select("id, slug, name_ru, name_en, names")
            .eq("is_active", value: true)
            .order("sort_order")
            .order("name_ru")
            .execute()
            .value
        return rows.filter { $0.slug != shopSlug && $0.slug != hotelsSlug }
    }

    static func regions() async throws -> [CatalogRef] {
        try await Backend.client
            .from("regions")
            .select("id, slug, name_ru, name_en, names")
            .order("name_ru")
            .execute()
            .value
    }
}

// MARK: - The tour page

/// Everything the tour page shows, in a language (get_tour_page, TourPage in
/// src/types/i18n.ts): texts from the translation when there is one, the
/// original otherwise.
struct TourPageData: Decodable, Sendable {
    struct Tour: Decodable, Sendable {
        let id: String
        let slug: String
        let status: String
        let title: String
        let short_description: String?
        let description: String?
        let included: [String]
        let not_included: [String]
        let what_to_bring: [String]
        let requirements: String?
        let price_kgs: Double
        let duration_hours: Int?
        let min_participants: Int?
        let max_participants: Int?
        let format: String
        let difficulty: String
        let min_age: Int?
        let start_point: String?
        let end_point: String?
        /// «Написать в WhatsApp»: digits with the country code; nil — no button.
        let whatsapp: String?
        /// True when the texts come from a translation into the language asked for.
        let is_translated: Bool
        /// "organizer" or "auto".
        let translation_source: String?
        let original_language: String

        enum CodingKeys: String, CodingKey {
            case id, slug, status, title, short_description, description, included, not_included, what_to_bring
            case requirements, price_kgs, duration_hours, min_participants, max_participants, format, difficulty
            case min_age, start_point, end_point, whatsapp, is_translated, translation_source, original_language
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            slug = try c.decode(String.self, forKey: .slug)
            status = c.text(.status) ?? "published"
            title = c.text(.title) ?? ""
            short_description = c.text(.short_description)
            description = c.text(.description)
            included = c.strings(.included)
            not_included = c.strings(.not_included)
            what_to_bring = c.strings(.what_to_bring)
            requirements = c.text(.requirements)
            price_kgs = c.number(.price_kgs) ?? 0
            duration_hours = c.integer(.duration_hours)
            min_participants = c.integer(.min_participants)
            max_participants = c.integer(.max_participants)
            format = c.text(.format) ?? "group"
            difficulty = c.text(.difficulty) ?? "easy"
            min_age = c.integer(.min_age)
            start_point = c.text(.start_point)
            end_point = c.text(.end_point)
            whatsapp = c.text(.whatsapp)
            is_translated = c.flag(.is_translated)
            translation_source = c.text(.translation_source)
            original_language = c.text(.original_language) ?? "ru"
        }
    }

    struct Day: Decodable, Hashable, Sendable {
        let day_number: Int
        let title: String?
        let description: String?
    }

    struct Category: Decodable, Hashable, Sendable {
        let id: String
        let slug: String?
        let name: String
    }

    struct Location: Decodable, Hashable, Sendable {
        let id: String
        let name: String
        let region_id: String?
        let region_name: String?
    }

    struct Organizer: Decodable, Sendable {
        let id: String
        let slug: String
        let display_name: String
        let logo_url: String?
        let average_rating: Double
        let total_reviews: Int

        enum CodingKeys: String, CodingKey { case id, slug, display_name, logo_url, average_rating, total_reviews }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            slug = c.text(.slug) ?? ""
            display_name = c.text(.display_name) ?? ""
            logo_url = c.text(.logo_url)
            average_rating = c.number(.average_rating) ?? 0
            total_reviews = c.integer(.total_reviews) ?? 0
        }
    }

    let tour: Tour
    let days: [Day]
    /// Cover first.
    let photos: [String]
    let categories: [Category]
    let locations: [Location]
    let world: TourWorld?
    let organizer: Organizer?

    enum CodingKeys: String, CodingKey { case tour, days, photos, categories, locations, world, organizer }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        tour = try c.decode(Tour.self, forKey: .tour)
        days = c.list(.days, of: Day.self).sorted { $0.day_number < $1.day_number }
        photos = c.strings(.photos)
        categories = c.list(.categories)
        locations = c.list(.locations)
        world = try? c.decodeIfPresent(TourWorld.self, forKey: .world)
        organizer = try? c.decodeIfPresent(Organizer.self, forKey: .organizer)
    }
}

/// The tour page by its slug; null when there is no such tour or it is not visible.
struct GetTourPage: RpcFunction {
    static let name = "get_tour_page"
    typealias Answer = TourPageData?
    var p_slug: String
    var p_lang: String
}

/// A published review of a tour (tour_reviews): always in its own language.
struct TourReview: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let rating: Int
    let text: String?
    let organizer_reply: String?
    let created_at: String
    let author_name: String?
    let language: String?

    enum CodingKeys: String, CodingKey { case id, rating, text, organizer_reply, created_at, author_name, language }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        rating = c.integer(.rating) ?? 0
        text = c.text(.text)
        organizer_reply = c.text(.organizer_reply)
        created_at = c.text(.created_at) ?? ""
        author_name = c.text(.author_name)
        language = c.text(.language)
    }

    init(id: String, rating: Int, text: String?, author_name: String?, created_at: String, organizer_reply: String? = nil) {
        self.id = id
        self.rating = rating
        self.text = text
        self.organizer_reply = organizer_reply
        self.created_at = created_at
        self.author_name = author_name
        language = nil
    }
}

/// A tour's published reviews, newest first (the site shows up to 100).
struct TourReviews: RpcFunction {
    static let name = "tour_reviews"
    typealias Answer = [TourReview]
    var _tour_id: String
    var _limit = 100
}

/// The tour's counter for «Топ-выбор» (countTour in src/lib/featured.ts):
/// "view" when its page opens.
struct TrackTour: RpcFunction {
    static let name = "track_tour"
    typealias Answer = NoAnswer
    var p_tour_id: String
    var p_kind: String
}

// MARK: - 👍

/// 👍 of a tour (docs/top-picks.md): the total, the person's own mark, and
/// whether the tour is their own.
struct TourLike: Decodable, Equatable, Sendable {
    var likes: Int
    var liked: Bool
    var own: Bool

    enum CodingKeys: String, CodingKey { case likes, liked, own }

    init(likes: Int = 0, liked: Bool = false, own: Bool = false) {
        self.likes = likes
        self.liked = liked
        self.own = own
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        likes = c.integer(.likes) ?? 0
        liked = c.flag(.liked)
        own = c.flag(.own)
    }
}

struct TourLikeState: RpcFunction {
    static let name = "tour_like_state"
    typealias Answer = TourLike
    var p_tour_id: String
}

struct SetTourLike: RpcFunction {
    static let name = "set_tour_like"
    typealias Answer = TourLike
    var p_tour_id: String
    var p_on: Bool
}

// MARK: - Departures

/// A date of a group tour with its seats (docs/departures.md).
struct TourDeparture: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    /// yyyy-MM-dd
    let starts_on: String
    let seats_left: Int
    /// open — bookable; full — no seats (the waitlist); closed — the organizer closed it.
    let status: String
    /// The person waits for a seat on it.
    var waiting: Bool

    var isOpen: Bool { status == "open" }
    var isFull: Bool { status == "full" }

    enum CodingKeys: String, CodingKey { case id, starts_on, seats_left, status, waiting }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        starts_on = c.text(.starts_on) ?? ""
        seats_left = c.integer(.seats_left) ?? 0
        status = c.text(.status) ?? "closed"
        waiting = c.flag(.waiting)
    }

    init(id: String, starts_on: String, seats_left: Int, status: String = "open", waiting: Bool = false) {
        self.id = id
        self.starts_on = starts_on
        self.seats_left = seats_left
        self.status = status
        self.waiting = waiting
    }
}

struct TourDepartures: Decodable, Equatable, Sendable {
    /// «Другая дата»: a request for the traveller's own date.
    var allow_custom_date: Bool
    var departures: [TourDeparture]

    /// A tour without departures: a date of one's own, as before.
    static let none = TourDepartures(allow_custom_date: true, departures: [])

    enum CodingKeys: String, CodingKey { case allow_custom_date, departures }

    init(allow_custom_date: Bool, departures: [TourDeparture]) {
        self.allow_custom_date = allow_custom_date
        self.departures = departures
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        allow_custom_date = (try? c.decodeIfPresent(Bool.self, forKey: .allow_custom_date)) ?? true
        departures = c.list(.departures)
    }

    /// Booked only on its departures (departuresOnly on the site).
    var departuresOnly: Bool { !allow_custom_date }
    var hasOpen: Bool { departures.contains { $0.isOpen } }
}

/// The upcoming departures of a published group tour, for guests too.
struct GetTourDepartures: RpcFunction {
    static let name = "get_tour_departures"
    typealias Answer = TourDepartures?
    var p_tour_id: String
}

/// «Сообщить, если освободится» and back; answers whether the person waits now.
struct SetDepartureWaitlist: RpcFunction {
    static let name = "set_departure_waitlist"
    typealias Answer = Bool
    var p_departure_id: String
    var p_on: Bool
}

// MARK: - A booking request

/// «Отправить заявку» on a departure: the seat is held while the request is new.
struct BookDeparture: RpcFunction, Equatable {
    static let name = "book_departure"
    typealias Answer = String
    var p_departure_id: String
    var contact_name: String
    var contact_phone: String
    /// nil is sent as null: the function has no default for it.
    var contact_email: String?
    var participants_count: Int
    var comment: String?

    enum CodingKeys: String, CodingKey {
        case p_departure_id, contact_name, contact_phone, contact_email, participants_count, comment
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(p_departure_id, forKey: .p_departure_id)
        try c.encode(contact_name, forKey: .contact_name)
        try c.encode(contact_phone, forKey: .contact_phone)
        try c.encode(contact_email, forKey: .contact_email)
        try c.encode(participants_count, forKey: .participants_count)
        try c.encode(comment, forKey: .comment)
    }
}

/// A request for the traveller's own date.
struct CreateBooking: RpcFunction, Equatable {
    static let name = "create_booking"
    typealias Answer = String
    var tour_id: String
    var contact_name: String
    var contact_phone: String
    var contact_email: String?
    var desired_date: String
    var participants_count: Int
    var comment: String?

    enum CodingKeys: String, CodingKey {
        case tour_id, contact_name, contact_phone, contact_email, desired_date, participants_count, comment
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(tour_id, forKey: .tour_id)
        try c.encode(contact_name, forKey: .contact_name)
        try c.encode(contact_phone, forKey: .contact_phone)
        try c.encode(contact_email, forKey: .contact_email)
        try c.encode(desired_date, forKey: .desired_date)
        try c.encode(participants_count, forKey: .participants_count)
        try c.encode(comment, forKey: .comment)
    }
}

/// The booking keeps the traveller's language (profiles.preferred_language):
/// a request from a screen in another language saves that language first.
struct SetPreferredLanguage: RpcFunction {
    static let name = "set_preferred_language"
    typealias Answer = NoAnswer
    var p_lang: String
}

/// The only way a booking's status changes.
struct ToursChangeBookingStatus: RpcFunction {
    static let name = "change_booking_status"
    typealias Answer = NoAnswer
    var booking_id: String
    var new_status: String
    var reason: String?
}

/// The organizer's contacts of the person's accepted and completed bookings.
struct BookingContacts: Decodable, Hashable, Sendable {
    let booking_id: String
    let organizer_name: String?
    let phone: String?
    let telegram: String?
    let whatsapp: String?
}

struct MyBookingOrganizerContacts: RpcFunction {
    static let name = "my_booking_organizer_contacts"
    typealias Answer = [BookingContacts]
}

/// One of the person's own bookings (MyBooking in src/lib/booking.ts).
struct TouristBooking: Decodable, Identifiable, Hashable, Sendable {
    struct Tour: Decodable, Hashable, Sendable {
        struct Media: Decodable, Hashable, Sendable {
            let url: String
            let is_cover: Bool
            let sort_order: Int
        }

        let id: String
        let title: String
        let slug: String
        let price_kgs: Double
        let cover: String?

        enum CodingKeys: String, CodingKey { case id, title, slug, price_kgs, tour_media }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            title = c.text(.title) ?? ""
            slug = c.text(.slug) ?? ""
            price_kgs = c.number(.price_kgs) ?? 0
            // Cover first, then by its order (sortMedia on the site).
            let media = c.list(.tour_media, of: Media.self).sorted {
                $0.is_cover != $1.is_cover ? $0.is_cover : $0.sort_order < $1.sort_order
            }
            cover = media.first?.url
        }

        init(id: String, title: String, slug: String, price_kgs: Double, cover: String? = nil) {
            self.id = id
            self.title = title
            self.slug = slug
            self.price_kgs = price_kgs
            self.cover = cover
        }
    }

    let id: String
    /// new, accepted, rejected, completed, cancelled.
    var status: String
    /// yyyy-MM-dd
    let desired_date: String
    let participants_count: Int
    let comment: String?
    let cancel_reason: String?
    let created_at: String
    let status_changed_at: String?
    /// nil: the tour is gone.
    let tour: Tour?

    enum CodingKeys: String, CodingKey {
        case id, status, desired_date, participants_count, comment, cancel_reason, created_at, status_changed_at
        case tour = "tours"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        status = c.text(.status) ?? "new"
        desired_date = c.text(.desired_date) ?? ""
        participants_count = c.integer(.participants_count) ?? 1
        comment = c.text(.comment)
        cancel_reason = c.text(.cancel_reason)
        created_at = c.text(.created_at) ?? ""
        status_changed_at = c.text(.status_changed_at)
        tour = try? c.decodeIfPresent(Tour.self, forKey: .tour)
    }

    init(
        id: String,
        status: String,
        desired_date: String,
        participants_count: Int = 1,
        cancel_reason: String? = nil,
        tour: Tour? = nil
    ) {
        self.id = id
        self.status = status
        self.desired_date = desired_date
        self.participants_count = participants_count
        comment = nil
        self.cancel_reason = cancel_reason
        created_at = ""
        status_changed_at = nil
        self.tour = tour
    }
}

enum BookingReads {
    private static let columns =
        "id, status, desired_date, participants_count, comment, cancel_reason, created_at, status_changed_at, "
        + "tours(id, title, slug, price_kgs, tour_media(url, is_cover, sort_order))"

    /// The person's own bookings, newest first (useMyBookings): the database
    /// shows a person only their own.
    static func mine(userID: String) async throws -> [TouristBooking] {
        try await Backend.client
            .from("bookings")
            .select(columns)
            .eq("tourist_id", value: userID)
            .order("created_at", ascending: false)
            .execute()
            .value
    }

    /// The person's pending («new») request for a tour, if any (useMyOpenBooking).
    static func open(tourID: String, userID: String) async throws -> String? {
        struct Row: Decodable { let id: String }
        let rows: [Row] = try await Backend.client
            .from("bookings")
            .select("id")
            .eq("tour_id", value: tourID)
            .eq("tourist_id", value: userID)
            .eq("status", value: "new")
            .limit(1)
            .execute()
            .value
        return rows.first?.id
    }
}

/// What the booking form is filled with and what decides who may book
/// (fetchProfile in src/lib/auth.tsx): the person's own row.
struct BookerProfile: Decodable, Equatable, Sendable {
    let name: String?
    let phone: String?
    let first_name: String?
    let last_name: String?
    let username: String?
    let avatar_url: String?

    /// «Сначала расскажите о себе» (isProfileComplete on the site).
    var isComplete: Bool {
        [first_name, last_name, username, avatar_url].allSatisfy { !($0 ?? "").isEmpty }
    }

    static func read(userID: String) async throws -> BookerProfile {
        try await Backend.client
            .from("profiles")
            .select("name, phone, first_name, last_name, username, avatar_url")
            .eq("id", value: userID)
            .single()
            .execute()
            .value
    }
}

/// The id of the person's organizer profile, or null (current_organizer_id):
/// nobody books their own tour.
struct MyOrganizerID: RpcFunction {
    static let name = "current_organizer_id"
    typealias Answer = String?
}

// MARK: - Errors

enum ToursFailure {
    /// A database error starts with a stable code («departure_full: На этот
    /// выезд мест больше нет», docs/i18n.md «Коды ошибок»), and carries a
    /// machine-readable hint: the words to show are found by either.
    static func codes(_ error: Error) -> [String] {
        guard let failure = error as? PostgrestError else { return [] }
        var out: [String] = []
        if let colon = failure.message.firstIndex(of: ":") {
            let head = String(failure.message[..<colon])
            if !head.isEmpty, head.allSatisfy({ $0.isLowercase || $0.isNumber || $0 == "_" }) { out.append(head) }
        }
        if let hint = failure.hint, !hint.isEmpty { out.append(hint) }
        return out
    }
}
