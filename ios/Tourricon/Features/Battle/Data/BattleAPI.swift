import Foundation

// The battle, the feed, experience and the flags: the same functions of the
// database the site calls (src/lib/battle.ts, battleFeed.ts, xp.ts, siteFlags.ts).
// Dates stay strings as the server wrote them; BattleDates reads them.

/// A text in the site's three languages.
struct LangText: Codable, Equatable, Sendable {
    var ru: String?
    var en: String?
    var ky: String?

    func text(_ language: String = AppConfig.language) -> String {
        let own: String? = switch language {
        case "en": en
        case "ky": ky
        default: ru
        }
        if let own, !own.isEmpty { return own }
        return ru ?? ""
    }
}

/// Any JSON value: the params of a rule, a flag.
enum JSONValue: Decodable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let box = try decoder.singleValueContainer()
        if box.decodeNil() { self = .null }
        else if let value = try? box.decode(Bool.self) { self = .bool(value) }
        else if let value = try? box.decode(Double.self) { self = .number(value) }
        else if let value = try? box.decode(String.self) { self = .string(value) }
        else if let value = try? box.decode([JSONValue].self) { self = .array(value) }
        else { self = .object(try box.decode([String: JSONValue].self)) }
    }

    var number: Double? { if case .number(let value) = self { value } else { nil } }
    var string: String? { if case .string(let value) = self { value } else { nil } }
    var array: [JSONValue]? { if case .array(let value) = self { value } else { nil } }

    /// For a text with blanks: 3000 → «3000», [300, 150] → «300 / 150».
    var label: String? {
        switch self {
        case .number(let value): value == value.rounded() ? String(Int(value)) : String(value)
        case .string(let value): value
        case .array(let values): values.compactMap(\.label).joined(separator: " / ")
        default: nil
        }
    }
}

/// An id the server writes as a number or as a string.
struct FlexID: Decodable, Hashable, Sendable {
    let value: String

    init(_ value: String) { self.value = value }

    init(from decoder: Decoder) throws {
        let box = try decoder.singleValueContainer()
        if let text = try? box.decode(String.self) { value = text } else { value = String(try box.decode(Int.self)) }
    }
}

// MARK: - The battle (get_battle)

struct BattleSeason: Decodable, Equatable, Sendable {
    let id: String
    let names: LangText
    let starts_at: String
    let ends_at: String
    /// upcoming, active, finished; a «next» season has none.
    let status: String?
}

struct BattleRegionScore: Decodable, Equatable, Identifiable, Sendable {
    let code: String
    let names: LangText
    let points: Int
    let place: Int
    let participants: Int
    var id: String { code }
}

/// A row of «Лучшие». A hidden participant has no nick.
struct BattleTopRow: Decodable, Equatable, Sendable {
    let place: Int
    let points: Int
    let region: String
    let me: Bool
    let hidden: Bool
    let nick: String?
    let league: String?
    let city: String?
}

struct BattleMe: Decodable, Equatable, Sendable {
    let joined: Bool
    let region: String?
    let banned_until: String?
    let points: Int?
    let region_place: Int?
    let has_nick: Bool?
    let left_region: String?
}

struct Battle: Decodable, Equatable, Sendable {
    let open: Bool
    var season: BattleSeason?
    var next: BattleSeason?
    var regions: [BattleRegionScore]?
    var top: [BattleTopRow]?
    var me: BattleMe?

    static let closed = Battle(open: false)

    /// There is a season to join and to follow. `season` is also the last one,
    /// or the first one to come, when none goes on.
    var running: Bool { open && season?.status == "active" }

    /// The person in the season that goes on. Between the seasons `me` keeps the
    /// points and the place of the last one, and they are nobody's today.
    var standing: BattleMe? { running && me?.joined == true ? me : nil }

    /// The places of the regions mean something: before the first season they
    /// come in their order, all at zero.
    var hasPlaces: Bool { open && season != nil && season?.status != "upcoming" }
}

struct GetBattle: RpcFunction {
    static let name = "get_battle"
    typealias Answer = Battle?
    var p_season_id: String?
    var p_region: String?
}

/// Joining: every argument is sent, the function has no defaults.
struct BattleJoin: RpcFunction {
    static let name = "battle_join"
    typealias Answer = NoAnswer
    var p_region: String
    var p_city: String?
    var p_show_city: Bool
    var p_show_in_ranking: Bool

    enum CodingKeys: String, CodingKey { case p_region, p_city, p_show_city, p_show_in_ranking }

    func encode(to encoder: Encoder) throws {
        var box = encoder.container(keyedBy: CodingKeys.self)
        try box.encode(p_region, forKey: .p_region)
        try box.encode(p_city, forKey: .p_city)
        try box.encode(p_show_city, forKey: .p_show_city)
        try box.encode(p_show_in_ranking, forKey: .p_show_in_ranking)
    }
}

// MARK: - The feed (get_battle_feed)

struct BattleFeedEvent: Decodable, Equatable, Identifiable, Sendable {
    let id: FlexID
    let nick: String
    let region: String
    let points: Int
    let at: String
}

struct BattleOvertake: Decodable, Equatable, Identifiable, Sendable {
    let id: FlexID
    let region: String
    let passed: String
    let place: Int
    let at: String
}

struct BattleFeed: Decodable, Equatable, Sendable {
    let open: Bool
    var season: BattleSeason?
    var participants: Int?
    var events: [BattleFeedEvent]?
    var overtakes: [BattleOvertake]?

    static let closed = BattleFeed(open: false)
}

struct GetBattleFeed: RpcFunction {
    static let name = "get_battle_feed"
    typealias Answer = BattleFeed?
}

// MARK: - Experience (get_my_xp, get_xp_catalog)

struct UnlockedAchievement: Decodable, Equatable, Sendable {
    let code: String
    let unlocked_at: String
}

struct MyXp: Decodable, Equatable, Sendable {
    let total: Int
    let league: String
    let threshold: Int
    let next_league: String?
    let next_threshold: Int?
    let achievements: [UnlockedAchievement]
    /// What nobody has congratulated the person on yet, on the site or here; nil: an answer without them.
    var unseen_events: [XpEvent]?

    /// 0…1 on the way from this league's threshold to the next one's; 1 in the top league.
    var progress: Double {
        guard let next = next_threshold, next > threshold else { return 1 }
        return min(1, max(0, Double(total - threshold) / Double(next - threshold)))
    }
}

struct XpEvent: Decodable, Equatable, Sendable {
    let id: Int
    /// league_up, league_down, achievement_unlocked and others (XpEventKind in src/lib/xp.ts).
    let kind: String
}

struct XpLeague: Decodable, Equatable, Identifiable, Sendable {
    let code: String
    let threshold: Int
    let names: LangText
    var id: String { code }
}

struct XpAchievement: Decodable, Equatable, Identifiable, Sendable {
    let code: String
    let rarity: String
    let names: LangText
    let descriptions: LangText
    let share_texts: LangText?
    var id: String { code }
}

struct XpRule: Decodable, Equatable, Identifiable, Sendable {
    let code: String
    let amount: Int
    /// earn or claim.
    let kind: String
    let params: [String: JSONValue]?
    var id: String { code }

    func number(_ key: String) -> Double? { params?[key]?.number }
}

struct XpCatalog: Decodable, Equatable, Sendable {
    let leagues: [XpLeague]
    let achievements: [XpAchievement]
    let rules: [XpRule]

    func leagueName(_ code: String?) -> String {
        guard let code else { return "" }
        if let name = leagues.first(where: { $0.code == code })?.names.text(), !name.isEmpty { return name }
        return BT.has("league.\(code)") ? BT.s("league.\(code)") : code
    }
}

struct GetMyXp: RpcFunction {
    static let name = "get_my_xp"
    typealias Answer = MyXp?
}

/// The congratulation was shown: the site does not show it again.
struct MarkXpEventsSeen: RpcFunction {
    static let name = "mark_xp_events_seen"
    typealias Answer = NoAnswer
    var p_ids: [Int]
}

struct GetXpCatalog: RpcFunction {
    static let name = "get_xp_catalog"
    typealias Answer = XpCatalog?
}

// MARK: - The site's switches (get_site_flags)

struct GetSiteFlags: RpcFunction {
    static let name = "get_site_flags"
    typealias Answer = [String: JSONValue]
}

/// True for the staff: a feature rolled out «to the staff» is on for them only.
struct IsModerator: RpcFunction {
    static let name = "is_moderator"
    typealias Answer = Bool?
}

enum BattleFlags {
    enum Audience: Equatable { case on, staffOnly, off }

    /// A rollout flag as the database decides it itself (_xp_claims_on): off,
    /// the staff, or everyone — a share of the visitors counts as everyone,
    /// the app has no visitor bucket. The flag's languages are respected.
    static func audience(_ key: String, in flags: [String: JSONValue], language: String = AppConfig.language) -> Audience {
        switch flags[key] {
        case .bool(let on):
            return on ? .on : .off
        case .object(let rollout):
            if let langs = rollout["langs"]?.array?.compactMap(\.string), !langs.isEmpty, !langs.contains(language) {
                return .off
            }
            switch rollout["audience"]?.string {
            case "all", "percent": return .on
            case "staff": return .staffOnly
            default: return .off
            }
        default:
            return .off
        }
    }

    /// Whether hike claims are open to this person. Soft: no answer reads as closed.
    static func claimsOpen(signedIn: Bool) async -> Bool {
        guard let flags = try? await rpc(GetSiteFlags()) else { return false }
        switch audience("xp_claims", in: flags) {
        case .on: return true
        case .off: return false
        case .staffOnly:
            guard signedIn else { return false }
            return ((try? await rpc(IsModerator())) ?? nil) ?? false
        }
    }
}

// MARK: - Regions

/// The battle's regions (battle_regions.code), in the site's order.
enum BattleRegions {
    static let codes = ["bishkek", "osh_city", "chui", "issyk_kul", "naryn", "talas", "jalal_abad", "osh", "batken"]

    static func name(_ code: String?) -> String {
        guard let code else { return "" }
        return BT.has("region.\(code)") ? BT.s("region.\(code)") : code
    }

    /// A short name for a row of the race.
    static func short(_ code: String) -> String {
        BT.has("region.short.\(code)") ? BT.s("region.short.\(code)") : name(code)
    }
}
