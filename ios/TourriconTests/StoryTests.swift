import Foundation
import Testing
import UIKit
@testable import Tourricon

/// Stage 4c (docs/ios-trip-story.md): the trips, the card and the year.
@Suite struct StoryTests {
    private let passport = Passport(
        stamps: [
            PassportStamp(key: "loc:3", location_id: "3", name: "Ала-Куль", region: "issyk_kul", first_at: "2026-08-21", visits: 1, tours: 1, hikes: 0, kind: nil),
            PassportStamp(key: "loc:2", location_id: "2", name: "Кочкор", region: "naryn", first_at: "2026-04-12", visits: 2, tours: 1, hikes: 1, kind: "lake"),
            PassportStamp(key: "loc:1", location_id: "1", name: "Бурана", region: "chui", first_at: "2025-06-01", visits: 1, tours: 1, hikes: 0, kind: nil),
        ],
        regions: [
            PassportRegion(code: "chui", stamps: 1, first_at: "2025-06-01"),
            PassportRegion(code: "naryn", stamps: 1, first_at: "2026-04-12"),
            PassportRegion(code: "issyk_kul", stamps: 1, first_at: "2026-08-21"),
        ]
    )

    private func trip(_ id: String = "t", day: String = "2026-08-21", days: Int = 3, altitude: Int? = 3860, source: Trip.Source = .tour) -> Trip {
        Trip(id: id, source: source, title: "Поход к озеру", day: day, days: days, place: "Ала-Куль", kind: nil, altitude: altitude)
    }

    private func bookings(_ json: String) throws -> [TripBooking] {
        try JSONDecoder().decode([TripBooking].self, from: Data(json.utf8))
    }

    @Test func aTourTakesItsHighestPlace() throws {
        let rows = try bookings("""
        [{"id": "b1", "desired_date": "2026-08-21", "tours": {"title": "Верхом к озеру", "duration_hours": 72, "tour_locations": [
          {"locations": {"name_ru": "Каракол", "name_en": "Karakol", "altitude": 1750}},
          {"locations": {"name_ru": "Ала-Куль", "name_en": "Ala-Kul", "altitude": 3560}}, {"locations": null}]}}]
        """)
        let trip = try #require(Trip(rows[0], passport: passport, language: "ru"))
        #expect(trip.title == "Верхом к озеру")
        #expect(trip.place == "Ала-Куль")
        #expect(trip.altitude == 3560)
        #expect(trip.days == 3)
        #expect(Trip(rows[0], passport: passport, language: "en")?.place == "Ala-Kul")
    }

    @Test func aTourGoneFromTheSiteIsNamedByThePassport() throws {
        let rows = try bookings("""
        [{"id": "b1", "desired_date": "2026-08-21", "tours": null}, {"id": "b2", "desired_date": "2024-01-01", "tours": null}]
        """)
        #expect(Trip(rows[0], passport: passport, language: "ru")?.title == "Ала-Куль")
        #expect(Trip(rows[1], passport: passport, language: "ru") == nil)
    }

    @Test func daysOfAnyLength() {
        #expect(Trip.days(hours: nil) == 1)
        #expect(Trip.days(hours: 9) == 1)
        #expect(Trip.days(hours: 24) == 1)
        #expect(Trip.days(hours: 30) == 2)
        #expect(Trip.days(hours: 72) == 3)
    }

    @Test func onlyApprovedCheckInsAreTrips() throws {
        func claim(_ status: String) throws -> MyXpClaim {
            try JSONDecoder().decode(MyXpClaim.self, from: Data("""
            {"id": "c", "kind": "peak", "place_text": "Пик", "hike_date": "2026-09-05", "altitude": 3000, "status": "\(status)", "created_at": ""}
            """.utf8))
        }
        #expect(Trip(try claim("approved"))?.days == 1)
        #expect(Trip(try claim("pending")) == nil)
        #expect(Trip(try claim("rejected")) == nil)
    }

    @Test func datesOverMonths() {
        let ru = Locale(identifier: "ru_RU")
        #expect(StoryDates.range(from: "2026-08-21", days: 1, locale: ru).contains("21 августа 2026"))
        let long = StoryDates.range(from: "2026-08-30", days: 3, locale: ru)
        #expect(long.contains("30 августа") && long.contains("1 сентября 2026"))
    }

    @Test func namesDoNotBreakInTheMiddle() {
        #expect(StoryText.unbroken("Конный тур у Иссык-Куля") == "Конный тур у\u{00A0}Иссык\u{2011}Куля")
        #expect(StoryText.unbroken("В ущелье - лето") == "В\u{00A0}ущелье - лето")
    }

    @Test func theNumbersOfACard() {
        let facts = TripFact.of(trip(), passport: passport)
        #expect(facts.count == 3)
        #expect(facts[0].value == "3")
        #expect(facts[1].value.filter(\.isNumber) == "3860")
        // No height, and a day on which nothing was new: only the days are left.
        #expect(TripFact.of(trip(day: "2026-10-01", altitude: nil), passport: passport).count == 1)
    }

    @Test func theYearCountsOnlyItself() throws {
        let trips = [trip("a"), trip("b", day: "2026-04-12", altitude: 1900), trip("c", day: "2025-06-01", altitude: 5000)]
        let year = try #require(YearReview(year: 2026, trips: trips, passport: passport))
        #expect(year.trips == 2)
        #expect(year.newPlaces == 2)
        #expect(year.firstPlace?.name == "Кочкор")
        #expect(year.regions == ["chui", "naryn", "issyk_kul"])
        #expect(year.newRegions == ["naryn", "issyk_kul"])
        #expect(year.highest?.metres == 3860)
        #expect(year.regionsLeft == 6)
        #expect(year.slides == [.hello, .places, .regions, .height, .next])
        // What came later is not in an earlier year.
        #expect(YearReview(year: 2025, trips: trips, passport: passport)?.regions == ["chui"])
        #expect(YearReview(year: 2024, trips: trips, passport: passport) == nil)
    }

    @Test func aYearWithoutNumbersHasNoEmptyPages() throws {
        let year = try #require(YearReview(year: 2026, trips: [trip(altitude: nil)], passport: .empty))
        #expect(year.slides == [.hello, .next])
    }

    @Test func theReviewIsOutAroundTheNewYear() throws {
        for (day, year) in [("2026-12-19", nil), ("2026-12-20", 2026), ("2026-12-31", 2026), ("2027-01-31", 2026), ("2027-02-01", nil)] as [(String, Int?)] {
            #expect(YearReview.year(on: try #require(HikeDates.start(of: day))) == year)
        }
    }

    @Test func everyWordIsInEveryLanguage() throws {
        func keys(_ language: String) throws -> Set<String> {
            let path = try #require(Bundle.main.path(forResource: "Story", ofType: "strings", inDirectory: nil, forLocalization: language))
            return Set(try #require(NSDictionary(contentsOfFile: path) as? [String: String]).keys)
        }
        let ru = try keys("ru")
        #expect(ru.count > 30)
        #expect(try keys("en") == ru)
        #expect(try keys("ky") == ru)
    }

    @MainActor @Test(arguments: StoryStyle.allCases) func thePictureIsAStory(_ style: StoryStyle) throws {
        let trip = trip()
        let picture = try #require(StoryPicture.make(trip: trip, facts: TripFact.of(trip, passport: passport), style: style))
        let image = try #require(UIImage(data: picture.png)?.cgImage)
        #expect(image.width == 1080 && image.height == 1920)
        // Saving the picture from «Поделиться» needs the words iOS asks with.
        #expect(Bundle.main.object(forInfoDictionaryKey: "NSPhotoLibraryAddUsageDescription") != nil)
    }

    /// Without it App Store Connect does not take the build (docs/ios-app.md).
    @Test func thePrivacyManifestIsInTheApp() throws {
        let app = try #require(Bundle.main.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"))
        let widgets = Bundle.main.bundleURL.appending(path: "PlugIns/TourriconWidgets.appex/PrivacyInfo.xcprivacy")
        for (file, reasons) in [(app, ["CA92.1", "1C8F.1"]), (widgets, ["1C8F.1"])] {
            let manifest = try #require(NSDictionary(contentsOf: file) as? [String: Any])
            let declared = try #require(manifest["NSPrivacyAccessedAPITypes"] as? [[String: Any]])
            #expect(manifest["NSPrivacyTracking"] as? Bool == false)
            #expect(declared.first?["NSPrivacyAccessedAPIType"] as? String == "NSPrivacyAccessedAPICategoryUserDefaults")
            #expect(declared.first?["NSPrivacyAccessedAPITypeReasons"] as? [String] == reasons)
        }
    }

    @MainActor @Test func tripsGoNewestFirst() {
        #expect(TripsModel.sorted([trip("a", day: "2025-01-01"), trip("b", day: "2026-01-01")]).map(\.id) == ["b", "a"])
        #expect(TripsModel.key(account: "a") != TripsModel.key(account: "b"))
    }
}
