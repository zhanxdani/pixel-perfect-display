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
