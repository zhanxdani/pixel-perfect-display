import Foundation
import Observation

/// The catalogue of tours: what is loaded, what the search leaves of it and
/// how much of that is on the screen.
///
/// Like the site (docs/catalog.md), the whole list of public tours comes at
/// once from `get_tour_cards` and is narrowed on the phone. A text in Russian
/// is looked for on the phone too; in English and Kyrgyz `search_tours` finds
/// the tours, because it knows the translations' word forms.
@MainActor
@Observable
final class CatalogModel {
    enum Phase: Equatable {
        case loading, ready
        case failed(offline: Bool)
    }

    /// Cards added to the screen at a time.
    static let pageSize = 12

    let language: String
    private(set) var phase: Phase = .loading
    private(set) var tours: [CatalogTour] = []
    private(set) var categories: [CatalogRef] = []
    private(set) var regions: [CatalogRef] = []
    private(set) var search = CatalogSearch()
    /// The answer of `search_tours` for `rankedQuery`: tour id → its place.
    private(set) var rank: [String: Int]?
    private(set) var rankedQuery = ""
    /// How many cards are on the screen.
    private(set) var shown = CatalogModel.pageSize

    @ObservationIgnored private var searchTask: Task<Void, Never>?
    @ObservationIgnored private let fetchCards: (String) async throws -> [CatalogTour]
    @ObservationIgnored private let fetchRank: (String, String) async throws -> [String]

    init(
        language: String = ToursFormat.language,
        fetchCards: @escaping (String) async throws -> [CatalogTour] = { try await rpc(GetTourCards(p_lang: $0)) },
        fetchRank: @escaping (String, String) async throws -> [String] = { query, language in
            try await rpc(SearchTours(p_query: query, p_lang: language)).map(\.id)
        }
    ) {
        self.language = language
        self.fetchCards = fetchCards
        self.fetchRank = fetchRank
    }

    /// For previews and tests: a loaded catalogue.
    convenience init(language: String = "ru", tours: [CatalogTour], categories: [CatalogRef] = [], regions: [CatalogRef] = []) {
        self.init(language: language, fetchCards: { _ in tours }, fetchRank: { _, _ in [] })
        self.tours = Catalog.newestFirst(tours)
        self.categories = categories
        self.regions = regions
        phase = .ready
    }

    // MARK: Loading

    func load(force: Bool = false) async {
        if phase == .ready, !force { return }
        if tours.isEmpty { phase = .loading }
        do {
            async let types = try? await CatalogReference.categories()
            async let places = try? await CatalogReference.regions()
            let cards = try await fetchCards(language)
            tours = Catalog.newestFirst(cards)
            if let types = await types { categories = types }
            if let places = await places { regions = places }
            phase = .ready
        } catch {
            // A refresh that failed keeps what is on the screen.
            if tours.isEmpty { phase = .failed(offline: RpcFailure.isOffline(error)) }
        }
    }

    // MARK: The search

    /// The text is looked for by the database (English, Kyrgyz), not on the phone.
    var usesServerSearch: Bool { language != "ru" }

    /// True while the database's answer for the typed text has not come.
    var isSearching: Bool { usesServerSearch && !search.query.isEmpty && rankedQuery != search.query }

    func set(_ next: CatalogSearch) {
        guard next != search else { return }
        let textChanged = next.query != search.query
        search = next
        shown = Self.pageSize
        if textChanged, usesServerSearch { askRank() }
    }

    func update(_ change: (inout CatalogSearch) -> Void) {
        var next = search
        change(&next)
        set(next)
    }

    private func askRank() {
        searchTask?.cancel()
        let query = search.query
        guard !query.isEmpty else {
            rank = nil
            rankedQuery = ""
            return
        }
        searchTask = Task { [weak self] in
            // The person is still typing.
            try? await Task.sleep(for: .milliseconds(350))
            guard let self, !Task.isCancelled else { return }
            let ids = (try? await self.fetchRank(query, self.language)) ?? []
            guard !Task.isCancelled, self.search.query == query else { return }
            self.rank = Dictionary(ids.enumerated().map { ($0.element, $0.offset) }, uniquingKeysWith: { first, _ in first })
            self.rankedQuery = query
        }
    }

    // MARK: What the screen shows

    /// The tours the filters choose from: all of them, or the ones the
    /// database found for the text.
    private var pool: [CatalogTour] {
        guard usesServerSearch, !search.query.isEmpty else { return tours }
        guard let rank, rankedQuery == search.query else { return [] }
        return tours.filter { rank[$0.id] != nil }
    }

    /// The search the phone applies: without the text when the database has
    /// already applied it.
    private var applied: CatalogSearch { usesServerSearch ? search.without(.q) : search }

    /// Every tour that matches, in the chosen order.
    var found: [CatalogTour] {
        Catalog.visible(pool, search: applied, rank: usesServerSearch && !search.query.isEmpty ? rank : nil)
    }

    var visible: [CatalogTour] { Array(found.prefix(shown)) }
    var hasMore: Bool { found.count > shown }
    var facets: CatalogFacets { CatalogFacets(tours: pool, search: applied) }

    /// The tour types that have tours, in their order: the chips.
    var chips: [CatalogRef] {
        let counts = CatalogFacets(tours: tours, search: CatalogSearch()).allByCategory
        return categories.filter { (counts[$0.id] ?? 0) > 0 }
    }

    /// The regions that have tours.
    var regionChoices: [CatalogRef] {
        let used = Set(tours.flatMap(\.region_ids))
        return regions.filter { used.contains($0.id) }
    }

    func showMore() {
        if hasMore { shown += Self.pageSize }
    }

    func name(ofCategory id: String) -> String { categories.first { $0.id == id }?.name(in: language) ?? "" }
    func name(ofRegion id: String) -> String { regions.first { $0.id == id }?.name(in: language) ?? "" }

    /// The words on the chip of a filter that is on («Убрать фильтр …»).
    func label(of filter: CatalogFilter) -> String {
        switch filter {
        case .q:
            return "«\(search.query)»"
        case .region:
            return search.regions.map(name(ofRegion:)).filter { !$0.isEmpty }.joined(separator: ", ")
        case .category:
            return search.category.map(name(ofCategory:)) ?? ""
        case .duration:
            if let choice = search.duration { return ToursText.string("catalog.durationChips.\(choice.rawValue)") }
            if let min = search.minHours { return ToursText.string("catalog.hoursFrom", ["n": String(min)]) }
            return ToursText.string("catalog.hoursTo", ["n": String(search.maxHours ?? 0)])
        case .price:
            let from = search.priceMin.map { ToursFormat.number($0) }
            let to = search.priceMax.map { ToursFormat.number($0) }
            if let from, let to { return ToursText.string("catalog.priceChipRange", ["from": from, "to": to]) }
            if let from { return ToursText.string("catalog.priceChipFrom", ["from": from]) }
            return ToursText.string("catalog.priceChipTo", ["to": to ?? ""])
        case .format:
            return ToursText.string(search.format == "individual" ? "catalog.individual" : "catalog.group")
        case .rating:
            return ToursText.string("catalog.ratingChip", ["n": ToursFormat.rating(search.minRating ?? 0)])
        case .reviews:
            if (search.minReviews ?? 0) <= 1 { return ToursText.string("catalog.withReviews") }
            return ToursText.string("catalog.reviewsChip", ["n": String(search.minReviews ?? 0)])
        }
    }
}
