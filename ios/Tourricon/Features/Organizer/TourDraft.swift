import Foundation

// The tour's form and its rules, as the site has them (src/lib/tours.ts,
// tourQuality.ts, season.ts, contactLinks.ts, components/tours/TourEditor.tsx,
// docs/tour-wizard.md). Nothing here talks to the network: the rules are
// plain functions, tested in TourEditorRulesTests.

/// A day of the program.
struct TourDay: Codable, Equatable, Hashable, Sendable {
    var title = ""
    var description = ""

    var isEmpty: Bool { title.trimmed.isEmpty && description.trimmed.isEmpty }
}

/// The form: every field as the person typed it (numbers are strings, lists
/// are one item per line), in the site's own names (TourDraft).
struct TourDraft: Codable, Equatable, Sendable {
    enum Format: String, Codable, Sendable, CaseIterable { case group, individual }
    enum Difficulty: String, Codable, Sendable, CaseIterable { case easy, medium, hard }

    var title = ""
    var short_description = ""
    var description = ""
    var format: Format = .group
    var start_point = ""
    var end_point = ""
    var duration_hours = ""
    var min_participants = ""
    var max_participants = ""
    var price_kgs = ""
    var difficulty: Difficulty = .easy
    var min_age = ""
    var requirements = ""
    var included = ""
    var not_included = ""
    var what_to_bring = ""
    var days: [TourDay] = [TourDay()]
    var photos: [String] = []
    var category_ids: [String] = []
    var location_ids: [String] = []
    var season_months: [Int] = []

    var hasProgram: Bool { days.contains { !$0.isEmpty } }
    /// Longer than a day: the program by days is shown and expected.
    var isMultiDay: Bool { (Double(duration_hours) ?? 0) > 24 }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

// MARK: - Steps and modes

/// The steps of the form (WizardStep on the site).
enum EditorStep: String, Codable, CaseIterable, Sendable, Identifiable {
    case start, main, photos, price, program, contact

    var id: String { rawValue }
}

/// How the form is shown (docs/tour-wizard.md, «Три вида редактора»). The
/// third one, a moderator's whole form, is the site's page.
enum EditorMode: Equatable, Sendable {
    /// A new tour and a draft: step by step, «Назад» and «Далее».
    case wizard
    /// A tour that went to moderation: the same parts as tabs, without «Старт».
    case tabs

    static func of(saved: Bool, status: TourStatus) -> EditorMode {
        !saved || status == .draft ? .wizard : .tabs
    }

    var steps: [EditorStep] {
        self == .wizard ? EditorStep.allCases : EditorStep.allCases.filter { $0 != .start }
    }
}

// MARK: - Checks

/// The fields the form checks, in the order the site reports them.
enum TourField: String, CaseIterable, Sendable {
    case title, price_kgs, duration_hours, min_participants, max_participants, min_age, category_ids
}

/// What is wrong with a field; the text is `editor.problem.<name>`.
enum TourFieldProblem: String, Equatable, Sendable {
    case required, titleShort, numberInvalid, participantsRange, oneCategory
}

enum TourDraftRules {
    /// Empty, or digits only (isInt on the site).
    static func isWholeNumber(_ value: String) -> Bool {
        let v = value.trimmed
        return v.isEmpty || v.unicodeScalars.allSatisfy { $0.value >= 48 && $0.value <= 57 }
    }

    /// The form's own checks (validate() in TourEditor.tsx). The database
    /// checks the rest and answers with a code.
    static func validate(_ d: TourDraft) -> [TourField: TourFieldProblem] {
        var e: [TourField: TourFieldProblem] = [:]
        if d.title.trimmed.utf16.count < 3 { e[.title] = .titleShort }
        if d.price_kgs.trimmed.isEmpty { e[.price_kgs] = .required }
        let numbers: [(TourField, String)] = [
            (.price_kgs, d.price_kgs), (.duration_hours, d.duration_hours),
            (.min_participants, d.min_participants), (.max_participants, d.max_participants),
            (.min_age, d.min_age),
        ]
        for (field, value) in numbers where !isWholeNumber(value) { e[field] = .numberInvalid }
        if !d.min_participants.isEmpty, !d.max_participants.isEmpty,
            let min = Double(d.min_participants.trimmed), let max = Double(d.max_participants.trimmed), max < min
        {
            e[.max_participants] = .participantsRange
        }
        if d.category_ids.count > 1 { e[.category_ids] = .oneCategory }
        return e
    }

    /// The step a field is on (FIELD_STEP).
    static func step(of field: TourField) -> EditorStep {
        switch field {
        case .title, .category_ids, .duration_hours: .main
        case .price_kgs, .min_participants, .max_participants, .min_age: .price
        }
    }

    /// «Далее» looks at its own step only.
    static func problems(
        _ all: [TourField: TourFieldProblem], on step: EditorStep
    ) -> [TourField: TourFieldProblem] {
        all.filter { self.step(of: $0.key) == step }
    }

    /// The first problem in the site's order: its text is the notice and its
    /// step is opened.
    static func first(_ problems: [TourField: TourFieldProblem]) -> (field: TourField, problem: TourFieldProblem)? {
        for field in TourField.allCases {
            if let problem = problems[field] { return (field, problem) }
        }
        return nil
    }

    /// «Включено»: one item per line, empty lines dropped.
    static func lines(_ text: String) -> [String] {
        text.split(separator: "\n", omittingEmptySubsequences: false).map { String($0).trimmed }.filter { !$0.isEmpty }
    }

    static func number(_ text: String) -> Int? {
        let v = text.trimmed
        return v.isEmpty ? nil : Int(v)
    }

    /// What save_tour gets (draftToPayload). «Куда едем» of a trip abroad is
    /// left out: such a tour is edited on the site, and without the key the
    /// database changes nothing of it.
    static func payload(_ d: TourDraft, originalLanguage: String? = nil) -> TourPayload {
        TourPayload(
            title: d.title.trimmed,
            short_description: d.short_description.trimmed,
            description: d.description.trimmed,
            format: d.format.rawValue,
            start_point: d.start_point.trimmed,
            end_point: d.end_point.trimmed,
            duration_hours: number(d.duration_hours),
            min_participants: number(d.min_participants),
            max_participants: number(d.max_participants),
            price_kgs: number(d.price_kgs),
            difficulty: d.difficulty.rawValue,
            min_age: number(d.min_age),
            requirements: d.requirements.trimmed,
            included: lines(d.included),
            not_included: lines(d.not_included),
            what_to_bring: lines(d.what_to_bring),
            days: d.days,
            photos: d.photos,
            category_ids: d.category_ids,
            location_ids: d.location_ids,
            original_language: originalLanguage
        )
    }
}

/// The `_data` of save_tour. Empty numbers go as null, as the site sends them.
struct TourPayload: Encodable, Equatable, Sendable {
    var title: String
    var short_description: String
    var description: String
    var format: String
    var start_point: String
    var end_point: String
    var duration_hours: Int?
    var min_participants: Int?
    var max_participants: Int?
    var price_kgs: Int?
    var difficulty: String
    var min_age: Int?
    var requirements: String
    var included: [String]
    var not_included: [String]
    var what_to_bring: [String]
    var days: [TourDay]
    var photos: [String]
    var category_ids: [String]
    var location_ids: [String]
    /// The language a new tour is written in; nil — left as it is.
    var original_language: String?

    private enum CodingKeys: String, CodingKey {
        case title, short_description, description, format, start_point, end_point, duration_hours
        case min_participants, max_participants, price_kgs, difficulty, min_age, requirements, included
        case not_included, what_to_bring, days, photos, category_ids, location_ids, original_language
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encode(short_description, forKey: .short_description)
        try c.encode(description, forKey: .description)
        try c.encode(format, forKey: .format)
        try c.encode(start_point, forKey: .start_point)
        try c.encode(end_point, forKey: .end_point)
        try c.encode(duration_hours, forKey: .duration_hours)
        try c.encode(min_participants, forKey: .min_participants)
        try c.encode(max_participants, forKey: .max_participants)
        try c.encode(price_kgs, forKey: .price_kgs)
        try c.encode(difficulty, forKey: .difficulty)
        try c.encode(min_age, forKey: .min_age)
        try c.encode(requirements, forKey: .requirements)
        try c.encode(included, forKey: .included)
        try c.encode(not_included, forKey: .not_included)
        try c.encode(what_to_bring, forKey: .what_to_bring)
        try c.encode(days, forKey: .days)
        try c.encode(photos, forKey: .photos)
        try c.encode(category_ids, forKey: .category_ids)
        try c.encode(location_ids, forKey: .location_ids)
        try c.encodeIfPresent(original_language, forKey: .original_language)
    }
}

// MARK: - Duration

/// «Длительность» as days and hours over one number of hours (DurationField).
enum DurationRules {
    static let maxDays = 60
    static let maxHours = maxDays * 24 + 23

    static func total(_ value: String) -> Int {
        guard let n = Int(value.trimmed), n > 0 else { return 0 }
        return n
    }

    static func split(_ value: String) -> (days: Int, hours: Int) {
        let t = total(value)
        return (t / 24, t % 24)
    }

    /// The field's value for so many days and hours: "" for nothing.
    static func value(days: Int, hours: Int) -> String {
        let next = min(maxHours, max(0, days * 24 + hours))
        return next > 0 ? String(next) : ""
    }
}

// MARK: - WhatsApp

/// The tour's WhatsApp number (waDigits, formatWa in contactLinks.ts).
enum WaNumber {
    /// Digits with the country code, or nil when it is not a number:
    /// «0555 123 456» and «555 123 456» are Kyrgyz numbers.
    static func digits(_ value: String?) -> String? {
        let d = String((value ?? "").unicodeScalars.filter { $0.value >= 48 && $0.value <= 57 })
        if d.count == 10, d.hasPrefix("0") { return "996" + d.dropFirst() }
        if d.count == 9 { return "996" + d }
        if (10...15).contains(d.count) { return d }
        return nil
    }

    /// «+996 555 123 456» for a Kyrgyz number, «+<digits>» for others.
    static func format(_ digits: String) -> String {
        guard digits.count == 12, digits.hasPrefix("996") else { return "+" + digits }
        let rest = Array(digits.dropFirst(3))
        return "+996 \(String(rest[0..<3])) \(String(rest[3..<6])) \(String(rest[6..<9]))"
    }

    /// What the person typed is empty or a number.
    static func isAcceptable(_ typed: String) -> Bool {
        typed.trimmed.isEmpty || digits(typed) != nil
    }
}

// MARK: - Season

/// «Лучший сезон» (season.ts): the months the organizer ticked, or the
/// default of the kind of tour.
enum SeasonRules {
    private static let defaults: [(slugs: Set<String>, months: [Int])] = [
        // Snow first: a winter hike is a winter tour.
        (["type-snow", "winter-tours", "winter", "ski"], [12, 1, 2, 3]),
        (
            ["hiking", "trekking", "mountain-tours", "horseback-tours", "horse-tours", "horse", "horseback", "type-air"],
            [6, 7, 8, 9]
        ),
        (
            [
                "road-trips", "type-moto", "type-bike", "jeep-tours", "jeep", "auto-tours", "type-nomad-home",
                "nomad-life", "ethno", "culture",
            ],
            [5, 6, 7, 8, 9, 10]
        ),
        (["city-tours", "city", "excursions"], [4, 5, 6, 7, 8, 9, 10]),
    ]
    /// Any other kind: the country's main season.
    static let fallback = [5, 6, 7, 8, 9]

    static func defaultMonths(slugs: [String]) -> [Int] {
        let set = Set(slugs)
        return defaults.first { !$0.slugs.isDisjoint(with: set) }?.months ?? fallback
    }

    /// Months 1–12, sorted, once each — what set_tour_season keeps.
    static func normalize(_ months: [Int]) -> [Int] {
        Set(months.filter { (1...12).contains($0) }).sorted()
    }

    static func toggle(_ month: Int, in months: [Int]) -> [Int] {
        normalize(months.contains(month) ? months.filter { $0 != month } : months + [month])
    }

    /// The months as runs, across the new year too: [1, 2, 3, 12] → [(12, 3)].
    static func runs(_ months: [Int]) -> [(Int, Int)] {
        let set = Set(normalize(months))
        if set.isEmpty { return [] }
        if set.count == 12 { return [(1, 12)] }
        // Start right after a month that is not in the season: no run is cut in two.
        let gap = (1...12).first { !set.contains($0) } ?? 1
        var out: [(Int, Int)] = []
        for i in 1...12 {
            let m = ((gap - 1 + i) % 12) + 1
            guard set.contains(m) else { continue }
            let previous = ((m + 10) % 12) + 1
            if let last = out.last, last.1 == previous {
                out[out.count - 1].1 = m
            } else {
                out.append((m, m))
            }
        }
        return out
    }

    /// «июн–сен», «дек–мар, июл» with the given twelve month names.
    static func text(_ months: [Int], names: [String]) -> String {
        guard names.count == 12 else { return "" }
        return runs(months)
            .map { a, b in a == b ? names[a - 1] : "\(names[a - 1])–\(names[b - 1])" }
            .joined(separator: ", ")
    }
}

// MARK: - The checklist before moderation

/// «Проверка перед модерацией» (tourQuality.ts): hints only, nothing here
/// stops a save or a submit. A warning is what a moderator would most likely
/// send back, a tip is what makes a tour sell better.
struct QualityHint: Equatable, Sendable, Identifiable {
    enum Kind: String, CaseIterable, Sendable {
        case testTitle, dayTitle, titleCaps, fewPhotos, morePhotos, noShort, shortDescription, noProgram
        case noPlaces, noIncluded, noBring, lowPrice
    }
    enum Level: Sendable { case warn, tip }

    let kind: Kind
    let level: Level
    var id: String { kind.rawValue }

    /// The step where it is fixed.
    var step: EditorStep {
        switch kind {
        case .testTitle, .dayTitle, .titleCaps, .noPlaces: .main
        case .fewPhotos, .morePhotos: .photos
        case .lowPrice: .price
        case .noShort, .shortDescription, .noProgram, .noIncluded, .noBring: .program
        }
    }
}

enum TourQuality {
    /// «Тест», «test», «тестовый», «проба», «demo» as a word of the title.
    private static let testWord = try? NSRegularExpression(
        pattern: #"(^|[^\p{L}])(тест\p{L}*|test\p{L}*|проба|demo|sample)([^\p{L}]|$)"#,
        options: [.caseInsensitive]
    )
    /// A day of a program as a title: «Day 3: …», «День 2 —». The site's
    /// pattern ends with JavaScript's `\b`, which knows Latin letters and
    /// digits only; the same boundary is spelled out here so that the app and
    /// the site give the same hint.
    private static let dayTitle = try? NSRegularExpression(
        pattern: #"^\s*((day|день|күн)\s*\d+|\d+\s*[-‑]?\s*(day|день|күн))"#
            + #"(?:(?<=[A-Za-z0-9_])(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?=[A-Za-z0-9_]))"#,
        options: [.caseInsensitive]
    )

    private static func matches(_ regex: NSRegularExpression?, _ text: String) -> Bool {
        guard let regex else { return false }
        return regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
    }

    /// The hints for a form, warnings first. `abroad`: a trip abroad has no
    /// places in Kyrgyzstan.
    static func hints(_ d: TourDraft, abroad: Bool = false) -> [QualityHint] {
        var out: [QualityHint] = []
        func add(_ kind: QualityHint.Kind, _ level: QualityHint.Level) { out.append(QualityHint(kind: kind, level: level)) }

        let title = d.title.trimmed
        if !title.isEmpty, matches(testWord, title) { add(.testTitle, .warn) }
        if !title.isEmpty, matches(dayTitle, title) { add(.dayTitle, .warn) }
        let letters = String(title.unicodeScalars.filter { CharacterSet.letters.contains($0) })
        if letters.utf16.count >= 8, letters == letters.uppercased(), letters != letters.lowercased() {
            add(.titleCaps, .tip)
        }
        if d.photos.count < 3 { add(.fewPhotos, .warn) } else if d.photos.count < 5 { add(.morePhotos, .tip) }
        if d.short_description.trimmed.utf16.count < 40 { add(.noShort, .warn) }
        if d.description.trimmed.utf16.count < 150 { add(.shortDescription, .tip) }
        if d.isMultiDay, !d.hasProgram { add(.noProgram, .warn) }
        if !abroad, d.location_ids.isEmpty { add(.noPlaces, .warn) }
        if d.included.trimmed.isEmpty { add(.noIncluded, .tip) }
        if d.what_to_bring.trimmed.isEmpty { add(.noBring, .tip) }
        let price = Double(d.price_kgs) ?? 0
        if price > 0, price < 500 { add(.lowPrice, .tip) }
        return out.filter { $0.level == .warn } + out.filter { $0.level == .tip }
    }
}

// MARK: - Templates

/// A ready start for a kind of tour (src/lib/tourTemplates.ts). The texts are
/// in TourTemplatesData.swift, in the site's three languages.
struct TourTemplate: Equatable, Sendable, Identifiable {
    let id: String
    let emoji: String
    let title: String
    let hint: String
    /// The kinds of tour it stands for, the first the site has wins.
    let categorySlugs: [String]
    let difficulty: TourDraft.Difficulty
    let duration_hours: String
    let format: TourDraft.Format
    let included: String
    let not_included: String
    let what_to_bring: String
    /// nil — the template has no program.
    let days: [TourDay]?
}

enum TourTemplateRules {
    /// Puts a template into the form (applyTemplate): the difficulty and the
    /// format are the template's; the organizer's own duration and lists stay
    /// when filled; the program is set only when there is none; the kind of
    /// tour only when none is chosen.
    static func apply(_ template: TourTemplate, to draft: TourDraft, kinds: [(id: String, slug: String?)]) -> TourDraft {
        func keep(_ mine: String, _ theirs: String) -> String { mine.trimmed.isEmpty ? theirs : mine }
        let kind = template.categorySlugs.lazy.compactMap { slug in kinds.first { $0.slug == slug } }.first
        var d = draft
        d.difficulty = template.difficulty
        d.duration_hours = keep(draft.duration_hours, template.duration_hours)
        d.format = template.format
        d.included = keep(draft.included, template.included)
        d.not_included = keep(draft.not_included, template.not_included)
        d.what_to_bring = keep(draft.what_to_bring, template.what_to_bring)
        if !draft.hasProgram, let days = template.days { d.days = days }
        if draft.category_ids.isEmpty, let kind { d.category_ids = [kind.id] }
        return d
    }
}

// MARK: - Photos

enum TourPhotoRules {
    /// The site's limits (MAX_PHOTOS, MAX_SIDE in tours.ts).
    static let maxPhotos = 10
    static let maxSide = 1600
    static let bucket = "tour-media"

    /// How many more photos fit, counting those still being sent.
    static func room(photos: Int, waiting: Int) -> Int {
        max(0, maxPhotos - photos - waiting)
    }

    /// `<user id>/<timestamp>-<random>.jpg`, as the site names a photo.
    static func path(userID: String, now: Date = Date(), random: String = randomTail()) -> String {
        "\(userID)/\(Int(now.timeIntervalSince1970 * 1000))-\(random).jpg"
    }

    static func randomTail() -> String {
        let alphabet = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        return String((0..<6).map { _ in alphabet.randomElement() ?? "a" })
    }

    static func makeCover(_ index: Int, in photos: [String]) -> [String] {
        guard photos.indices.contains(index), index > 0 else { return photos }
        var out = photos
        out.insert(out.remove(at: index), at: 0)
        return out
    }

    /// Moves a photo one place to the left (-1) or to the right (+1).
    static func move(_ index: Int, by step: Int, in photos: [String]) -> [String] {
        let target = index + step
        guard photos.indices.contains(index), photos.indices.contains(target) else { return photos }
        var out = photos
        out.swapAt(index, target)
        return out
    }
}
