package com.tourricon.app

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.waitUntilAtLeastOneExists
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import java.io.File
import java.time.Instant
import mockwebserver3.MockResponse
import okio.Buffer
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The app's pictures on the site's page /app (docs/android-app.md, «Страница /app»):
 * the same four screens in the three languages, with examples in each. They go to
 * build/screenshots as site-<screen>-<language>.png.
 */
@OptIn(ExperimentalTestApi::class)
abstract class SitePictures(private val language: String) : ScreenTest() {
    private fun say(ru: String, en: String, ky: String) = when (language) {
        "en" -> en
        "ky" -> ky
        else -> ru
    }

    private fun photo(name: String): String {
        val path = "/photos/$name.jpg"
        answers[path] = MockResponse.Builder().code(200)
            .body(Buffer().write(File("../../public/demo/homes/$name.jpg").readBytes())).build()
        return server.url(path).toString()
    }

    /** The photos come from the server on threads of their own. */
    private fun photosCome() = repeat(15) {
        Thread.sleep(60)
        compose.waitForIdle()
    }

    private val sonKul get() = say("Конный поход на Сон-Куль", "Horse trek to Son-Kul", "Соң-Көлгө атчан жүрүш")
    private val alaArcha get() = say("Ала-Арча: ледник Ак-Сай", "Ala-Archa: Ak-Sai glacier", "Ала-Арча: Ак-Сай мөңгүсү")
    private val naryn get() = say("Нарынская область", "Naryn Region", "Нарын облусу")

    @Test fun tours() {
        val hikes = say("Походы", "Hiking", "Жөө жүрүш")
        val horses = say("Конные туры", "Horse riding", "Ат туры")
        answer(
            "/rest/v1/rpc/get_tour_cards",
            """[
            {"id":"1","slug":"son-kul","title":"$sonKul","region_name":"$naryn",
             "duration_hours":72,"format":"group","price_kgs":18500,"average_rating":4.8,"total_reviews":12,
             "is_promoted":true,"photos":["${photo("son-kul-1")}"],"published_at":"2026-10-03",
             "region_ids":["naryn"],"category_ids":["horse"]},
            {"id":"2","slug":"karakol","title":"${say("Каракол зимой", "Karakol in winter", "Кышкы Каракол")}",
             "region_name":"${say("Иссык-Кульская область", "Issyk-Kul Region", "Ысык-Көл облусу")}","duration_hours":48,
             "format":"individual","price_kgs":12000,"average_rating":4.5,"total_reviews":3,
             "photos":["${photo("karakol-winter-1")}"],"published_at":"2026-10-02","region_ids":["issyk"],"category_ids":["hike"]},
            {"id":"3","slug":"ala-archa","title":"$alaArcha","region_name":"${say("Чуйская область", "Chüy Region", "Чүй облусу")}",
             "duration_hours":9,"format":"group","price_kgs":2500,"average_rating":0,"total_reviews":0,
             "photos":["${photo("arslanbob-1")}"],"published_at":"2026-10-01","region_ids":["chui"],"category_ids":["hike"]}
            ]""",
        )
        answer(
            "/rest/v1/categories",
            """[{"id":"hike","slug":"hiking","name_ru":"$hikes","name_en":"$hikes","name_ky":"$hikes"},
                {"id":"horse","slug":"horse","name_ru":"$horses","name_en":"$horses","name_ky":"$horses"}]""",
        )
        app(person)
        await(sonKul)
        photosCome()
        shot("site-tours-$language")
    }

    @Test fun ticket() {
        now = { Instant.parse("2027-07-10T09:20:00Z") }
        answer(
            "/rest/v1/rpc/my_tour_tickets",
            """[{"booking_id":"b1","reference":"3F2B8C1E","date":"2027-07-12","people":2,"traveller":"Aigerim",
              "tour":{"slug":"ala-archa","title":"$alaArcha"},"duration_hours":9,
              "meeting":{"place":"${say("Бишкек, площадь Ала-Тоо", "Bishkek, Ala-Too Square", "Бишкек, Ала-Тоо аянты")}",
                "time":"07:30","time_zone":"Asia/Bishkek",
                "day_starts_at":"2027-07-11T18:00:00+00:00","starts_at":"2027-07-12T01:30:00+00:00","lat":42.8756,"lng":74.6036},
              "ends_at":"2027-07-12T10:30:00+00:00",
              "organizer":{"name":"${say("Ала-Тоо Трек", "Ala-Too Trek", "Ала-Тоо Трек")}","phone":"+996 555 123 456",
                "whatsapp":null,"telegram":null},"version":1}]""",
        )
        navigator.select(AppTab.HIKE)
        navigator.open(Route.Ticket("b1"))
        app(person)
        compose.waitUntilAtLeastOneExists(hasContentDescription("3F2B8C1E", substring = true), 10_000)
        shot("site-ticket-$language")
    }

    @Test fun battle() {
        now = { Instant.parse("2026-12-20T09:20:00Z") }
        fun region(code: String, name: String, points: Int, place: Int) =
            """{"code":"$code","names":{"$language":"$name"},"points":$points,"place":$place}"""
        answer(
            "/rest/v1/rpc/get_battle",
            """{"open":true,"season":{"names":{"ru":"Зимний сезон","en":"Winter season","ky":"Кышкы сезон"},
                "starts_at":"2026-12-01T00:00:00Z","ends_at":"2027-02-28T18:00:00Z"},"next":null,
              "regions":[
                ${region("issyk_kul", say("Иссык-Кульская область", "Issyk-Kul Region", "Ысык-Көл облусу"), 18420, 1)},
                ${region("naryn", naryn, 15210, 2)},
                ${region("chui", say("Чуйская область", "Chüy Region", "Чүй облусу"), 14980, 3)},
                ${region("bishkek", say("Бишкек", "Bishkek", "Бишкек"), 9100, 4)},
                ${region("osh", say("Ошская область", "Osh Region", "Ош облусу"), 4300, 5)}],
              "top":[],"me":{"joined":true,"region":"naryn","points":340,"region_place":2,"has_nick":true}}""",
        )
        answer(
            "/rest/v1/rpc/get_my_xp",
            """{"total":1240,"league":"gold","threshold":1000,"next_league":"platinum","next_threshold":2500,"achievements":[]}""",
        )
        answer(
            "/rest/v1/rpc/get_xp_catalog",
            """{"leagues":[{"code":"gold","threshold":1000,"names":{"ru":"Золото","en":"Gold","ky":"Алтын"}},
              {"code":"platinum","threshold":2500,"names":{"ru":"Платина","en":"Platinum","ky":"Платина"}}],"achievements":[]}""",
        )
        answer("/rest/v1/rpc/get_site_flags", """{"xp_claims":true}""")
        navigator.select(AppTab.BATTLE)
        app(person)
        await("240 XP")
        compose.mainClock.advanceTimeBy(2_000)
        shot("site-battle-$language")
    }

    @Test fun passport() {
        now = { Instant.parse("2026-12-20T09:20:00Z") }
        fun stamp(key: String, name: String, region: String, kind: String, day: String) =
            """{"key":"$key","location_id":null,"name":"$name","region":"$region","first_at":"$day","visits":1,"tours":1,"hikes":0,"kind":"$kind"}"""
        answer(
            "/rest/v1/rpc/my_passport",
            """{"stamps":[
                ${stamp("loc:1", say("Сон-Куль", "Son-Kul", "Соң-Көл"), "naryn", "lake", "2026-06-15")},
                ${stamp("loc:3", say("Перевал Тосор", "Tosor Pass", "Тосор ашуусу"), "issyk_kul", "pass", "2026-08-02")},
                ${stamp("loc:4", say("Ала-Куль", "Ala-Kul", "Ала-Көл"), "issyk_kul", "multiday", "2026-08-05")},
                ${stamp("loc:5", say("Пик Учитель", "Uchitel Peak", "Учитель чокусу"), "chui", "peak", "2026-09-12")},
                ${stamp("loc:6", say("Ала-Арча", "Ala-Archa", "Ала-Арча"), "chui", "tent", "2026-09-26")}],
              "regions":[{"code":"naryn","stamps":1,"first_at":"2026-06-15"},{"code":"issyk_kul","stamps":2,"first_at":"2026-08-02"},
                {"code":"chui","stamps":2,"first_at":"2026-09-12"}]}""",
        )
        navigator.open(Route.Passport)
        app(person)
        await(say("Чуйская область", "Chüy Region", "Чүй облусу"))
        compose.mainClock.advanceTimeBy(2_000)
        shot("site-passport-$language")
    }
}

@Config(qualifiers = "ru-w412dp-h874dp-xxhdpi")
class SitePicturesRuTest : SitePictures("ru")

@Config(qualifiers = "en-w412dp-h874dp-xxhdpi")
class SitePicturesEnTest : SitePictures("en")

@Config(qualifiers = "ky-w412dp-h874dp-xxhdpi")
class SitePicturesKyTest : SitePictures("ky")
