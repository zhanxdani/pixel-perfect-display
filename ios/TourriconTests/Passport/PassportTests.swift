import Foundation
import Testing
@testable import Tourricon

/// «Паспорт путешественника» (Features/Passport): the answer of my_passport,
/// its pages, the map's data and the route.
@Suite struct PassportTests {
    /// The shape supabase/tests/cc_passport_test.sql checks on the server.
    static let answer = """
    {"stamps": [
      {"key": "place:issyk_kul:пик каракол", "location_id": null, "name": "Пик Каракол", "region": "issyk_kul",
       "first_at": "2026-09-05", "visits": 1, "tours": 0, "hikes": 1, "kind": "peak"},
      {"key": "loc:2", "location_id": "2", "name": "Кочкор", "region": "naryn",
       "first_at": "2026-07-10", "visits": 2, "tours": 2, "hikes": 0, "kind": null},
      {"key": "loc:1", "location_id": "1", "name": "Сон-Куль", "region": "naryn",
       "first_at": "2026-06-15", "visits": 3, "tours": 2, "hikes": 1, "kind": "lake"},
      {"key": "loc:4", "location_id": "4", "name": "Где-то", "region": null,
       "first_at": "2026-06-01", "visits": 1, "tours": 1, "hikes": 0, "kind": null}],
     "regions": [{"code": "naryn", "stamps": 2, "first_at": "2026-06-15"},
                 {"code": "issyk_kul", "stamps": 1, "first_at": "2026-09-05"}]}
    """

    private func passport() throws -> Passport {
        try JSONDecoder().decode(Passport.self, from: Data(Self.answer.utf8))
    }

    @Test func readsTheServersAnswer() throws {
        let passport = try passport()
        #expect(passport.stamps.count == 4)
        #expect(passport.count(in: "naryn") == 2)
        #expect(passport.count(in: "talas") == 0)
        #expect(passport.stamps[0].location_id == nil)
    }

    @Test func pagesFollowTheBattlesOrderOtherPlacesLast() throws {
        let pages = try passport().pages
        // issyk_kul comes before naryn in BattleRegions.codes.
        #expect(pages.map(\.region) == ["issyk_kul", "naryn", nil])
        #expect(pages[1].stamps.map(\.name) == ["Кочкор", "Сон-Куль"])
    }

    @Test func aStampsPictureByKind() throws {
        let stamps = try passport().stamps
        #expect(stamps[0].symbol == "mountain.2.fill")
        #expect(stamps[1].symbol == "flag.fill")
        #expect(stamps[2].symbol == "drop.fill")
    }

    @Test func theMapHasTheBattlesNineRegions() {
        #expect(Set(KyrgyzstanMapData.regions.map(\.code)) == Set(BattleRegions.codes))
        #expect(KyrgyzstanMapData.regions.filter(\.isCity).map(\.code).sorted() == ["bishkek", "osh_city"])
        #expect(KyrgyzstanMapData.regions.filter { !$0.isCity }.allSatisfy { !$0.rings.isEmpty })
    }

    @Test func thePassportOpensInTheProfile() {
        #expect(Route.passport.tab == .profile)
    }

    @Test func eachAccountKeepsItsOwnPassport() {
        #expect(PassportModel.key(account: "a") != PassportModel.key(account: "b"))
    }

    @Test func aPassportSurvivesBeingKept() throws {
        let passport = try passport()
        let again = try JSONDecoder().decode(Passport.self, from: JSONEncoder().encode(passport))
        #expect(again.stamps.map(\.key) == passport.stamps.map(\.key))
        #expect(again.regions.map(\.code) == ["naryn", "issyk_kul"])
    }
}
