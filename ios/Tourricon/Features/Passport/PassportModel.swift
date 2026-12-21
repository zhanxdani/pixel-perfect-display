import Foundation
import Observation

/// «Паспорт путешественника» (docs/ios-passport.md): the database function
/// my_passport — a stamp for each place one has been to (a completed tour, an
/// approved hike check-in) and the battle regions they are in.
struct Passport: Codable, Equatable, Sendable {
    let stamps: [PassportStamp]
    let regions: [PassportRegion]

    static let empty = Passport(stamps: [], regions: [])

    /// The stamps of each battle region, in the battle's order; the places
    /// outside its regions last, with no region.
    var pages: [PassportPage] {
        let groups = Dictionary(grouping: stamps) { $0.region ?? "" }
        var result = BattleRegions.codes.compactMap { code in
            groups[code].map { PassportPage(region: code, stamps: $0) }
        }
        if let other = groups[""] { result.append(PassportPage(region: nil, stamps: other)) }
        return result
    }

    /// How many stamps each region has: what the map is painted with.
    func count(in region: String) -> Int {
        regions.first { $0.code == region }?.stamps ?? 0
    }
}

/// A page of the passport: one region's stamps.
struct PassportPage: Equatable, Identifiable {
    let region: String?
    let stamps: [PassportStamp]
    var id: String { region ?? "" }
}

struct PassportStamp: Codable, Equatable, Identifiable, Sendable {
    let key: String
    let location_id: String?
    let name: String
    let region: String?
    /// "2026-07-10": the first visit.
    let first_at: String
    let visits: Int
    let tours: Int
    let hikes: Int
    /// The kind of the first approved check-in there (peak, lake…); nil — tours only.
    let kind: String?

    var id: String { key }

    /// The picture inside the stamp.
    var symbol: String {
        switch kind {
        case "peak": "mountain.2.fill"
        case "pass": "point.topleft.down.to.point.bottomright.curvepath.fill"
        case "lake": "drop.fill"
        case "multiday": "calendar"
        case "tent": "tent.fill"
        case "winter": "snowflake"
        default: "flag.fill"
        }
    }
}

struct PassportRegion: Codable, Equatable, Sendable {
    let code: String
    let stamps: Int
    let first_at: String
}

struct MyPassport: RpcFunction {
    static let name = "my_passport"
    typealias Answer = Passport
    var p_lang: String
}

/// The passport of the signed-in person and, for the map's «Сезон», the
/// season's race. The last passport is kept on the phone per account, so the
/// screen opens at once and without a network.
@MainActor @Observable
final class PassportModel {
    private(set) var passport: Passport?
    private(set) var failed = false
    private(set) var season: Battle?

    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    nonisolated static func key(account: String) -> String { "passport.\(account)" }

    func load(account: String) async {
        let key = Self.key(account: account)
        if passport == nil, let data = defaults.data(forKey: key) {
            passport = try? JSONDecoder().decode(Passport.self, from: data)
        }
        do {
            let fresh = try await rpc(MyPassport(p_lang: AppConfig.language))
            passport = fresh
            failed = false
            if let data = try? JSONEncoder().encode(fresh) { defaults.set(data, forKey: key) }
        } catch {
            failed = passport == nil
        }
    }

    func loadSeason() async {
        season = (try? await rpc(GetBattle())) ?? nil
    }
}
