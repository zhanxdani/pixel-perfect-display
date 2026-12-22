package com.tourricon.app.features.hike

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppGraph
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.design.Appearance
import java.io.File
import java.time.LocalDate
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** «В походе» and the ticket: at home, on the morning of the tour, and in the mountains without a network. */
@OptIn(ExperimentalTestApi::class)
class HikeScreensTest : ScreenTest() {
    private fun photo(name: String): String {
        val path = "/photos/$name.jpg"
        answers[path] = MockResponse.Builder().code(200)
            .body(Buffer().write(File("../../public/demo/homes/$name.jpg").readBytes())).build()
        return server.url(path).toString()
    }

    @Before fun trips() {
        now = { bishkek("2027-07-10", "15:20") }
        shadowOf(compose.activity.application).grantPermissions("android.permission.POST_NOTIFICATIONS")
        answer(
            "/rest/v1/rpc/my_tour_tickets",
            """[{"booking_id":"b1","reference":"3F2B8C1E","date":"2027-07-12","people":2,"traveller":"Айгерим Токтогулова",
              "tour":{"slug":"ala-archa","title":"Ала-Арча: ледник Ак-Сай"},"duration_hours":9,
              "meeting":{"place":"Бишкек, площадь Ала-Тоо","time":"07:30","time_zone":"Asia/Bishkek",
                "day_starts_at":"2027-07-11T18:00:00+00:00","starts_at":"2027-07-12T01:30:00+00:00","lat":42.8756,"lng":74.6036},
              "ends_at":"2027-07-12T10:30:00+00:00",
              "organizer":{"name":"Ала-Тоо Трек","phone":"+996 555 123 456","whatsapp":null,"telegram":null},"version":1}]""",
        )
        answer(
            "/rest/v1/bookings",
            """[{"id":"b2","desired_date":"2027-08-03","tours":{"slug":"son-kul","title":"Конный поход на Сон-Куль"}}]""",
        )
        answer(
            "/rest/v1/rpc/get_tour_page",
            """{"tour":{"id":"1","slug":"ala-archa","status":"published","title":"Ала-Арча: ледник Ак-Сай",
              "what_to_bring":["Треккинговые ботинки","Дождевик","Вода, 1,5 литра"],"price_kgs":2500,"duration_hours":9,
              "format":"group","difficulty":"medium","original_language":"ru"},
              "days":[{"day_number":1,"title":"Подъём к водопаду","description":"Тропа вдоль реки, обед на поляне."}],
              "photos":[],"locations":[]}""",
        )
        answer(
            "/rest/v1/rpc/get_hike_guides",
            """{"version":"v1","lang":"ru","ids":["g1","g2","g3"],"guides":[
              {"id":"g1","slug":"layers","category":"clothing","sort_order":1,"title":"Пример: как одеться","lang":"ru",
               "summary":"Короткое описание статьи в одно-два предложения.","cover_url":"${photo("son-kul-1")}",
               "body":[{"type":"paragraph","text":"Пример абзаца."}]},
              {"id":"g2","slug":"backpack","category":"gear","sort_order":1,"title":"Пример: что положить в рюкзак","lang":"ru",
               "summary":"Короткое описание статьи.","body":[{"type":"steps","items":["Первый шаг","Второй шаг"]}]},
              {"id":"g3","slug":"lost","category":"safety","sort_order":1,"title":"Пример: статья о безопасности","lang":"ru",
               "summary":"У статей этого раздела сверху стоит кнопка вызова.","reviewed_by":"Имя проверившего",
               "body":[{"type":"paragraph","text":"Пример абзаца. Настоящий текст владелец пишет в админке сайта."},
                 {"type":"heading","text":"Пример подзаголовка"},{"type":"steps","items":["Пример первого шага","Пример второго шага"]},
                 {"type":"warning","text":"Пример предупреждения: так выглядит заметная плашка."},{"type":"list","items":["Пример пункта"]}]}]}""",
        )
        answer("/api/weather/bishkek", """{"temp":27.4,"min":14,"max":31,"kind":"clear"}""")
    }

    private fun await(text: String) = compose.waitUntilAtLeastOneExists(hasText(text, substring = true), 10_000)

    /** Waits for what the app does by itself. */
    private fun until(done: () -> Boolean) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        done()
    }

    /** The covers come from the server on threads of their own. */
    private fun photosCome() = repeat(15) {
        Thread.sleep(60)
        compose.waitForIdle()
    }

    private fun openTab(session: Session? = person, look: Appearance = Appearance.LIGHT): AppGraph {
        navigator.select(AppTab.HIKE)
        val graph = app(session, look)
        await(if (session == null) "Полезно знать" else "Написать гиду")
        await("Полезно знать")
        photosCome()
        return graph
    }

    private fun openTicket(look: Appearance = Appearance.LIGHT): AppGraph {
        navigator.open(Route.Ticket("b1"))
        val graph = app(person, look)
        compose.waitUntilAtLeastOneExists(hasContentDescription("QR-код билета 3F2B8C1E"), 10_000)
        return graph
    }

    @Test fun theTab() {
        openTab()
        compose.onNodeWithText("Ала-Арча: ледник Ак-Сай").assertExists()
        compose.onNodeWithText("07:30 (по Бишкеку)").assertExists()
        shot("hike")
        compose.onNodeWithText("Тропа вдоль реки", substring = true).performScrollTo()
        shot("hike-checklist")
        compose.onNodeWithText("Пример: статья о безопасности").performScrollTo()
        compose.onNodeWithText("Ждёт ответа").assertExists()
        shot("hike-articles")
    }

    @Test
    @Config(qualifiers = "ru-w1000dp-h700dp-land-xhdpi")
    fun theTabOnATablet() {
        openTab()
        shot("hike-tablet")
    }

    @Test
    @Config(qualifiers = "ky-w360dp-h740dp-xhdpi", fontScale = 1.6f)
    fun theTabInKyrgyzWithLargeText() {
        navigator.select(AppTab.HIKE)
        app(person)
        await("Гидге жазуу")
        shot("hike-ky-large")
        navigator.push(Route.Ticket("b1"))
        await("Билет")
        shot("ticket-ky-large")
    }

    @Test fun onTheMorningOfTheTourTheCardSaysSoInTheDarkToo() {
        now = { bishkek("2027-07-12", "05:10") }
        val graph = openTab(look = Appearance.DARK)
        compose.onNodeWithText("Сбор в 07:30").assertExists()
        assertEquals("b1", graph.hike.day.shown)
        shot("hike-day-dark")
    }

    @Test fun aGuestSeesTheSkyAndTheArticles() {
        openTab(session = null)
        compose.onNodeWithText("Войдите, и здесь появится ваш ближайший тур", substring = true).assertExists()
        shot("hike-guest-articles")
    }

    @Test fun ticksAndTheMeetingTimeStayOnThePhone() {
        openTab()
        compose.onNodeWithText("Отмечено 0 из 4", substring = true).assertExists()
        compose.onNodeWithText("Дождевик").performScrollTo().performClick()
        await("Отмечено 1 из 4")
        compose.onNodeWithText("Дождевик").assertIsOn()
        compose.onNodeWithText("Дождевик").performClick()
        await("Отмечено 0 из 4")
        compose.onNodeWithText("Дождевик").assertIsOff()

        compose.onNodeWithText("Изменить время").performScrollTo().performClick()
        await("Укажите время, которое назвал гид")
        shot("hike-meeting")
        compose.onNodeWithText("Сохранить").performScrollTo().performClick()
        compose.waitForIdle()
        // The person's own time can be taken back, the organizer's cannot.
        compose.onNodeWithText("Изменить время").performScrollTo().performClick()
        await("Убрать время")
        assertTrue(sent.keys.none { "note" in it })
    }

    @Test fun theSearchReadsTheTexts() {
        openTab()
        compose.onNodeWithText("Поиск по статьям").performTextInput("второй шаг")
        await("Пример: что положить в рюкзак")
        compose.onNodeWithText("Пример: как одеться").assertDoesNotExist()
        compose.onNodeWithText("Ала-Арча: ледник Ак-Сай").assertDoesNotExist()
        shot("hike-search")
        // The tab's icon, tapped again, leads back to its start.
        compose.runOnUiThread { navigator.select(AppTab.HIKE) }
        await("Ала-Арча: ледник Ак-Сай")
    }

    @Test fun anArticleAboutSafetyStartsWithTheNumber() {
        openTab()
        compose.onNodeWithText("Пример: статья о безопасности").performScrollTo().performClick()
        await("Позвонить 112")
        compose.onNodeWithContentDescription("Предупреждение. Пример предупреждения", substring = true).assertExists()
        compose.onNodeWithText("Текст проверил: Имя проверившего").assertExists()
        shot("hike-article")
    }

    @Test fun theTicket() {
        openTicket()
        shot("ticket")
        compose.onNodeWithContentDescription("QR-код билета 3F2B8C1E").performClick()
        compose.waitForIdle()
        shot("ticket-code")
        compose.onNodeWithContentDescription("Закрыть").performClick()
        compose.onNodeWithText("Тур на экране блокировки").performScrollTo()
        shot("ticket-more")
    }

    @Test fun aConfirmedBookingLeadsToTheTicket() {
        answer(
            "/rest/v1/bookings",
            """[{"id":"b1","status":"accepted","desired_date":"${LocalDate.now().plusDays(3)}","participants_count":2,
              "tours":{"title":"Ала-Арча: ледник Ак-Сай","slug":"ala-archa","price_kgs":2500,"tour_media":[]}}]""",
        )
        navigator.open(Route.Booking("b1"))
        app(person)
        await("Билет с QR-кодом")
        compose.onNodeWithText("Билет с QR-кодом").performScrollTo().performClick()
        compose.waitUntilAtLeastOneExists(hasContentDescription("QR-код билета 3F2B8C1E"), 10_000)
    }

    @Test fun theTicketInTheDark() {
        openTicket(Appearance.DARK)
        shot("ticket-dark")
    }

    @Test fun theSwitchTakesTheLiveCardAway() {
        now = { bishkek("2027-07-12", "07:00") }
        val graph = openTicket()
        await("Сейчас показывается на экране блокировки.")
        compose.onNode(isToggleable()).performScrollTo()
        compose.onNode(isToggleable()).assertIsOn().performClick()
        until { graph.hike.day.shown == null }
        compose.onNode(isToggleable()).assertIsOff()
        compose.onNode(isToggleable()).performClick()
        until { graph.hike.day.shown == "b1" }
    }

    @Test fun allOfItOpensInTheMountains() {
        val graph = openTab()
        compose.onNodeWithText("Обновлено: ", substring = true).assertExists()
        goOffline()
        await("Сейчас нет сети — показана сохранённая копия.")
        var came: Boolean? = null
        graph.scope.launch { came = graph.hike.refreshTrips(force = true) }
        until { came == false }
        compose.onNodeWithText("Билет с QR-кодом").performScrollTo().performClick()
        compose.waitUntilAtLeastOneExists(hasContentDescription("QR-код билета 3F2B8C1E"), 10_000)
        back()
        compose.onNodeWithText("Пример: как одеться").performScrollTo().performClick()
        await("Пример абзаца.")
    }

    @Test fun aTicketThatIsNotOnThePhoneSaysWhatToDo() {
        navigator.open(Route.Ticket("b1"))
        goOffline()
        app(person)
        await("Билет ещё не сохранён в телефоне")
        shot("ticket-offline")
    }

    @Test fun thereIsNoTicketWithoutAConfirmation() {
        navigator.open(Route.Ticket("b2"))
        app(person)
        await("Билета нет")
    }

    @Test fun theTripsGoWithTheAccount() {
        val graph = openTab()
        compose.runOnUiThread { graph.hike.start() }
        runBlocking { graph.sessions.signOut() }
        await("Войдите, и здесь появится ваш ближайший тур")
        compose.onAllNodesWithText("Ала-Арча: ледник Ак-Сай").onFirst().assertDoesNotExist()
        compose.onNodeWithText("Пример: как одеться").assertExists()
        until { graph.hike.trips.value.isNullOrEmpty() }
    }
}
