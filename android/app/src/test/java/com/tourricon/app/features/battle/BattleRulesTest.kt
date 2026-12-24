package com.tourricon.app.features.battle

import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.features.battle.BattleRules.Ago
import com.tourricon.app.features.battle.BattleRules.Audience
import java.time.Instant
import java.time.LocalDate
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the app decides about the battle and a hike by itself. */
class BattleRulesTest {
    private val now = Instant.parse("2026-12-20T05:00:00Z")
    private fun at(text: String) = Instant.parse(text)

    /** As the site and the iPhone app count them (docs/battle.md, «Сколько осталось»). */
    @Test fun daysOfASeasonAreWholeOnes() {
        // The last night: the calendar says «tomorrow», and less than a day is left.
        assertEquals(0, BattleRules.daysLeft(at("2026-12-21T04:59:00Z"), now))
        assertEquals(1, BattleRules.daysLeft(at("2026-12-21T05:00:00Z"), now))
        assertEquals(11, BattleRules.daysLeft(at("2027-01-01T04:59:00Z"), now))
        assertEquals(12, BattleRules.daysLeft(at("2027-01-01T05:00:00Z"), now))
        assertNull(BattleRules.daysLeft(now, now))
    }

    @Test fun hikesAreTakenByTheFlag() {
        fun flag(json: String) = BattleRules.claims(BackendJson.decodeFromString<JsonObject>(json))
        assertEquals(Audience.ALL, flag("""{"xp_claims":true}"""))
        assertEquals(Audience.NOBODY, flag("""{"xp_claims":false}"""))
        assertEquals(Audience.STAFF, flag("""{"xp_claims":{"audience":"staff"}}"""))
        assertEquals(Audience.ALL, flag("""{"xp_claims":{"audience":"percent","percent":20}}"""))
        assertEquals(Audience.NOBODY, flag("""{"xp_claims":{"audience":"moon"}}"""))
        assertEquals(Audience.NOBODY, flag("{}"))
        assertEquals(Audience.NOBODY, BattleRules.claims(null))
    }

    @Test fun onlyAHigherLeagueIsCelebrated() {
        val leagues = listOf(League("a", 0), League("b", 500), League("c", 1500))
        assertTrue(BattleRules.isPromotion("a", "b", leagues))
        assertFalse(BattleRules.isPromotion("b", "a", leagues))
        assertFalse(BattleRules.isPromotion(null, "b", leagues))
        assertFalse(BattleRules.isPromotion("gone", "b", leagues))
    }

    @Test fun howLongAgo() {
        assertEquals(Ago(Ago.Unit.NOW, 0), BattleRules.ago(now.minusSeconds(20), now))
        // A phone's clock behind the server's.
        assertEquals(Ago(Ago.Unit.NOW, 0), BattleRules.ago(now.plusSeconds(90), now))
        assertEquals(Ago(Ago.Unit.MINUTES, 5), BattleRules.ago(now.minusSeconds(330), now))
        assertEquals(Ago(Ago.Unit.HOURS, 23), BattleRules.ago(now.minusSeconds(86_000), now))
        assertEquals(Ago(Ago.Unit.DAYS, 2), BattleRules.ago(now.minusSeconds(200_000), now))
    }

    @Test fun theWayToTheNextLeague() {
        val xp = MyXp(total = 750, league = "b", threshold = 500, nextLeague = "c", nextThreshold = 1500)
        assertEquals(0.25f, xp.progress, 0.001f)
        assertEquals(750, xp.left)
        assertEquals(1f, MyXp(total = 9000, league = "z", threshold = 8000).progress, 0f)
        assertNull(MyXp(total = 9000).left)
    }

    @Test fun aRuleKeepsItsNumbersAsWords() {
        val rule = BackendJson.decodeFromString<XpRule>(
            """{"code":"claim_winter","amount":30,"kind":"claim","params":{"months":[12,1,2],"min_altitude":3000,"deep":{"a":1}}}""",
        )
        assertEquals("12 / 1 / 2", rule.params["months"])
        assertEquals(3000, rule.number("min_altitude"))
        assertEquals(listOf(12, 1, 2), rule.numbers("months"))
        assertNull(rule.number("deep"))
    }

    // The medal in space

    /** Where a point of the medal lands. */
    private fun FloatArray.at(x: Float, y: Float): Pair<Float, Float> {
        val w = this[6] * x + this[7] * y + this[8]
        return (this[0] * x + this[1] * y + this[2]) / w to (this[3] * x + this[4] * y + this[5]) / w
    }

    @Test fun aMedalTurnsAroundItsMiddle() {
        val straight = medalPlace(200f, 0f, 0f, 0f)
        assertEquals(200f, straight.at(200f, 0f).first, 0.01f)
        val turned = medalPlace(200f, 60f, 0f, 0f)
        assertEquals(100f, turned.at(100f, 100f).first, 0.01f)
        val width = turned.at(200f, 100f).first - turned.at(0f, 100f).first
        assertTrue("$width", width in 90f..125f)
        assertTrue(MedalMotion.showsFace(60f, 0f))
        assertFalse(MedalMotion.showsFace(120f, 0f))
    }

    // A hike

    private val rules = BackendJson.decodeFromString<List<XpRule>>(
        """[{"code":"claim_base","amount":40,"kind":"claim"},
            {"code":"claim_3000","amount":80,"kind":"claim","params":{"min_altitude":3000}},
            {"code":"claim_4000","amount":120,"kind":"claim","params":{"min_altitude":4000}},
            {"code":"claim_multiday","amount":50,"kind":"claim","params":{"min_days":3}},
            {"code":"claim_winter","amount":30,"kind":"claim","params":{"months":[12,1,2]}}]""",
    )

    @Test fun theEstimateIsTheDatabasesSum() {
        val xp = ClaimXp(rules)
        val summer = LocalDate.parse("2026-07-10")
        assertEquals(40, xp.estimate(null, null, summer))
        assertEquals(40, xp.estimate(2999, 2, summer))
        assertEquals(80, xp.estimate(3000, null, summer))
        assertEquals(170, xp.estimate(4100, 3, summer))
        assertEquals(150, xp.estimate(4100, null, LocalDate.parse("2026-12-10")))
        assertEquals(0, ClaimXp(emptyList()).estimate(4100, 5, summer))
    }

    private val good = ClaimForm(place = "Пик Учитель", placeId = "l1", date = "2026-12-19", altitude = "4540", truth = true)
    private fun problems(form: ClaimForm) = form.problems(now, ClaimXp(rules).winterMonths)

    @Test fun theFormChecksWhatTheServerWould() {
        assertEquals(emptyList<ClaimForm.Problem>(), problems(good))
        assertEquals(
            listOf(ClaimForm.Problem.PLACE, ClaimForm.Problem.REGION, ClaimForm.Problem.DATE, ClaimForm.Problem.TRUTH),
            problems(ClaimForm()),
        )
        assertEquals(listOf(ClaimForm.Problem.REGION), problems(good.copy(placeId = null)))
        assertEquals(emptyList<ClaimForm.Problem>(), problems(good.copy(placeId = null, region = "chui")))
        assertEquals(listOf(ClaimForm.Problem.PLACE_TOO_LONG), problems(good.copy(place = "я".repeat(201))))
        assertEquals(listOf(ClaimForm.Problem.ALTITUDE), problems(good.copy(altitude = "8001")))
        assertEquals(listOf(ClaimForm.Problem.DAYS), problems(good.copy(days = "0")))
        assertEquals(listOf(ClaimForm.Problem.TEXT_TOO_LONG), problems(good.copy(text = "я".repeat(1001))))
        assertEquals(listOf(ClaimForm.Problem.NOT_WINTER), problems(good.copy(kind = HikeKind.WINTER, date = "2026-07-01")))
        // Tomorrow, and more than two years ago.
        assertEquals(listOf(ClaimForm.Problem.DATE_RANGE), problems(good.copy(date = "2026-12-21")))
        assertEquals(listOf(ClaimForm.Problem.DATE_RANGE), problems(good.copy(date = "2024-12-19")))
        assertEquals(emptyList<ClaimForm.Problem>(), problems(good.copy(date = "2024-12-20")))
    }

    @Test fun theFormTakesTheDayAndTheHeightFromTheCamera() {
        val form = ClaimForm.of(HikeStamp(at("2026-12-19T19:30:00Z"), 42.5, 74.4, 8, 3612))
        assertEquals("2026-12-20", form.date)
        assertEquals("3612", form.altitude)
        assertEquals("", ClaimForm.of(HikeStamp(now, altitude = -20)).altitude)
        assertEquals("4540", ClaimForm.digits("4 540 м", 4))
    }

    @Test fun thePhotoSaysWhereItWasMade() {
        val stamp = HikeStamp(at("2026-12-19T19:30:05Z"), 42.56214, 74.48192, 8, 3612)
        val exif = PhotoExif.of(stamp, "Pixel 9")
        assertEquals("2026-12-20T01:30:05", exif.date)
        assertEquals("Tourricon Android, Pixel 9, ±8 m, alt 3612 m", exif.camera)
        assertEquals("42.5621, 74.4819", stamp.place)
        assertNull(HikeStamp(now).place)
        assertEquals(80, PhotoExif.of(stamp, "x".repeat(200)).camera.length)
    }

    @Test fun placesAreFoundByTheirNames() {
        val places = listOf(
            HikePlace("1", "Озеро Ала-Куль", "Ala-Kul lake", Names(ky = "Ала-Көл")),
            HikePlace("2", "Ала-Арча", "Ala-Archa"),
            HikePlace("3", "Сон-Куль", "Song-Kul"),
        )
        assertEquals(emptyList<String>(), HikePlace.suggest(places, "а", "ru").map { it.id })
        assertEquals(listOf("2", "1"), HikePlace.suggest(places, "ала", "ru").map { it.id })
        assertEquals(listOf("3"), HikePlace.suggest(places, "song", "en").map { it.id })
        assertTrue(places[0].isCalled(" ала-көл ", "ky"))
        assertTrue(places[0].isCalled("озеро ала-куль", "ky"))
        assertFalse(places[1].isCalled("Ала", "ru"))
        assertEquals("Ала-Арча", places[1].name("ky"))
    }
}
