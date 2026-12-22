import Foundation
import Observation

/// The four kinds of traveller (docs/quiz.md, src/lib/quiz.ts), in the site's order.
enum Traveller: String, CaseIterable, Codable, Identifiable, Sendable {
    case nomad, peak, lake, culture

    var id: String { rawValue }

    var emoji: String {
        switch self {
        case .nomad: "🐎"
        case .peak: "🏔"
        case .lake: "🌊"
        case .culture: "🏺"
        }
    }

    /// The land on the kind's cards.
    var place: MountainPlace {
        switch self {
        case .nomad: .jailoo
        case .peak: .summit
        case .lake: .lake
        case .culture: .silkRoad
        }
    }

    /// The catalogue's kinds of tour for this traveller, the best first
    /// (TRAVELLER_CATEGORIES).
    var categories: [String] {
        switch self {
        case .nomad: ["horseback-tours", "horse-tours", "type-nomad-home"]
        case .peak: ["hiking", "mountain-tours"]
        case .lake: ["lakes"]
        case .culture: ["excursions"]
        }
    }

    var name: String { QuizText.s("type.\(rawValue).name") }
}

enum QuizRules {
    /// The order of the answers, per question (ANSWER_ORDER).
    static let order: [[Traveller]] = [
        [.nomad, .peak, .lake, .culture],
        [.peak, .culture, .nomad, .lake],
        [.lake, .nomad, .culture, .peak],
        [.culture, .lake, .peak, .nomad],
        [.nomad, .culture, .peak, .lake],
    ]

    /// The traveller the answers point to most; a tie goes to the earlier kind.
    static func traveller(of answers: [Traveller]) -> Traveller {
        Traveller.allCases.reduce(.nomad) { best, kind in
            answers.count { $0 == kind } > answers.count { $0 == best } ? kind : best
        }
    }

    /// The hour on the cards of a question: the morning of the first one, the
    /// supper of the fourth, the way home at dusk. The sun of these hours stands
    /// below the words or beside them.
    static func hour(ofQuestion step: Int) -> Double { [7.2, 8.4, 15.8, 18.9, 20.4][min(max(step, 0), 4)] }

    static func emoji(question step: Int, _ answer: Traveller) -> String {
        let rows: [[Traveller: String]] = [
            [.nomad: "🫖", .peak: "🌄", .lake: "🍳", .culture: "🧺"],
            [.nomad: "🧣", .peak: "🥾", .lake: "📖", .culture: "📷"],
            [.nomad: "🐎", .peak: "👣", .lake: "🚲", .culture: "🚙"],
            [.nomad: "🥘", .peak: "🔥", .lake: "🐟", .culture: "🍜"],
            [.nomad: "🧶", .peak: "🏔", .lake: "☀️", .culture: "📜"],
        ]
        return rows[min(max(step, 0), 4)][answer] ?? answer.emoji
    }

    /// The kind of tour to offer: the first of the traveller's that has tours.
    /// The site takes the first it knows; here an empty list would be the answer.
    static func category(for kind: Traveller, categories: [CatalogRef], tours: [CatalogTour]) -> CatalogRef? {
        let used = Set(tours.flatMap(\.category_ids))
        return kind.categories.lazy
            .compactMap { slug in categories.first { $0.slug == slug } }
            .first { used.contains($0.id) }
    }

    /// What a person sends along with the picture.
    static func shareText(_ kind: Traveller) -> String {
        QuizText.s("shareText", ["type": kind.name]) + " " + AppConfig.siteURL(path: "/quiz").absoluteString
    }
}

/// One go at the quiz: what has been answered and the cards of the question.
struct QuizGame: Equatable {
    private(set) var answers: [Traveller] = []
    /// The cards that are left to look at, the top one first. A card put aside
    /// goes under the others: one of the four is always the answer.
    private(set) var deck: [Traveller] = QuizRules.order[0]

    var step: Int { answers.count }
    var isOver: Bool { answers.count == QuizRules.order.count }
    var result: Traveller? { isOver ? QuizRules.traveller(of: answers) : nil }
    /// Which of the question's answers is on top, from 0.
    var position: Int {
        guard !isOver, let top = deck.first else { return 0 }
        return QuizRules.order[step].firstIndex(of: top) ?? 0
    }

    mutating func putAside() {
        guard !isOver else { return }
        deck.append(deck.removeFirst())
    }

    mutating func answer(_ answer: Traveller) {
        guard !isOver else { return }
        answers.append(answer)
        deck = isOver ? [] : QuizRules.order[step]
    }

    /// The question before, with the answer given to it on top.
    mutating func back() {
        guard let last = answers.popLast() else { return }
        let cards = QuizRules.order[step]
        let place = cards.firstIndex(of: last) ?? 0
        deck = Array(cards[place...] + cards[..<place])
    }
}

/// The kind of traveller this phone's person turned out to be: «Туры» shows it.
/// Nothing of it leaves the phone.
@MainActor
@Observable
final class QuizMemory {
    static let shared = QuizMemory()

    private static let key = "quiz.traveller"
    @ObservationIgnored private let store: UserDefaults

    private(set) var traveller: Traveller?

    init(store: UserDefaults = .standard) {
        self.store = store
        traveller = store.string(forKey: Self.key).flatMap(Traveller.init(rawValue:))
    }

    func keep(_ kind: Traveller) {
        traveller = kind
        store.set(kind.rawValue, forKey: Self.key)
    }
}

/// The words of the quiz: the site's own (`quiz` in src/i18n), and a few of the app's.
enum QuizText {
    static let table = "Quiz"

    static func s(_ key: String, _ values: [String: String] = [:]) -> String {
        values.reduce(Bundle.main.localizedString(forKey: key, value: nil, table: table)) {
            $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value)
        }
    }

    static func question(_ step: Int) -> String { s("q\(step + 1)") }
    static func answer(_ step: Int, _ kind: Traveller) -> String { s("q\(step + 1).\(kind.rawValue)") }
}
