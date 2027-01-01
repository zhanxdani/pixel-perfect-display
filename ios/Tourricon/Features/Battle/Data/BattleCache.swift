import Foundation
import Observation

/// Small copies of the server's data the tab needs without a network (the
/// places and the rules of a claim's estimate): JSON files next to the app's
/// other offline data. Losing one costs nothing, it is read again.
enum BattleCache {
    private static var directory: URL {
        let url = OfflineStore.directory.appendingPathComponent("Battle", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    static func save<T: Encodable>(_ value: T, as name: String) {
        guard let data = try? JSONEncoder().encode(value) else { return }
        try? data.write(to: directory.appendingPathComponent(name + ".json"), options: .atomic)
    }

    static func load<T: Decodable>(_ type: T.Type = T.self, from name: String) -> T? {
        guard let data = try? Data(contentsOf: directory.appendingPathComponent(name + ".json")) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    static func remove(_ name: String) {
        try? FileManager.default.removeItem(at: directory.appendingPathComponent(name + ".json"))
    }
}

/// Whether hikes are taken from the person of this phone, as the server last
/// said. «Отметить поход» is pressed in the mountains, where there is nobody
/// to ask: no answer changes nothing. The answer is of one person (the switch
/// can be on for the staff only), so it goes at sign-out (PersonalData).
enum ClaimsOpen {
    private static let name = "claims-open"

    static var kept: Bool { BattleCache.load(Bool.self, from: name) ?? false }

    /// What to show after the server was asked; nil: it did not answer.
    static func keep(_ answer: Bool?) -> Bool {
        guard let answer else { return kept }
        BattleCache.save(answer, as: name)
        return answer
    }

    static func forget() { BattleCache.remove(name) }
}

/// What the claim form needs besides the person's words: the catalog of
/// places and the rules of the estimate. Read when the tab opens, kept for
/// the form without a network.
@MainActor
@Observable
final class ClaimSupport {
    static let shared = ClaimSupport()

    private(set) var places: [ClaimPlace] = BattleCache.load([ClaimPlace].self, from: "places") ?? []
    private(set) var rules: ClaimRules = BattleCache.load(ClaimRules.self, from: "claim-rules") ?? ClaimRules()
    @ObservationIgnored private var loadedAt: Date?

    func refresh(force: Bool = false) async {
        if !force, let loadedAt, Date().timeIntervalSince(loadedAt) < 600 { return }
        async let catalog: XpCatalog? = try? await rpc(GetXpCatalog())
        // The table the site's form reads (useLocations in src/lib/tours.ts):
        // the public catalog of places has no function of its own.
        async let rows: [ClaimPlace]? = try? await Backend.client
            .from("locations")
            .select("id, name_ru, name_en, names")
            .order("name_ru")
            .execute()
            .value
        if let found = await catalog {
            use(rules: found.rules)
        }
        if let rows = await rows {
            places = rows
            BattleCache.save(rows, as: "places")
            loadedAt = Date()
        }
    }

    func use(rules list: [XpRule]) {
        let next = ClaimRules(rules: list)
        guard next != rules else { return }
        rules = next
        BattleCache.save(next, as: "claim-rules")
    }
}
