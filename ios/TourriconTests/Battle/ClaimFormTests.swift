import Foundation
import Testing
@testable import Tourricon

/// The hike claim's form (Features/Battle/Claim/ClaimModels.swift): the same
/// checks as submit_xp_claim, the estimate of experience, the prefill from
/// the camera, the «exif» for the moderator.
@Suite struct ClaimFormTests {
    /// 18 December 2026, 11:00 in Bishkek.
    let now = Date(timeIntervalSince1970: 1_797_570_000)

    func filled() -> ClaimForm {
        var form = ClaimForm()
        form.place = "Перевал Адыгене"
        form.region = "chui"
        form.hikeDate = BattleDates.bishkekDay(now)
        form.truth = true
        return form
    }

    @Test func aFilledFormHasNoProblems() {
        #expect(filled().problems(now: now).isEmpty)
    }

    @Test func anEmptyFormNamesEveryField() {
        #expect(ClaimForm().problems(now: now) == [.place, .region, .date, .truth])
    }

    @Test func aPlaceOfTheCatalogNeedsNoRegion() {
        var form = filled()
        form.region = ""
        #expect(form.problems(now: now) == [.region])
        form.locationID = "loc-1"
        #expect(form.problems(now: now).isEmpty)
    }

    @Test func thePlaceIsUpTo200Characters() {
        var form = filled()
        form.place = String(repeating: "a", count: 200)
        #expect(form.problems(now: now).isEmpty)
        form.place += "a"
        #expect(form.problems(now: now) == [.placeTooLong])
        form.place = "   "
        #expect(form.problems(now: now) == [.place])
    }

    @Test func theDateIsNotInTheFutureAndNotOlderThanTwoYears() {
        var form = filled()
        form.hikeDate = BattleDates.bishkekDay(now.addingTimeInterval(86_400))
        #expect(form.problems(now: now) == [.dateRange])
        form.hikeDate = ClaimForm.earliestDate(today: now)
        #expect(form.problems(now: now).isEmpty)
        form.hikeDate = BattleDates.bishkekDay(now.addingTimeInterval(-731 * 86_400))
        #expect(form.problems(now: now) == [.dateRange])
        form.hikeDate = "2026-13-40"
        #expect(form.problems(now: now) == [.date])
    }

    @Test func theDayIsBishkeks() {
        // 20:30 UTC on the 17th is already the 18th in Bishkek.
        let lateEvening = Date(timeIntervalSince1970: 1_797_539_400)
        #expect(BattleDates.bishkekDay(lateEvening) == "2026-12-18")
    }

    @Test func aWinterHikeIsInTheWinterMonths() {
        var form = filled()
        form.kind = .winter
        form.hikeDate = "2026-12-05"
        #expect(form.problems(now: now).isEmpty)
        form.hikeDate = "2026-10-05"
        #expect(form.problems(now: now) == [.notWinter])
        form.kind = .peak
        #expect(form.problems(now: now).isEmpty)
    }

    @Test func altitudeAndDaysKeepTheServersBounds() {
        var form = filled()
        form.altitude = "8000"
        form.days = "60"
        #expect(form.problems(now: now).isEmpty)
        form.altitude = "8001"
        form.days = "61"
        #expect(form.problems(now: now) == [.altitude, .days])
        form.altitude = ""
        form.days = "0"
        #expect(form.problems(now: now) == [.days])
    }

    @Test func theStoryIsUpTo1000CharactersAndTheConsentIsNeeded() {
        var form = filled()
        form.description = String(repeating: "я", count: 1001)
        form.truth = false
        #expect(form.problems(now: now) == [.textTooLong, .truth])
    }

    @Test func numberFieldsKeepDigitsOnly() {
        #expect(ClaimForm.digits("3 412 м", max: 4) == "3412")
        #expect(ClaimForm.digits("123456", max: 4) == "1234")
        #expect(ClaimForm.digits("007", max: 2, dropLeadingZeros: true) == "7")
    }

    // MARK: - The prefill

    @Test func theFormIsFilledFromTheShot() {
        let stamp = CaptureStamp(takenAt: now, latitude: 42.5621, longitude: 74.4819, accuracy: 8, altitude: 3411.6, altitudeAccuracy: 5)
        let form = ClaimForm(stamp: stamp)
        #expect(form.hikeDate == "2026-12-18")
        #expect(form.altitude == "3412")
        #expect(form.place.isEmpty)
        #expect(!form.truth)
        #expect(stamp.coordinatesText == "42.5621, 74.4819")
    }

    @Test func anAltitudeOutOfBoundsIsNotPrefilled() {
        let stamp = CaptureStamp(takenAt: now, latitude: nil, longitude: nil, accuracy: nil, altitude: -40, altitudeAccuracy: nil)
        #expect(ClaimForm(stamp: stamp).altitude.isEmpty)
        #expect(stamp.coordinatesText == nil)
    }

    // MARK: - The estimate

    var rules: ClaimRules {
        var rules = ClaimRules()
        rules.base = 50
        rules.tiers = [.init(minAltitude: 5000, amount: 500), .init(minAltitude: 4000, amount: 300), .init(minAltitude: 3000, amount: 150)]
        rules.multidayMinDays = 3
        rules.multidayAmount = 100
        rules.winterAmount = 75
        return rules
    }

    @Test func theEstimateFollowsTheAltitudeTheDaysAndTheWinter() {
        #expect(rules.defaultXp(altitude: nil, days: nil, date: "2026-07-01") == 50)
        #expect(rules.defaultXp(altitude: 2999, days: 1, date: "2026-07-01") == 50)
        #expect(rules.defaultXp(altitude: 3000, days: 1, date: "2026-07-01") == 150)
        #expect(rules.defaultXp(altitude: 4200, days: 3, date: "2026-07-01") == 400)
        #expect(rules.defaultXp(altitude: 5100, days: 4, date: "2026-12-18") == 675)
    }

    @Test func thePayloadCarriesWhatTheServerTakes() {
        var form = filled()
        form.place = "  Озеро Ала-Куль "
        form.altitude = "3560"
        form.description = " было ветрено "
        let stamp = CaptureStamp(takenAt: now, latitude: 42.3, longitude: 78.5, accuracy: 12, altitude: 3560, altitudeAccuracy: 4)
        let payload = ClaimPayload(form: form, userID: "u1", photos: [], stamp: stamp, rules: rules)
        #expect(payload.placeText == "Озеро Ала-Куль")
        #expect(payload.regionCode == "chui")
        #expect(payload.locationID == nil)
        #expect(payload.altitude == 3560)
        #expect(payload.days == nil)
        #expect(payload.description == "было ветрено")
        #expect(payload.estimatedXp == 225)

        form.locationID = "loc-9"
        let linked = ClaimPayload(form: form, userID: "u1", photos: [], stamp: stamp, rules: rules)
        #expect(linked.placeText == nil)
        #expect(linked.regionCode == nil)
        #expect(linked.locationID == "loc-9")
    }

    // MARK: - What the moderator gets

    @Test func theExifCarriesThePlaceTheTimeAndTheAppsMark() {
        let stamp = CaptureStamp(takenAt: now, latitude: 42.5621, longitude: 74.4819, accuracy: 7.6, altitude: 3411.6, altitudeAccuracy: 5)
        let exif = ClaimPhotoMeta.exif(for: stamp, device: "iPhone15,2")
        #expect(exif.date == "2026-12-18T11:00:00")
        #expect(exif.lat == 42.5621)
        #expect(exif.lng == 74.4819)
        #expect(exif.camera == "Tourricon iOS, iPhone15,2, ±8 m, alt 3412 m")
    }

    @Test func theCameraFieldKeepsTheServersLength() {
        let stamp = CaptureStamp(takenAt: now, latitude: nil, longitude: nil, accuracy: 5, altitude: 100, altitudeAccuracy: nil)
        let exif = ClaimPhotoMeta.exif(for: stamp, device: String(repeating: "x", count: 200))
        #expect(exif.camera?.count == 80)
        #expect(exif.lat == nil)
    }

    // MARK: - The server's errors

    @Test func aServerMessageIsSplitIntoCodeAndText() {
        let parsed = BattleError.parse("xp_claims_week_limit: Не больше 5 заявок за 7 дней")
        #expect(parsed.code == "xp_claims_week_limit")
        #expect(parsed.text == "Не больше 5 заявок за 7 дней")
        #expect(BattleError.parse("Что-то сломалось: совсем").code == nil)
        #expect(BattleError.parse("no code here").code == nil)
    }

    @Test func instagramHandlesAreReadLikeOnTheSite() {
        #expect(ContestRules.instagramHandle(" @Tour.Ricon ") == "tour.ricon")
        #expect(ContestRules.instagramHandle("https://www.instagram.com/tourricon/?hl=ru") == "tourricon")
        #expect(ContestRules.instagramHandle("имя") == nil)
        #expect(ContestRules.isInstagramPost("instagram.com/p/Cabc123_-x/"))
        #expect(ContestRules.isInstagramPost("https://www.instagram.com/reel/Cabc123/?igsh=1"))
        #expect(!ContestRules.isInstagramPost("https://instagram.com/tourricon"))
    }
}
