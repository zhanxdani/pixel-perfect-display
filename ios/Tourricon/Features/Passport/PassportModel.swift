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
    /// The stamps this phone has not seen struck yet (StampSeen).
    private(set) var fresh: Set<String> = []

    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    nonisolated static func key(account: String) -> String { "passport.\(account)" }

    /// The person is not signed in any more (PersonalData): the page and what
    /// StampSeen remembers, of every account.
    nonisolated static func forget(defaults: UserDefaults = .standard) {
        defaults.removeKeys(startingWith: "passport.")
    }

    func load(account: String) async {
        let key = Self.key(account: account)
        if passport == nil, let data = defaults.data(forKey: key) {
            if let kept = try? JSONDecoder().decode(Passport.self, from: data) { show(kept, account: account) }
        }
        do {
            let fresh = try await rpc(MyPassport(p_lang: AppConfig.language))
            // Signed out while the server was answering: nothing is kept.
            guard PhoneOwner().person == account else { return }
            show(fresh, account: account)
            failed = false
            if let data = try? JSONEncoder().encode(fresh) { defaults.set(data, forKey: key) }
        } catch {
            failed = passport == nil
        }
    }

    /// What is new is known before the stamps are drawn: a new one must not
    /// flash on the page before it is struck.
    private func show(_ passport: Passport, account: String) {
        fresh = StampSeen.fresh(passport.stamps, account: account, defaults: defaults)
        self.passport = passport
    }

    /// The stamp has landed: next time it is simply there.
    func struck(_ key: String, account: String) {
        fresh.remove(key)
        StampSeen.mark([key], account: account, defaults: defaults)
    }

    func loadSeason() async {
        season = (try? await rpc(GetBattle())) ?? nil
    }
}

/// Which stamps this phone has already struck, per account. The first look
/// only remembers what is there: those trips are not news.
enum StampSeen {
    static func key(account: String) -> String { "passport.struck.\(account)" }

    static func fresh(_ stamps: [PassportStamp], account: String, defaults: UserDefaults = .standard) -> Set<String> {
        guard let seen = defaults.stringArray(forKey: key(account: account)) else {
            defaults.set(stamps.map(\.key), forKey: key(account: account))
            return []
        }
        return Set(stamps.map(\.key)).subtracting(seen)
    }

    static func mark(_ keys: [String], account: String, defaults: UserDefaults = .standard) {
        let seen = Set(defaults.stringArray(forKey: key(account: account)) ?? [])
        defaults.set(seen.union(keys).sorted(), forKey: key(account: account))
    }
}

extension StampSeen {
    /// The new stamps the sheet has not told of yet; each is told of once.
    static func announce(_ fresh: Set<String>, account: String, defaults: UserDefaults = .standard) -> Set<String> {
        let key = "passport.announced.\(account)"
        let told = Set(defaults.stringArray(forKey: key) ?? [])
        // A stamp struck since needs no memory here.
        defaults.set(fresh.sorted(), forKey: key)
        return fresh.subtracting(told)
    }
}

/// New stamps found when the app opens: the sheet «Новый штамп»
/// (StampArrivalSheet.swift). Asked at most once an hour.
@MainActor @Observable
final class StampArrival {
    struct News: Identifiable, Equatable {
        let account: String
        let stamps: [PassportStamp]
        var id: String { account + stamps.map(\.key).joined() }
    }

    var news: News?

    @ObservationIgnored private var lastAsked: (account: String, at: Date)?
    nonisolated static let askedEvery: TimeInterval = 3600

    func check(account: String?, now: Date = .now) async {
        guard let account else { news = nil; return }
        if let last = lastAsked, last.account == account, now.timeIntervalSince(last.at) < Self.askedEvery { return }
        lastAsked = (account, now)
        guard let passport = try? await rpc(MyPassport(p_lang: AppConfig.language)) else {
            // No network: the next return to the app asks again.
            lastAsked = nil
            return
        }
        // The account may have changed while the answer was on its way.
        guard lastAsked?.account == account, !Task.isCancelled else { return }
        let fresh = StampSeen.fresh(passport.stamps, account: account)
        let told = StampSeen.announce(fresh, account: account)
        let stamps = passport.stamps.filter { told.contains($0.key) }
        if !stamps.isEmpty { news = News(account: account, stamps: stamps) }
    }

    func struck(_ key: String) {
        if let news { StampSeen.mark([key], account: news.account) }
    }
}
