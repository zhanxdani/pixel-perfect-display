import Foundation

/// Sample data for the previews: nothing here reaches the network.
@MainActor
enum BattleSamples {
    static let season = BattleSeason(
        id: "s1", names: LangText(ru: "Зимний сезон", en: "Winter season", ky: "Кышкы сезон"),
        starts_at: "2026-12-01T00:00:00+06:00", ends_at: "2027-03-01T00:00:00+06:00", status: "active"
    )

    static let battle = Battle(
        open: true,
        season: season,
        next: nil,
        regions: [
            region("issyk_kul", "Иссык-Кульская область", 18_420, 1, 214),
            region("chui", "Чуйская область", 17_050, 2, 301),
            region("bishkek", "Бишкек", 15_900, 3, 520),
            region("naryn", "Нарынская область", 9_310, 4, 88),
        ],
        top: [
            BattleTopRow(place: 1, points: 2_480, region: "issyk_kul", me: false, hidden: false, nick: "aibek", league: "gold", city: "Каракол"),
            BattleTopRow(place: 2, points: 2_310, region: "chui", me: false, hidden: false, nick: "nazira", league: "gold", city: nil),
            BattleTopRow(place: 3, points: 2_050, region: "bishkek", me: false, hidden: true, nick: nil, league: nil, city: nil),
            BattleTopRow(place: 14, points: 1_240, region: "chui", me: true, hidden: false, nick: "me", league: "silver", city: nil),
        ],
        me: BattleMe(joined: true, region: "chui", banned_until: nil, points: 1_240, region_place: 14, has_nick: true, left_region: nil)
    )

    static let feed = BattleFeed(
        open: true, season: season, participants: 1_123,
        events: [
            BattleFeedEvent(id: FlexID("1"), nick: "aibek", region: "issyk_kul", points: 150, at: "2026-12-18T05:00:00Z"),
            BattleFeedEvent(id: FlexID("2"), nick: "nazira", region: "chui", points: 80, at: "2026-12-18T04:10:00Z"),
        ],
        overtakes: [BattleOvertake(id: FlexID("3"), region: "issyk_kul", passed: "chui", place: 1, at: "2026-12-18T03:00:00Z")]
    )

    static let xp = MyXp(
        total: 1_240, league: "silver", threshold: 500, next_league: "gold", next_threshold: 1_500,
        achievements: [UnlockedAchievement(code: "first_tour", unlocked_at: "2026-10-02T10:00:00Z")]
    )

    static let catalog = XpCatalog(
        leagues: [
            XpLeague(code: "bronze", threshold: 0, names: LangText(ru: "Бронза", en: "Bronze", ky: "Коло")),
            XpLeague(code: "silver", threshold: 500, names: LangText(ru: "Серебро", en: "Silver", ky: "Күмүш")),
            XpLeague(code: "gold", threshold: 1_500, names: LangText(ru: "Золото", en: "Gold", ky: "Алтын")),
        ],
        achievements: [
            XpAchievement(code: "first_tour", rarity: "common", names: LangText(ru: "Первый тур", en: "First tour", ky: "Биринчи тур"),
                          descriptions: LangText(ru: "Пройдите первый тур", en: "Complete your first tour", ky: "Биринчи турду өтүңүз"), share_texts: nil),
            XpAchievement(code: "four_thousand", rarity: "rare", names: LangText(ru: "Четырёхтысячник", en: "Four-thousander", ky: "Төрт миңдик"),
                          descriptions: LangText(ru: "Поднимитесь выше 4000 м", en: "Climb above 4000 m", ky: "4000 мден бийик чыгыңыз"), share_texts: nil),
        ],
        rules: [
            XpRule(code: "tour_completed", amount: 100, kind: "earn", params: nil),
            XpRule(code: "claim_base", amount: 50, kind: "claim", params: ["below_altitude": .number(3000)]),
            XpRule(code: "claim_3000", amount: 150, kind: "claim", params: ["min_altitude": .number(3000)]),
        ]
    )

    static let contest = ContestCard(
        id: "c1", slug: "winter-light", status: "voting", cover_url: nil, title: "Зимний свет",
        short_description: "Лучшие зимние кадры Кыргызстана.", prizes_summary: nil,
        entries_open_at: nil, entries_close_at: nil, voting_open_at: nil, voting_close_at: "2026-12-28T18:00:00Z",
        results_due_at: nil, results_published_at: nil, entries_count: 64, participants_count: 51
    )

    static let offline = BattleHomeModel(failed: BT.s("error.generic"), claimsOpen: true)
    static let home = BattleHomeModel(battle: battle, feed: feed, xp: xp, catalog: catalog, contest: contest, claimsOpen: true)

    static let stamp = CaptureStamp(
        takenAt: Date(timeIntervalSince1970: 1_797_570_000), latitude: 42.5621, longitude: 74.4819,
        accuracy: 8, altitude: 3_412, altitudeAccuracy: 6
    )

    private static func region(_ code: String, _ name: String, _ points: Int, _ place: Int, _ participants: Int) -> BattleRegionScore {
        BattleRegionScore(code: code, names: LangText(ru: name, en: name, ky: name), points: points, place: place, participants: participants)
    }
}
