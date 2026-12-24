package com.tourricon.app.features.tours

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.design.Appearance
import java.io.File
import java.time.LocalDate
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.robolectric.annotation.Config

/** The way of a tourist: from the search to the request, and the saved copy without a network. */
@OptIn(ExperimentalTestApi::class)
class ToursScreensTest : ScreenTest() {
    private val soon = LocalDate.now().plusDays(12)

    private fun photo(name: String): String {
        val path = "/photos/$name.jpg"
        answers[path] = MockResponse.Builder().code(200)
            .body(Buffer().write(File("../../public/demo/homes/$name.jpg").readBytes())).build()
        return server.url(path).toString()
    }

    @Before fun tours() {
        answer(
            "/rest/v1/rpc/get_tour_cards",
            """[
            {"id":"1","slug":"son-kul","title":"Конный поход на Сон-Куль","region_name":"Нарынская область",
             "duration_hours":72,"format":"group","price_kgs":18500,"average_rating":4.8,"total_reviews":12,
             "is_promoted":true,"photos":["${photo("son-kul-1")}"],"published_at":"2026-10-03",
             "region_ids":["naryn"],"category_ids":["horse"],"location_names":["Сон-Куль"]},
            {"id":"2","slug":"arslanbob","title":"Арсланбоб: водопады и ореховый лес","region_name":"Джалал-Абадская область",
             "duration_hours":9,"format":"group","price_kgs":2500,"average_rating":0,"total_reviews":0,
             "photos":["${photo("arslanbob-1")}"],"published_at":"2026-10-02","region_ids":["jalal"],"category_ids":["hike"]},
            {"id":"3","slug":"karakol","title":"Каракол зимой","region_name":"Иссык-Кульская область","duration_hours":48,
             "format":"individual","price_kgs":0,"average_rating":4.5,"total_reviews":3,
             "photos":["${photo("karakol-winter-1")}"],"published_at":"2026-10-01","region_ids":["issyk"],"category_ids":["hike"]}
            ]""",
        )
        answer(
            "/rest/v1/categories",
            """[{"id":"hike","slug":"hiking","name_ru":"Походы","name_en":"Hiking"},
                {"id":"horse","slug":"horse","name_ru":"Конные туры","name_en":"Horse riding"},
                {"id":"gear","slug":"type-gear","name_ru":"Снаряжение"}]""",
        )
        answer(
            "/rest/v1/regions",
            """[{"id":"jalal","name_ru":"Джалал-Абадская область"},{"id":"issyk","name_ru":"Иссык-Кульская область"},
                {"id":"naryn","name_ru":"Нарынская область"}]""",
        )
        answer("/api/rates", """{"usd":87.5,"eur":95,"kzt":0.19,"rub":1.1,"cny":12}""")
        answer(
            "/rest/v1/rpc/get_tour_page",
            """{"tour":{"id":"1","slug":"son-kul","status":"published","title":"Конный поход на Сон-Куль",
              "short_description":"Три дня верхом к высокогорному озеру и ночь в юрте.",
              "description":"Поднимаемся на джайлоо через перевал Кызарт. Опыт верховой езды не нужен: лошади спокойные, гид рядом.",
              "included":["Лошадь и гид","Ночлег в юртах","Питание"],"not_included":["Дорога до Кочкора"],
              "what_to_bring":["Тёплая куртка","Дождевик"],"requirements":"Вес до 95 кг.","price_kgs":18500,"duration_hours":72,
              "min_participants":2,"max_participants":8,"format":"group","difficulty":"medium","min_age":12,
              "start_point":"Кочкор","end_point":"Кызарт","whatsapp":"996555123456","original_language":"ru"},
              "days":[{"day_number":1,"title":"Кочкор — перевал Кызарт","description":"Знакомимся с лошадьми, 4 часа в седле."},
                      {"day_number":2,"title":"Озеро Сон-Куль","description":"Спускаемся к озеру, ночь в юрте."},
                      {"day_number":3,"title":"Обратно","description":null}],
              "photos":["${photo("son-kul-1")}","${photo("son-kul-2")}"],
              "locations":[{"name":"Сон-Куль","region_name":"Нарынская область"}],
              "organizer":{"id":"org2","slug":"ala-too","display_name":"Ала-Тоо Трек","average_rating":4.8,"total_reviews":12}}""",
        )
        answer(
            "/rest/v1/rpc/get_tour_departures",
            """{"allow_custom_date":true,"departures":[
              {"id":"d1","starts_on":"$soon","seats_left":3,"status":"open","waiting":false},
              {"id":"d2","starts_on":"${soon.plusDays(7)}","seats_left":0,"status":"full","waiting":false},
              {"id":"d3","starts_on":"${soon.plusDays(14)}","seats_left":8,"status":"open","waiting":false}]}""",
        )
        answer(
            "/rest/v1/rpc/tour_reviews",
            """[{"id":"r1","rating":5,"text":"Отличный гид и лошади. Озеро — космос!","author_name":"Айгуль",
                 "created_at":"2026-10-05T08:12:44+00:00","language":"ru","organizer_reply":"Спасибо! Ждём летом."}]""",
        )
        answer("/rest/v1/rpc/tour_like_state", """{"likes":24,"liked":false,"own":false}""")
        answer(
            "/rest/v1/profiles",
            """[{"id":"u","name":"Айгерим Токтогулова","phone":"+996 700 111 222","username":"aigerim","first_name":"Айгерим",
                 "last_name":"Токтогулова","avatar_url":"/a.jpg"}]""",
        )
        answer("/rest/v1/bookings", "[]")
        answer("/rest/v1/rpc/book_departure", "\"b1\"")
    }

    /** The photos come from the server on threads of their own. */
    private fun photosCome() = repeat(15) {
        Thread.sleep(60)
        compose.waitForIdle()
    }

    private fun openCatalogue(session: Session? = null, look: Appearance = Appearance.LIGHT) {
        app(session, look)
        await("Конный поход на Сон-Куль")
        photosCome()
    }

    private fun openPage(session: Session? = person, look: Appearance = Appearance.LIGHT) {
        navigator.open(Route.Tour("son-kul"))
        app(session, look)
        await("Ближайшие выезды")
        photosCome()
    }

    @Test fun catalogue() {
        openCatalogue()
        shot("tours")
        compose.onNodeWithText("Поиск по названию или месту").performTextInput("водопады")
        await("Найдено туров: 1")
        compose.onNodeWithText("Конный поход на Сон-Куль").assertDoesNotExist()
        shot("tours-search")
    }

    @Test fun catalogueDark() {
        openCatalogue(look = Appearance.DARK)
        shot("tours-dark")
    }

    @Test
    @Config(qualifiers = "ru-w1000dp-h700dp-land-xhdpi")
    fun catalogueTablet() {
        openCatalogue()
        shot("tours-tablet")
    }

    @Test
    @Config(qualifiers = "ky-w360dp-h740dp-xhdpi", fontScale = 1.6f)
    fun catalogueLargeText() {
        openCatalogue()
        shot("tours-large-text-ky")
    }

    @Test fun filters() {
        openCatalogue()
        compose.onNodeWithContentDescription("Фильтры").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Нарынская область", useUnmergedTree = false).performClick()
        await("Показать 1")
        shot("tours-filters")
        compose.onNodeWithText("Показать 1", substring = true).performClick()
        await("Найдено туров: 1")
        shot("tours-filtered")
    }

    @Test fun aCatalogueThatDidNotComeIsReadAgain() {
        answer("/rest/v1/rpc/get_tour_cards", "{}", code = 503)
        app()
        await("Не удалось загрузить")
        shot("tours-failed")
        answer("/rest/v1/rpc/get_tour_cards", "[]")
        compose.onNodeWithText("Повторить").performClick()
        await("Туров пока нет")
    }

    @Test fun withoutANetworkTheSavedToursAreOneTapAway() {
        goOffline()
        app()
        await("Нет соединения")
        shot("tours-offline")
        compose.onNodeWithText("Открыть сохранённые туры").performClick()
        await("Сохранённых туров пока нет")
    }

    @Test
    @Config(qualifiers = "en-w412dp-h892dp-xhdpi")
    fun theDatabaseSearchesInEnglish() {
        answer("/rest/v1/rpc/search_tours", """[{"id":"3"}]""")
        app()
        await("Tours found: 3")
        compose.onNodeWithText("Search by tour or place").performTextInput("winter")
        await("Tours found: 1")
        compose.onNodeWithText("Каракол зимой").assertExists()
    }

    @Test
    @Config(qualifiers = "en-w412dp-h892dp-xhdpi")
    fun withoutTheDatabaseThePhoneSearches() {
        answer("/rest/v1/rpc/search_tours", "{}", code = 500)
        app()
        await("Tours found: 3")
        compose.onNodeWithText("Search by tour or place").performTextInput("водопады")
        await("Tours found: 1")
        // The database is asked once the typing stops.
        compose.waitUntil(10_000) {
            compose.waitForIdle()
            sent.containsKey("/rest/v1/rpc/search_tours")
        }
        compose.onNodeWithText("Арсланбоб: водопады и ореховый лес").assertExists()
    }

    @Test fun aTourThatIsGoneSaysSo() {
        answer("/rest/v1/rpc/get_tour_page", "null")
        navigator.open(Route.Tour("son-kul"))
        app()
        await("Все туры")
        shot("tour-missing")
    }

    @Test fun tourPage() {
        openPage()
        shot("tour")
        for ((name, text) in listOf("dates" to "Программа", "programme" to "Включено", "organizer" to "Написать в WhatsApp")) {
            compose.onNodeWithText(text).performScrollTo()
            shot("tour-$name")
        }
    }

    @Test fun tourPageDark() {
        openPage(look = Appearance.DARK)
        shot("tour-dark")
    }

    @Test
    @Config(qualifiers = "ru-w1000dp-h700dp-land-xhdpi")
    fun tourPageTablet() {
        openCatalogue(person)
        compose.onNodeWithText("Конный поход на Сон-Куль").performClick()
        await("Ближайшие выезды")
        photosCome()
        // The list stays, and marks what is open beside it.
        compose.onNode(isSelected() and hasText("Конный поход на Сон-Куль")).assertIsDisplayed()
        compose.onNodeWithText("Каракол зимой").assertExists()
        shot("tour-tablet")
        back()
        compose.onNodeWithText("Ближайшие выезды").assertDoesNotExist()
    }

    /** An open foldable: half for the list, half for the page. */
    @Test
    @Config(qualifiers = "ru-w840dp-h760dp-xhdpi", fontScale = 1.3f)
    fun tourPageOnAFoldable() {
        openPage(look = Appearance.DARK)
        shot("tour-foldable-dark")
    }

    @Test
    @Config(qualifiers = "ky-w360dp-h740dp-xhdpi", fontScale = 1.6f)
    fun tourPageLargeText() {
        navigator.open(Route.Tour("son-kul"))
        app(person)
        await("Конный поход на Сон-Куль")
        photosCome()
        shot("tour-large-text-ky")
        compose.onNodeWithText("Кочкор").performScrollTo()
        shot("tour-facts-large-text-ky")
    }

    @Test fun aGuestSignsInBeforeBooking() {
        openPage(null)
        compose.onAllNodesWithText("Оставить заявку").onLast().performClick()
        compose.waitForIdle()
        shot("tour-sign-in")
        compose.onNodeWithText("Войти").assertExists()
    }

    @Test fun booking() {
        openPage()
        compose.onAllNodesWithText("Оставить заявку").onLast().performClick()
        await("Заявка на тур")
        shot("booking")
        compose.onNodeWithContentDescription("Больше людей").performClick()
        compose.onNodeWithText("Отправить заявку").performScrollTo()
        shot("booking-end")
        compose.onNodeWithText("Отправить заявку").performClick()
        await("Заявка отправлена")
        shot("booking-sent")
        val body = BackendJson.parseToJsonElement(sent.getValue("/rest/v1/rpc/book_departure")).jsonObject
        assertEquals("d1", body.getValue("p_departure_id").jsonPrimitive.content)
        assertEquals("2", body.getValue("participants_count").jsonPrimitive.content)
        assertEquals("+996 700 111 222", body.getValue("contact_phone").jsonPrimitive.content)
        // The database has no default for these: null is sent, not left out.
        assertEquals(JsonNull, body["comment"])
        compose.onNodeWithText("Посмотреть заявку").performClick()
        compose.waitForIdle()
        assertEquals(Route.Booking("b1"), navigator.routes(AppTab.TOURS).last())
    }

    @Test fun aRefusedBookingSaysWhy() {
        answer("/rest/v1/rpc/book_departure", """{"code":"P0001","message":"departure_full: мест нет"}""", code = 400)
        openPage()
        compose.onAllNodesWithText("Оставить заявку").onLast().performClick()
        await("Заявка на тур")
        compose.onNodeWithText("Отправить заявку").performScrollTo().performClick()
        await("На этот выезд мест больше нет.")
    }

    @Test fun aRequestAlreadySentIsShownInsteadOfTheForm() {
        answer("/rest/v1/bookings", """[{"id":"b7"}]""")
        openPage()
        compose.onAllNodesWithText("Оставить заявку").onLast().performClick()
        await("Вы уже отправили заявку")
        compose.onNodeWithText("Посмотреть заявку").performClick()
        compose.waitForIdle()
        assertEquals(Route.Booking("b7"), navigator.routes(AppTab.TOURS).last())
    }

    @Test fun waitingForASeat() {
        answer("/rest/v1/rpc/set_departure_waitlist", "true")
        openPage()
        compose.onNodeWithText("Сообщить, если освободится").performScrollTo().performClick()
        compose.waitUntil(10_000) { sent.containsKey("/rest/v1/rpc/set_departure_waitlist") }
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Сообщить, если освободится").fetchSemanticsNodes().isEmpty()
        }
    }

    @Test fun savedTourOpensWithoutTheServer() {
        openCatalogue()
        compose.onAllNodesWithContentDescription("Сохранить тур").onFirst().performClick()
        compose.waitUntilAtLeastOneExists(hasContentDescription("Убрать из сохранённых"), 10_000)
        photosCome()
        compose.onNodeWithContentDescription("Сохранённые туры").performClick()
        await("Нарынская область · 3")
        photosCome()
        shot("tours-saved")
        goOffline()
        compose.onNodeWithText("Конный поход на Сон-Куль").performClick()
        await("Нет сети: показана сохранённая копия")
        photosCome()
        compose.onNodeWithText("Оставить заявку").assertDoesNotExist()
        shot("tour-saved")
        back()
        compose.onNodeWithContentDescription("Убрать из сохранённых").performClick()
        await("Сохранённых туров пока нет")
        shot("tours-saved-empty")
    }

    private fun answerBookings() {
        val day = LocalDate.now()
        answer(
            "/rest/v1/bookings",
            """[{"id":"b1","status":"accepted","desired_date":"$day","participants_count":2,"comment":"Заберите из отеля",
                 "tours":{"title":"Конный поход на Сон-Куль","slug":"son-kul","price_kgs":18500,
                          "tour_media":[{"url":"${photo("son-kul-1")}","is_cover":true,"sort_order":0}]}},
                {"id":"b2","status":"new","desired_date":"2027-07-12","participants_count":1,
                 "tours":{"title":"Каракол зимой","slug":"karakol","price_kgs":0,"tour_media":[{"url":"${photo("karakol-winter-1")}"}]}},
                {"id":"b3","status":"cancelled","desired_date":"2026-06-01","participants_count":4,
                 "cancel_reason":"Изменились планы","tours":null}]""",
        )
        answer(
            "/rest/v1/rpc/my_booking_organizer_contacts",
            """[{"booking_id":"b1","organizer_name":"Ала-Тоо Трек","phone":"+996 555 123 456","telegram":"@alatoo","whatsapp":"996555123456"}]""",
        )
    }

    @Test fun myBookings() {
        answerBookings()
        navigator.open(Route.MyBookings)
        app(person)
        await("Каракол зимой")
        photosCome()
        shot("bookings")
        compose.onNodeWithText("Конный поход на Сон-Куль").performClick()
        await("Контакты организатора")
        photosCome()
        shot("booking-detail")
        compose.onNodeWithText("Отменить заявку").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Подтвердить").performClick()
        await("Выберите причину")
        compose.onNodeWithText("Не подходят даты").performClick()
        shot("booking-cancel")
        compose.onNodeWithText("Подтвердить").performClick()
        compose.waitUntil(10_000) { sent.containsKey("/rest/v1/rpc/change_booking_status") }
        val body = BackendJson.parseToJsonElement(sent.getValue("/rest/v1/rpc/change_booking_status")).jsonObject
        assertEquals("cancelled", body.getValue("new_status").jsonPrimitive.content)
        assertEquals("Не подходят даты", body.getValue("reason").jsonPrimitive.content)
    }

    /** Trips with company, stays and shops have no screen here: the site's page does, with or without tours. */
    @Test fun otherRequestsAreOnTheSite() {
        answer("/rest/v1/bookings", "[]")
        navigator.open(Route.MyBookings)
        app(person)
        await("Заявок пока нет")
        shot("bookings-empty")
        compose.onNodeWithText("Остальные заявки").performClick()
        assertEquals(Route.Web("/account/bookings"), navigator.routes(AppTab.TOURS).last())
    }

    @Test fun otherRequestsAreUnderTheTours() {
        answerBookings()
        navigator.open(Route.MyBookings)
        app(person)
        await("Каракол зимой")
        compose.onNodeWithText("Компанией, отели и магазины — на сайте").assertIsDisplayed()
        compose.onNodeWithText("Остальные заявки").performClick()
        assertEquals(Route.Web("/account/bookings"), navigator.routes(AppTab.TOURS).last())
    }

    @Test fun myBookingsDark() {
        answerBookings()
        navigator.open(Route.MyBookings)
        app(person, Appearance.DARK)
        await("Каракол зимой")
        photosCome()
        shot("bookings-dark")
    }
}
