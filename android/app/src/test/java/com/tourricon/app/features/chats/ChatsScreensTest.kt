package com.tourricon.app.features.chats

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isOn
import androidx.compose.ui.test.onAllNodesWithContentDescription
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
import java.time.Instant
import mockwebserver3.MockResponse
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** «Чаты»: the list, a conversation, the bell and the settings of the notifications. */
class ChatsScreensTest : ScreenTest() {
    private val safety = """{"reports_from":null,"muted_until":null,"muted_auto":false,"warned_at":null}"""

    private fun photo(name: String): String {
        val path = "/photos/$name.jpg"
        answers[path] = MockResponse.Builder().code(200)
            .body(Buffer().write(File("../../public/demo/homes/$name.jpg").readBytes())).build()
        return server.url(path).toString()
    }

    @Before fun server() {
        now = { Instant.parse("2027-07-10T09:20:00Z") }
        shadowOf(compose.activity.application).grantPermissions("android.permission.POST_NOTIFICATIONS")
        answer("/rest/v1/rpc/my_team_unread", """{"unread":0,"last_at":null,"last":null}""")
        answer(
            "/rest/v1/rpc/my_booking_chats",
            """[{"booking_id":"b1","role":"tourist","tour":{"slug":"ala-archa","title":"Ала-Арча: ледник Ак-Сай"},
                "other":{"name":"Ала-Тоо Трек","avatar":"${photo("son-kul-1")}"},
                "last":{"body":"Встречаемся в 07:30 у фонтана. Возьмите дождевик и воду.","mine":false},
                "last_at":"2027-07-10T08:41:00Z","unread":2},
              {"booking_id":"b2","role":"tourist","tour":{"slug":"son-kul","title":"Конный поход на Сон-Куль"},
                "other":{"name":"Кочевник Тур"},"last":{"body":"Спасибо, ждём подтверждения","mine":true},
                "last_at":"2027-07-09T10:00:00Z","unread":0}]""",
        )
        answer(
            "/rest/v1/rpc/my_friend_chats",
            """[{"other":{"id":"f1","username":"aizhan","name":"Айжан Осмонова"},"last":{"body":"Едем на Ала-Куль в августе?","mine":false},
                "last_at":"2027-07-05T10:00:00Z","unread":0}]""",
        )
        answer("/rest/v1/rpc/my_chat_unread", """{"tourist":2,"organizer":0}""")
        answer("/rest/v1/rpc/my_friend_unread", """{"total":0}""")
        answer("/rest/v1/rpc/social_badge_counts", """{"unread":1}""")
        answer("/rest/v1/rpc/my_chat_safety", safety)
        chat()
        answer("/rest/v1/rpc/my_team_chat", """{"team_read_at":null,"messages":[]}""")
        answer(
            "/rest/v1/rpc/my_notifications",
            """{"items":[
              {"id":"n1","kind":"trip_invite","created_at":"2027-07-10T07:10:00Z","read_at":null,"actor":{"first_name":"Айжан","username":"aizhan"},
                "tour":{"slug":"son-kul","title":"Конный поход на Сон-Куль"},"trip":{"code":"abc"}},
              {"id":"n2","kind":"xp","created_at":"2027-07-09T07:10:00Z","read_at":"2027-07-09T08:00:00Z",
                "data":{"event":"achievement_unlocked","achievement":{"ru":"Первая вершина"},"bonus":50,"path":"/account/xp"}},
              {"id":"n3","kind":"seat_free","created_at":"2027-07-02T07:10:00Z","read_at":"2027-07-02T08:00:00Z",
                "tour":{"slug":"ala-archa","title":"Ала-Арча: ледник Ак-Сай"},"data":{"starts_on":"2027-07-18","departure_id":"d1"}}],
              "next":"2027-07-02T07:10:00Z"}""",
        )
        answer(
            "/rest/v1/rpc/my_app_push_status",
            """{"prefs":{"bookings":true,"chat":true,"trips":true,"xp":false,"battle":false},"xp_master":true,
              "sending":["bookings","chat","trips","xp","battle"],"devices":1,"this_device":false,"android_ready":false}""",
        )
    }

    private fun chat(open: Boolean = true, more: String = "") = answer(
        "/rest/v1/rpc/booking_chat",
        """{"role":"tourist","open":$open,"blocked":false,"other":{"name":"Ала-Тоо Трек","avatar":null},"other_read_at":"2027-07-09T13:00:00Z",
          "messages":[
            {"id":"m1","mine":false,"body":"Здравствуйте! Заявку получили, место есть.","created_at":"2027-07-09T11:20:00Z"},
            {"id":"m2","mine":true,"body":"Отлично. Нужны ли свои кошки?","created_at":"2027-07-09T12:02:00Z"},
            {"id":"m3","mine":false,"body":"Нет, выдаём на месте. Предоплату можно перевести на карту.","created_at":"2027-07-10T08:39:00Z","flags":["card"]},
            {"id":"m4","mine":false,"body":"Встречаемся в 07:30 у фонтана. Возьмите дождевик и воду.","created_at":"2027-07-10T08:41:00Z"}$more]}""",
    )

    private fun openTab(session: Session? = person, look: Appearance = Appearance.LIGHT): AppGraph {
        navigator.select(AppTab.CHATS)
        val graph = app(session, look)
        await(if (session == null) "Войдите, чтобы переписываться" else "Кочевник Тур")
        return graph
    }

    private fun openChat(look: Appearance = Appearance.LIGHT): AppGraph {
        navigator.open(Route.BookingChat("b1", organizer = false))
        val graph = app(person, look)
        await("Встречаемся в 07:30")
        return graph
    }

    /** The queue and the sections work as in the app itself. */
    private fun AppGraph.works() = compose.runOnUiThread { start() }

    @Test fun theList() {
        openTab()
        compose.onNodeWithText("Команда Tourricon").assertExists()
        compose.onNodeWithText("Вы: Спасибо, ждём подтверждения").assertExists()
        // Three things wait: two messages and one of the bell.
        await("Уведомления · 1")
        until { navigator.badge(AppTab.CHATS) == 3 }
        repeat(10) {
            Thread.sleep(50)
            compose.waitForIdle()
        }
        shot("chats")
        compose.onNodeWithText("Айжан Осмонова").performClick()
        assertEquals(listOf(Route.Chat("aizhan")), navigator.routes(AppTab.CHATS))
    }

    @Test fun theListInTheDark() {
        openTab(look = Appearance.DARK)
        shot("chats-dark")
    }

    @Test fun aGuestIsAskedToSignIn() {
        openTab(session = null)
        shot("chats-guest")
    }

    @Test
    @Config(qualifiers = "ru-w1000dp-h700dp-land-xhdpi")
    fun onATabletTheConversationStandsBesideTheList() {
        openTab()
        compose.onNodeWithText("Выберите переписку слева").assertExists()
        compose.onNodeWithText("Кочевник Тур").performClick()
        await("Нужны ли свои кошки")
        compose.onNodeWithText("Айжан Осмонова").assertExists()
        assertEquals(1, navigator.routes(AppTab.CHATS).size)
        shot("chats-tablet")
        back()
        compose.onNodeWithText("Выберите переписку слева").assertExists()
    }

    @Test fun theConversation() {
        openChat()
        compose.onNodeWithText("Платите только после того", substring = true).assertExists()
        compose.onNodeWithText("Прочитано").assertExists()
        until { sent.containsKey("/rest/v1/rpc/booking_chat_read") }
        shot("chat")
    }

    @Test fun theConversationInTheDark() {
        openChat(Appearance.DARK)
        shot("chat-dark")
    }

    @Test
    @Config(qualifiers = "ky-w360dp-h740dp-xhdpi", fontScale = 1.6f)
    fun inKyrgyzWithLargeText() {
        navigator.select(AppTab.CHATS)
        app(person)
        await("Кочевник Тур")
        shot("chats-ky-large")
        navigator.push(Route.BookingChat("b1", organizer = false))
        await("Встречаемся в 07:30")
        shot("chat-ky-large")
    }

    @Test fun theTeamsConversationIsEmptyAtFirst() {
        navigator.open(Route.Chat("team"))
        app(person)
        await("Напишите нам: ответим здесь")
        compose.onNodeWithContentDescription("Пожаловаться").assertDoesNotExist()
        shot("chat-team")
    }

    @Test fun aMessageLeavesAtOnceAndOnce() {
        val graph = openChat()
        graph.works()
        answer("/rest/v1/rpc/send_booking_message_once", """{"id":"m5","mine":true,"body":"Хорошо, буду","created_at":"2027-07-10T09:20:00Z"}""")
        chat(more = """,{"id":"m5","mine":true,"body":"Хорошо, буду","created_at":"2027-07-10T09:20:00Z"}""")
        compose.onNodeWithContentDescription("Отправить").assertIsNotEnabled()
        compose.onNodeWithContentDescription("Сообщение…").performTextInput("  Хорошо, буду ")
        compose.onNodeWithContentDescription("Отправить").performClick()
        until { sent.containsKey("/rest/v1/rpc/send_booking_message_once") }
        val body = sent.getValue("/rest/v1/rpc/send_booking_message_once")
        assertTrue(body, """"p_booking":"b1","p_body":"Хорошо, буду","p_client_id":""" in body)
        await("Хорошо, буду")
        until { graph.chats.messages.pending.value.isEmpty() }
        compose.onNodeWithText("Хорошо, буду").assertExists()
        compose.onNodeWithText("Отправляется…").assertDoesNotExist()
        // The senders of the site are told, so that the other side hears of it now.
        until { sent.containsKey("/functions/v1/push-notify") }
    }

    @Test fun aRefusedMessageSaysWhy() {
        val graph = openChat()
        graph.works()
        answer("/rest/v1/rpc/send_booking_message_once", """{"blocked":"fraud"}""")
        compose.onNodeWithContentDescription("Сообщение…").performTextInput("Скиньте код из SMS")
        compose.onNodeWithContentDescription("Отправить").performClick()
        await("оно похоже на мошенничество")
        shot("chat-refused")
        compose.onNodeWithText("Удалить").performClick()
        until { graph.chats.messages.pending.value.isEmpty() }
        compose.onNodeWithText("Скиньте код из SMS").assertDoesNotExist()
    }

    @Test fun inTheMountainsItIsReadAndAnswered() {
        val graph = openTab()
        graph.works()
        compose.onNodeWithText("Ала-Тоо Трек").performClick()
        await("Нужны ли свои кошки")
        until { sent.containsKey("/rest/v1/rpc/booking_chat_read") }
        goOffline()
        await("Нет сети. Показана сохранённая переписка")
        compose.onNodeWithContentDescription("Сообщение…").performTextInput("Идём обратно")
        compose.onNodeWithContentDescription("Отправить").performClick()
        await("Отправится, когда появится связь")
        shot("chat-offline")
        // Another opening reads the phone's copy.
        compose.runOnUiThread { navigator.back() }
        await("Ваш ответ уйдёт, когда появится связь")
        navigator.push(Route.BookingChat("b1", organizer = false))
        await("Возьмите дождевик и воду")
        compose.onNodeWithText("Идём обратно").assertExists()
    }

    @Test fun aClosedOneIsOnlyRead() {
        chat(open = false)
        openChat()
        compose.onNodeWithText("Заявка закрыта: переписку можно только читать.").assertExists()
        compose.onNodeWithContentDescription("Отправить").assertDoesNotExist()
    }

    @Test fun aReportAndThenABlock() {
        answer(
            "/rest/v1/rpc/friend_chat",
            """{"other":{"id":"f1","username":"aizhan","name":"Айжан Осмонова"},"can_write":true,"other_read_at":null,
              "messages":[{"id":"1","mine":false,"body":"Переведи денег","created_at":"2027-07-10T08:39:00Z","flags":["money"]}]}""",
        )
        navigator.open(Route.Chat("aizhan"))
        app(person)
        await("Переведи денег")
        until { compose.onAllNodesWithContentDescription("Пожаловаться").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithContentDescription("Пожаловаться").performClick()
        await("Пожаловаться на переписку")
        shot("chat-report")
        answer("/rest/v1/rpc/report_chat", """{"code":"P0001","message":"chat_report_duplicate: Уже есть"}""", code = 400)
        compose.onNodeWithText("Отправить жалобу").performScrollTo().performClick()
        await("Вы уже пожаловались")
        answers.remove("/rest/v1/rpc/report_chat")
        compose.onNodeWithText("Отправить жалобу").performScrollTo().performClick()
        await("Жалоба отправлена")
        assertTrue(""""p_kind":"friend","p_ref":"aizhan","p_reason":"fraud"""" in sent.getValue("/rest/v1/rpc/report_chat"))
        compose.onNodeWithText("Заблокировать").performScrollTo().performClick()
        until { navigator.routes(AppTab.CHATS).isEmpty() }
        assertEquals("""{"other":"f1"}""", sent["/rest/v1/rpc/block_user"])
    }

    @Test fun theBell() {
        openTab()
        await("Уведомления · 1")
        compose.onNodeWithText("Уведомления · 1").performClick()
        await("Айжан зовёт в поездку «Конный поход на Сон-Куль»")
        compose.onNodeWithText("Новое достижение «Первая вершина» · +50 XP").assertExists()
        shot("bell")
        compose.onNodeWithText("Прочитать все").performClick()
        until { sent["/rest/v1/rpc/mark_notifications_read"] == """{"p_ids":null}""" }
        compose.onNodeWithText("Прочитать все").assertDoesNotExist()
        compose.onNodeWithText("Освободилось место: «Ала-Арча: ледник Ак-Сай», 18 июля").performClick()
        until { navigator.routes(AppTab.TOURS) == listOf(Route.Tour("ala-archa", "d1")) }
    }

    @Test fun theSettingsOfTheNotifications() {
        navigator.open(Route.NotificationSettings)
        app(person)
        await("О чём сообщать")
        await("Батл областей")
        compose.onNodeWithText("Приложение само проверяет новости", substring = true).assertExists()
        shot("notifications")
        compose.onNodeWithText("Опыт").performScrollTo()
        compose.onNodeWithText("Опыт").assertIsOff()
        answer(
            "/rest/v1/rpc/set_app_push_prefs",
            """{"prefs":{"bookings":true,"chat":true,"trips":true,"xp":true},"sending":["bookings","chat","trips","xp","battle"]}""",
        )
        compose.onNodeWithText("Опыт").performClick()
        // The switch turns with the answer, not with the question.
        until { compose.onAllNodes(hasText("Опыт") and isOn()).fetchSemanticsNodes().isNotEmpty() }
        assertEquals("""{"p_xp":true}""", sent["/rest/v1/rpc/set_app_push_prefs"])
        compose.onNodeWithText("Выключить на этом телефоне").performScrollTo().performClick()
        await("Включить уведомления")
        compose.onNodeWithText("О чём сообщать").assertDoesNotExist()
        shot("notifications-off")
    }

    /** The site's switch of experience is over the battle too: neither says it is on when nothing comes. */
    @Test fun withTheExperienceOffOnTheSiteTheBattleIsHeldToo() {
        answer(
            "/rest/v1/rpc/my_app_push_status",
            """{"prefs":{"bookings":true,"chat":true,"trips":true,"xp":true,"battle":true},"xp_master":false,
              "sending":["bookings","chat","trips","xp","battle"],"devices":1,"this_device":false,"android_ready":false}""",
        )
        navigator.open(Route.NotificationSettings)
        app(person)
        await("О чём сообщать")
        await("Батл областей")
        compose.onNodeWithText("Опыт").performScrollTo().assertIsNotEnabled()
        compose.onNodeWithText("Батл областей").performScrollTo().assertIsNotEnabled()
        compose.onNodeWithText("Заявки").performScrollTo().assertIsEnabled()
        compose.onNodeWithText("Уведомления об опыте и батле выключены", substring = true).assertExists()
    }

    @Test fun theAppOffersNotificationsAfterTheFirstMessage() {
        shadowOf(compose.activity.application).denyPermissions("android.permission.POST_NOTIFICATIONS")
        val manager = compose.activity.getSystemService(android.app.NotificationManager::class.java)
        shadowOf(manager).setNotificationsEnabled(false)
        openChat()
        compose.onNodeWithText("Сообщить, когда организатор ответит?").assertDoesNotExist()
        compose.onNodeWithContentDescription("Сообщение…").performTextInput("Буду")
        compose.onNodeWithContentDescription("Отправить").performClick()
        await("Сообщить, когда организатор ответит?")
        shot("chat-offer")
        compose.onNodeWithText("Не сейчас").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Сообщить, когда организатор ответит?").assertDoesNotExist()
    }
}
