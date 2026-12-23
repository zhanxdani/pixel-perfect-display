import Foundation

/// One block of an article's text (docs/hike-guides.md, «Формат текста»).
/// Kept and read in the server's own JSON: `{"type": "steps", "items": […]}`.
enum HikeBlock: Codable, Equatable, Sendable {
    case heading(String)
    case paragraph(String)
    case steps([String])
    case list([String])
    case warning(String)

    private enum CodingKeys: String, CodingKey { case type, text, items }

    struct UnknownType: Error {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let type = try c.decode(String.self, forKey: .type)
        switch type {
        case "heading": self = .heading(try c.decode(String.self, forKey: .text))
        case "paragraph": self = .paragraph(try c.decode(String.self, forKey: .text))
        case "warning": self = .warning(try c.decode(String.self, forKey: .text))
        case "steps": self = .steps(try c.decode([String].self, forKey: .items))
        case "list": self = .list(try c.decode([String].self, forKey: .items))
        default: throw UnknownType()
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .heading(let text):
            try c.encode("heading", forKey: .type)
            try c.encode(text, forKey: .text)
        case .paragraph(let text):
            try c.encode("paragraph", forKey: .type)
            try c.encode(text, forKey: .text)
        case .warning(let text):
            try c.encode("warning", forKey: .type)
            try c.encode(text, forKey: .text)
        case .steps(let items):
            try c.encode("steps", forKey: .type)
            try c.encode(items, forKey: .items)
        case .list(let items):
            try c.encode("list", forKey: .type)
            try c.encode(items, forKey: .items)
        }
    }

    /// Everything a person can read in the block, for the search.
    var plainText: String {
        switch self {
        case .heading(let text), .paragraph(let text), .warning(let text): text
        case .steps(let items), .list(let items): items.joined(separator: "\n")
        }
    }
}

/// A published article as `get_hike_guides` gives it, and as the phone keeps it.
struct HikeGuide: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var slug: String
    /// clothing, gear, safety, health or tips; a later version of the site may add more.
    var category: String
    var sortOrder: Int
    var coverURL: String?
    var title: String
    var summary: String?
    var body: [HikeBlock]
    /// The language of the title and the text: "ru" when there is no translation.
    var lang: String
    var reviewedBy: String?
    var updatedAt: String

    private enum CodingKeys: String, CodingKey {
        case id, slug, category, title, summary, body, lang
        case sortOrder = "sort_order", coverURL = "cover_url", reviewedBy = "reviewed_by", updatedAt = "updated_at"
    }

    /// A block of a kind this version does not know is left out, not an error
    /// (docs/hike-guides.md, «Правило для приложения»).
    private struct Loose: Decodable {
        let block: HikeBlock?
        init(from decoder: Decoder) throws { block = try? HikeBlock(from: decoder) }
    }

    init(
        id: String, slug: String, category: String, sortOrder: Int = 1, coverURL: String? = nil, title: String,
        summary: String? = nil, body: [HikeBlock] = [], lang: String = "ru", reviewedBy: String? = nil,
        updatedAt: String = ""
    ) {
        self.id = id
        self.slug = slug
        self.category = category
        self.sortOrder = sortOrder
        self.coverURL = coverURL
        self.title = title
        self.summary = summary
        self.body = body
        self.lang = lang
        self.reviewedBy = reviewedBy
        self.updatedAt = updatedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        slug = (try? c.decode(String.self, forKey: .slug)) ?? ""
        category = (try? c.decode(String.self, forKey: .category)) ?? "tips"
        sortOrder = (try? c.decode(Int.self, forKey: .sortOrder)) ?? 0
        coverURL = HikeGuide.text(try? c.decodeIfPresent(String.self, forKey: .coverURL))
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        summary = HikeGuide.text(try? c.decodeIfPresent(String.self, forKey: .summary))
        body = ((try? c.decode([Loose].self, forKey: .body)) ?? []).compactMap(\.block)
        lang = (try? c.decode(String.self, forKey: .lang)) ?? "ru"
        reviewedBy = HikeGuide.text(try? c.decodeIfPresent(String.self, forKey: .reviewedBy))
        updatedAt = (try? c.decode(String.self, forKey: .updatedAt)) ?? ""
    }

    private static func text(_ value: String??) -> String? {
        guard let text = value.flatMap({ $0 })?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
            return nil
        }
        return text
    }

    /// Safety articles carry the emergency block.
    var isSafety: Bool { category == "safety" }
}

/// The answer of `get_hike_guides`.
struct HikeGuidesAnswer: Decodable, Equatable, Sendable {
    /// Passed back as `p_since` next time, exactly as it came.
    var version: String
    var lang: String
    /// The published articles changed after `p_since`; all of them when it was null.
    var guides: [HikeGuide]
    /// The ids of every article published now.
    var ids: [String]

    private enum CodingKeys: String, CodingKey { case version, lang, guides, ids }

    init(version: String, lang: String, guides: [HikeGuide], ids: [String]) {
        self.version = version
        self.lang = lang
        self.guides = guides
        self.ids = ids
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        version = try c.decode(String.self, forKey: .version)
        lang = (try? c.decode(String.self, forKey: .lang)) ?? "ru"
        guides = try c.decode([HikeGuide].self, forKey: .guides)
        ids = try c.decode([String].self, forKey: .ids)
    }
}

/// Published articles in a language, for everyone (docs/hike-guides.md).
struct GetHikeGuides: RpcFunction {
    static let name = "get_hike_guides"
    typealias Answer = HikeGuidesAnswer
    var p_lang: String
    /// nil — every published article.
    var p_since: String?
}

/// What the phone remembers about its copy of the articles.
struct HikeGuidesState: Codable, Equatable, Sendable {
    /// The language the kept articles were asked in.
    var language: String?
    /// The server's version of the kept copy.
    var version: String?
    /// The last answer of any kind.
    var syncedAt: Date?
    /// The last answer to a request for everything.
    var fullAt: Date?
    /// The server has no such function yet: nothing is said of articles.
    var missingOnServer = false

    /// The phone has never been online with this tab open.
    var neverLoaded: Bool { syncedAt == nil && !missingOnServer }
}

/// The rules of keeping the articles in step with the server
/// (docs/ios-native-plan.md, «Раздел „В походе“»). No network and no store
/// here, so the tests run them as they are.
enum HikeGuidesRules {
    /// Why the tab asks the server.
    enum Trigger: Equatable {
        /// The tab appeared, the app came to the front, or the network came back.
        case automatic
        /// The person pulled the page down.
        case pull
    }

    /// Automatic checks are not made more often than this.
    static let checkEvery: TimeInterval = 15 * 60
    /// Everything is asked for again this often: two changes written in one
    /// moment would otherwise be missed (docs/hike-guides.md).
    static let fullEvery: TimeInterval = 3 * 24 * 3600
    /// A copy older than this is marked «могло устареть».
    static let staleAfter: TimeInterval = 7 * 24 * 3600

    /// Whether to ask the server now.
    static func isDue(_ state: HikeGuidesState, language: String, trigger: Trigger, now: Date) -> Bool {
        if trigger == .pull { return true }
        guard state.language == language, let last = state.syncedAt else { return true }
        return now.timeIntervalSince(last) >= checkEvery || now < last
    }

    /// `p_since` of the request: nil asks for everything.
    static func since(_ state: HikeGuidesState, language: String, trigger: Trigger, now: Date) -> String? {
        guard trigger != .pull, state.language == language, let version = state.version, let full = state.fullAt,
              now >= full, now.timeIntervalSince(full) < fullEvery else { return nil }
        return version
    }

    /// What an answer changes in the kept copy: the articles to write over
    /// their old selves and the ids to remove (hidden or deleted on the site).
    static func changes(stored: [String], answer: HikeGuidesAnswer) -> (write: [HikeGuide], remove: [String]) {
        let published = Set(answer.ids)
        // An article that came and is not in `ids` was hidden in the same moment.
        let write = answer.guides.filter { published.contains($0.id) }
        return (write, stored.filter { !published.contains($0) })
    }

    /// The state after an answer.
    static func after(_ answer: HikeGuidesAnswer, language: String, wasFull: Bool, state: HikeGuidesState, now: Date) -> HikeGuidesState {
        HikeGuidesState(
            language: language, version: answer.version, syncedAt: now,
            fullAt: wasFull ? now : state.fullAt, missingOnServer: false
        )
    }

    static func isStale(_ state: HikeGuidesState, now: Date) -> Bool {
        guard let last = state.syncedAt else { return false }
        return now.timeIntervalSince(last) > staleAfter
    }

    // MARK: Showing

    /// The site's order of the sections; a section this version does not know comes last.
    static let categories = ["clothing", "gear", "safety", "health", "tips"]

    static func sorted(_ guides: [HikeGuide]) -> [HikeGuide] {
        func place(_ category: String) -> Int { categories.firstIndex(of: category) ?? categories.count }
        return guides.sorted {
            if place($0.category) != place($1.category) { return place($0.category) < place($1.category) }
            if $0.category != $1.category { return $0.category < $1.category }
            if $0.sortOrder != $1.sortOrder { return $0.sortOrder < $1.sortOrder }
            return $0.id < $1.id
        }
    }

    /// The articles by section, in the site's order.
    static func grouped(_ guides: [HikeGuide]) -> [(category: String, guides: [HikeGuide])] {
        var groups: [(category: String, guides: [HikeGuide])] = []
        for guide in sorted(guides) {
            if groups.last?.category == guide.category {
                groups[groups.count - 1].guides.append(guide)
            } else {
                groups.append((guide.category, [guide]))
            }
        }
        return groups
    }

    /// The search inside the articles: every word of the query must be in the
    /// title, the summary or the text. Case, «ё» and accents do not matter.
    static func search(_ guides: [HikeGuide], query: String) -> [HikeGuide] {
        let words = fold(query).split(whereSeparator: { $0.isWhitespace }).map(String.init)
        guard !words.isEmpty else { return guides }
        return guides.filter { guide in
            let text = fold(([guide.title, guide.summary ?? ""] + guide.body.map(\.plainText)).joined(separator: "\n"))
            return words.allSatisfy { text.contains($0) }
        }
    }

    static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "ru_RU"))
            .replacingOccurrences(of: "ё", with: "е")
    }
}
