import Foundation

/// The order of the catalogue. Without a choice: newest first, as loaded.
enum CatalogSort: String, CaseIterable, Identifiable {
    case new, priceAsc = "price_asc", priceDesc = "price_desc", rating

    var id: String { rawValue }

    /// A key of Tours.strings.
    var titleKey: String {
        switch self {
        case .new: "catalog.sortNew"
        case .priceAsc: "catalog.sortPriceAsc"
        case .priceDesc: "catalog.sortPriceDesc"
        case .rating: "catalog.sortRating"
        }
    }
}

/// The duration choices of the filters: each is a pair of hours (DURATIONS in
/// src/lib/catalog.ts).
enum CatalogDuration: String, CaseIterable, Identifiable {
    case short, day, days, long

    var id: String { rawValue }

    var hours: (min: Int?, max: Int?) {
        switch self {
        case .short: (nil, 4)
        case .day: (nil, 24)
        case .days: (25, 72)
        case .long: (73, nil)
        }
    }
}

/// The filters of the catalogue, each of them one or a few values of the search.
enum CatalogFilter: String, CaseIterable, Identifiable {
    case q, region, category, duration, price, format, rating, reviews

    var id: String { rawValue }
}

/// What the catalogue is narrowed by: the app's twin of the site's /tours?…
/// parameters (docs/catalog.md, «Параметры адреса»; CatalogSearch in
/// src/lib/catalog.ts). The filters of trips abroad (continent, country, city,
/// activity, flight, meals) and the order «Популярные» are not here yet.
struct CatalogSearch: Equatable {
    /// As typed in the search field.
    var q = ""
    /// Region ids: any of them.
    var regions: [String] = []
    /// A tour type's id.
    var category: String?
    var minHours: Int?
    var maxHours: Int?
    /// Price per person from / up to, in som.
    var priceMin: Int?
    var priceMax: Int?
    /// "group" or "individual".
    var format: String?
    /// Average rating from this value; tours without reviews are left out.
    var minRating: Double?
    /// At least this many reviews.
    var minReviews: Int?
    var sort: CatalogSort = .new

    var query: String { q.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// The duration choice the search matches exactly, or nil.
    var duration: CatalogDuration? {
        get { CatalogDuration.allCases.first { $0.hours.min == minHours && $0.hours.max == maxHours } }
        set {
            minHours = newValue?.hours.min
            maxHours = newValue?.hours.max
        }
    }

    func uses(_ filter: CatalogFilter) -> Bool {
        switch filter {
        case .q: !query.isEmpty
        case .region: !regions.isEmpty
        case .category: category != nil
        case .duration: minHours != nil || maxHours != nil
        case .price: priceMin != nil || priceMax != nil
        case .format: format != nil
        case .rating: minRating != nil
        case .reviews: minReviews != nil
        }
    }

    /// The filters in use, in the order the screen shows them.
    var active: [CatalogFilter] { CatalogFilter.allCases.filter(uses) }

    /// How many filters are on, the search text aside: the number on «Фильтры».
    var filterCount: Int { active.filter { $0 != .q }.count }

    mutating func remove(_ filter: CatalogFilter) {
        switch filter {
        case .q: q = ""
        case .region: regions = []
        case .category: category = nil
        case .duration: minHours = nil; maxHours = nil
        case .price: priceMin = nil; priceMax = nil
        case .format: format = nil
        case .rating: minRating = nil
        case .reviews: minReviews = nil
        }
    }

    func without(_ filter: CatalogFilter) -> CatalogSearch {
        var copy = self
        copy.remove(filter)
        return copy
    }

    /// «Сбросить всё»: every filter off; the search text and the order stay.
    mutating func clearFilters() {
        for filter in CatalogFilter.allCases where filter != .q { remove(filter) }
    }

    mutating func toggle(region id: String) {
        if let index = regions.firstIndex(of: id) { regions.remove(at: index) } else { regions.append(id) }
    }

    // MARK: Matching

    /// Whether a tour passes the filters: all of them, or all but `except`
    /// (tourMatches on the site).
    func matches(_ tour: CatalogTour, except: CatalogFilter? = nil) -> Bool {
        func on(_ filter: CatalogFilter) -> Bool { filter != except }

        if on(.region), !regions.isEmpty, !tour.region_ids.contains(where: { regions.contains($0) }) { return false }
        if on(.category), let category, !tour.category_ids.contains(category) { return false }
        if on(.duration) {
            if let minHours, !(tour.duration_hours.map { $0 >= minHours } ?? false) { return false }
            if let maxHours, !(tour.duration_hours.map { $0 <= maxHours } ?? false) { return false }
        }
        if on(.price) {
            if let priceMin, tour.price_kgs < Double(priceMin) { return false }
            if let priceMax, tour.price_kgs > Double(priceMax) { return false }
        }
        if on(.format), let format, tour.format != format { return false }
        if on(.rating), let minRating, !(tour.total_reviews > 0 && tour.average_rating >= minRating) { return false }
        if on(.reviews), let minReviews, tour.total_reviews < minReviews { return false }
        if on(.q), !query.isEmpty, !Self.text(of: tour, contains: query) { return false }
        return true
    }

    /// The text search of the Russian catalogue: the title, the short
    /// description, the places and, for a trip abroad, its countries, cities
    /// and activities.
    static func text(of tour: CatalogTour, contains query: String) -> Bool {
        let needle = fold(query)
        func has(_ value: String?) -> Bool { value.map { fold($0).contains(needle) } ?? false }
        if has(tour.title) || has(tour.short_description) || tour.location_names.contains(where: has) { return true }
        guard let world = tour.world else { return false }
        return world.stops.contains { has($0.country_name) || has($0.city_name) } || world.activities.contains { has($0.name) }
    }

    /// Lower case without accents: «ё» as «е», «Й» as «и» on both sides.
    static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "ru_RU"))
    }
}

/// Counts for the filters (catalogFacets on the site): how many tours each
/// tour type and each region would show with the other filters as they are.
struct CatalogFacets: Equatable {
    /// Tours passing every filter.
    var total = 0
    /// Tours of the whole catalogue of each type: a type without any has no chip.
    var allByCategory: [String: Int] = [:]
    var byCategory: [String: Int] = [:]
    var byRegion: [String: Int] = [:]

    init() {}

    init(tours: [CatalogTour], search: CatalogSearch) {
        for tour in tours {
            for id in tour.category_ids { allByCategory[id, default: 0] += 1 }
            if search.matches(tour, except: .category) {
                for id in tour.category_ids { byCategory[id, default: 0] += 1 }
            }
            if search.matches(tour, except: .region) {
                for id in Set(tour.region_ids) { byRegion[id, default: 0] += 1 }
            }
            if search.matches(tour) { total += 1 }
        }
    }
}

enum Catalog {
    /// The tours matching the search, in its order (filterCatalogTours).
    /// `tours` come newest first; `rank` — the order of a server search
    /// (search_tours), best first, used unless another order is chosen.
    static func visible(_ tours: [CatalogTour], search: CatalogSearch, rank: [String: Int]? = nil) -> [CatalogTour] {
        let found = tours.filter { search.matches($0) }
        switch search.sort {
        case .priceAsc:
            return found.stableSorted { $0.price_kgs < $1.price_kgs }
        case .priceDesc:
            return found.stableSorted { $0.price_kgs > $1.price_kgs }
        case .rating:
            return found.stableSorted {
                if $0.average_rating != $1.average_rating { return $0.average_rating > $1.average_rating }
                if $0.total_reviews != $1.total_reviews { return $0.total_reviews > $1.total_reviews }
                return ($0.published_at ?? "") > ($1.published_at ?? "")
            }
        case .new:
            guard let rank else { return found }
            return found.stableSorted { (rank[$0.id] ?? .max) < (rank[$1.id] ?? .max) }
        }
    }

    /// Newest first, as the site asks get_tour_cards for them; tours without a
    /// date of publication go last.
    static func newestFirst(_ tours: [CatalogTour]) -> [CatalogTour] {
        tours.stableSorted {
            switch ($0.published_at, $1.published_at) {
            case let (a?, b?): a > b
            case (_?, nil): true
            default: false
            }
        }
    }

    /// The cheapest and the dearest tour: the hint inside the price fields.
    static func priceRange(_ tours: [CatalogTour]) -> (min: Double, max: Double)? {
        guard let min = tours.map(\.price_kgs).min(), let max = tours.map(\.price_kgs).max() else { return nil }
        return (min, max)
    }
}

private extension Array {
    /// Equal elements keep their order, as JavaScript's sort does on the site.
    func stableSorted(by areInIncreasingOrder: (Element, Element) -> Bool) -> [Element] {
        enumerated()
            .sorted { a, b in
                if areInIncreasingOrder(a.element, b.element) { return true }
                if areInIncreasingOrder(b.element, a.element) { return false }
                return a.offset < b.offset
            }
            .map(\.element)
    }
}
