package com.tourricon.app.features.chats

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.app.RouteTarget
import com.tourricon.app.core.backend.BackendJson
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What a notification says and where it leads, and the same for the things of the bell. */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, qualifiers = "ru")
class NoticesTest {
    private val context: Application = ApplicationProvider.getApplicationContext()

    private fun pushed(kind: String, route: String, path: String = "/account", vararg more: Pair<String, String>) =
        Notice.of(mapOf("id" to "1", "kind" to kind, "title" to "Т", "body" to "С", "route" to route, "path" to path) + more)

    private fun to(route: Route) = RouteTarget.To(route)
    private fun item(json: String) = BackendJson.decodeFromString<FeedItem>(json)

    /** The payloads of supabase/functions/_shared/fcm.ts. */
    @Test fun aPushOpensItsScreen() {
        val chat = pushed("chat_message", """{"name":"chat","booking_id":"B1","role":"organizer"}""", "/account/bookings", "thread" to "chat:B1")
        assertEquals(NewsKind.CHAT, chat?.kind)
        assertEquals("chat:B1", chat?.tag)
        assertEquals(to(Route.BookingChat("B1", organizer = true)), chat?.target)
        assertEquals(ChatKey.booking("b1"), chat?.chat)
        assertEquals(to(Route.Booking("b1")), pushed("booking_accepted", """{"name":"booking","booking_id":"b1"}""")?.target)
        assertEquals(to(Route.Web("/organizer/bookings?id=b1")), pushed("booking_new", """{"name":"organizer_booking","booking_id":"b1"}""")?.target)
        val seat = pushed("seat_free", """{"name":"tour","slug":"ala-archa","departure_id":"d1"}""")
        assertEquals(NewsKind.TRIPS to to(Route.Tour("ala-archa", "d1")), seat?.kind to seat?.target)
        assertEquals(to(Route.NotificationSettings), pushed("test", """{"name":"settings"}""")?.target)
        val battle = pushed("xp", """{"name":"battle"}""", "/battle")
        assertEquals(NewsKind.BATTLE to RouteTarget.Tab(AppTab.BATTLE), battle?.kind to battle?.target)
    }

    @Test fun aPushThisVersionDoesNotKnowOpensItsPage() {
        assertEquals(to(Route.Tour("son-kul")), pushed("new_thing", """{"name":"new_thing"}""", "/tours/son-kul")?.target)
        assertEquals(to(Route.Tour("son-kul")), pushed("new_thing", "not json", "/tours/son-kul")?.target)
        // An address elsewhere is not followed.
        assertEquals(RouteTarget.Tab(AppTab.CHATS), pushed("new_thing", "{}", "//evil.example/x")?.target)
        assertNull(Notice.of(mapOf("kind" to "test")))
    }

    /** A tap comes back as a link: it must lead to the same place. */
    @Test fun theLinkOfANoticeLeadsToItsScreen() {
        for (route in listOf(
            Route.BookingChat("b1", organizer = false), Route.Booking("b1"), Route.Tour("ala-archa", "d1"), Route.NotificationSettings,
        )) {
            val notice = Notice(NewsKind.CHAT, "", "", "", RouteTarget.To(route))
            assertEquals(route, (com.tourricon.app.app.RouteParser.parse(notice.path) as RouteTarget.To).route)
        }
    }

    @Test fun thePhonesOwnWordsAreTheServers() {
        val message = context.notice(
            BookingChatItem("b1", "tourist", BookingChatItem.Tour("ala-archa", "Ала-Арча"), BookingChat.Other("Ала-Тоо Трек"), LastMessage("Да"), unread = 2),
        )
        assertEquals("Новое сообщение по заявке", message.title)
        // Never the text of the message itself: the screen may be seen by others.
        assertEquals("Ала-Тоо Трек · «Ала-Арча»", message.text)
        fun news(status: String) = context.notice(
            BookingNews(status, Instant.EPOCH, BookingNews.Booking("b1", "2027-07-12", BookingChatItem.Tour("ala-archa", "Ала-Арча"))),
        )
        assertEquals("Организатор подтвердил вашу заявку на «Ала-Арча», 12 июля.", news("accepted").text)
        assertEquals("Заявка отклонена", news("rejected").title)
        assertEquals("Поездка «Ала-Арча» 12 июля отменена. Причина — в заявке.", news("cancelled").text)
        assertEquals("booking:b1", news("cancelled").tag)
        val seat = context.notice(
            item(
                """{"id":"1","kind":"seat_free","created_at":"2027-07-01T00:00:00Z","tour":{"slug":"ala-archa","title":"Ала-Арча"},
                  "data":{"starts_on":"2027-07-12","departure_id":"d1"}}""",
            ),
        )
        assertEquals("На «Ала-Арча» 12 июля снова можно записаться — пока место не заняли.", seat?.text)
        assertEquals(to(Route.Tour("ala-archa", "d1")), seat?.target)
        // Two things of the experience are two notices.
        val xp = listOf("1", "2").map {
            context.notice(item("""{"id":"$it","kind":"xp","created_at":"2027-07-01T00:00:00Z","data":{"event":"league_up","league":{"ru":"Барс"}}}"""))
        }
        assertEquals(listOf("xp:1", "xp:2"), xp.map { it?.tag })
        // Friends' things stay in the bell, as on the iPhone.
        assertNull(context.notice(item("""{"id":"1","kind":"friend_request","created_at":"2027-07-01T00:00:00Z"}""")))
    }

    /** STAY_TEXTS in supabase/functions/_shared/stay-texts.ts; the address is not for a locked screen. */
    @Test fun theAnswerAboutAStayIsSaidAsTheServerSaysIt() {
        fun answer(status: String) = context.notice(
            StayNews("r1", status, "2027-07-12", "host", Instant.EPOCH, StayNews.Hotel("Юрты у Сон-Куля"), "Юрты"),
        )
        assertEquals("Вас ждут: заявка на жильё принята", answer("accepted").title)
        assertEquals("«Юрты у Сон-Куля», заезд 12 июля. Адрес и WhatsApp владельца — в заявке.", answer("accepted").text)
        assertEquals("Заявку на жильё не приняли", answer("rejected").title)
        assertEquals("«Юрты у Сон-Куля», заезд 12 июля. Посмотрите другие даты или другое жильё.", answer("rejected").text)
        assertEquals("Владелец отменил вашу заявку на жильё", answer("cancelled").title)
        assertEquals("Владелец не ответил на заявку на жильё", answer("expired").title)
        // The tag of the server's own notice: one stay, one notice.
        assertEquals("stay:r1", answer("accepted").tag)
        assertEquals(to(Route.Web("/account/bookings?tab=hotels")), answer("accepted").target)
    }

    @Test fun theBellIsReadAsOnTheSite() {
        fun text(kind: String, more: String) = item("""{"id":"1","kind":"$kind","created_at":"2027-07-01T00:00:00Z",$more}""").let {
            context.feedText(it) to it.target
        }
        assertEquals(
            "Айжан зовёт в поездку «Сон-Куль»" to to(Route.Web("/trips/abc")),
            text("trip_invite", """"actor":{"first_name":"Айжан"},"tour":{"slug":"son-kul","title":"Сон-Куль"},"trip":{"code":"abc"}"""),
        )
        assertEquals(
            "Новая лига: Барс!" to to(Route.Xp),
            text("xp", """"data":{"event":"league_up","league":{"ru":"Барс"},"path":"/account/xp"}"""),
        )
        assertEquals(
            "Заявка на поход снова на проверке" to to(Route.Xp),
            text("xp", """"data":{"event":"claim_decided","status":"pending","path":"/account/xp"}"""),
        )
        fun ending(points: Int) = text(
            "xp", """"data":{"event":"battle_season_ending","days_left":3,"points_needed":$points,"region_names":{"ru":"Нарын"},"path":"/battle"}""",
        ).first
        assertEquals("До конца сезона дней: 3. «Нарын» — до места выше не хватает очков: 24", ending(24))
        assertEquals("До конца сезона дней: 3. «Нарын» на первом месте — удержите его!", ending(0))
        assertEquals("Новое уведомление" to null, text("from_the_future", """"data":7"""))
    }

    @Test fun onlyWhatTheServerSendsHasASwitch() {
        assertEquals(listOf(NewsKind.BOOKINGS, NewsKind.CHAT, NewsKind.TRIPS), NewsKind.shown(null))
        val status = PushStatus(prefs = mapOf("chat" to false, "xp" to null), sending = listOf("xp"))
        assertEquals(listOf(NewsKind.TRIPS, NewsKind.XP), NewsKind.shown(status))
        assertEquals(listOf(true, false, false), listOf(NewsKind.BOOKINGS, NewsKind.CHAT, NewsKind.XP).map { it.isOn(status) })
    }
}
