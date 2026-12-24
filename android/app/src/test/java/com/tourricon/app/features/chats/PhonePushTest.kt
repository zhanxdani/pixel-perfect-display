package com.tourricon.app.features.chats

import android.app.Notification
import android.app.NotificationManager
import androidx.work.WorkInfo
import androidx.work.WorkManager
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppGraph
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf

/** How the notifications come to the phone: with Google's services and without them. */
class PhonePushTest : ScreenTest() {
    private val notifications by lazy { compose.activity.getSystemService(NotificationManager::class.java) }
    private var asked = 0

    @Before fun allow() {
        shadowOf(compose.activity.application).grantPermissions("android.permission.POST_NOTIFICATIONS")
        status()
        chats("2027-07-10T05:00:00Z", unread = 1)
        news()
        stays()
        answer("/rest/v1/rpc/my_notifications", """{"items":[],"next":null}""")
    }

    /** An empty page stands for the app: without any page the test's clock waits for one. */
    private fun phone() = graph(person).also { show(it) {} }

    private fun status(prefs: String = "", thisDevice: Boolean = false, ready: Boolean = false) = answer(
        "/rest/v1/rpc/my_app_push_status",
        """{"prefs":{$prefs},"xp_master":true,"sending":["bookings","chat","trips","xp","battle"],"devices":1,
          "this_device":$thisDevice,"android_ready":$ready}""",
    )

    private fun chats(at: String, unread: Int, mine: Boolean = false) = answer(
        "/rest/v1/rpc/my_booking_chats",
        """[{"booking_id":"b1","role":"tourist","tour":{"slug":"ala-archa","title":"Ала-Арча"},"other":{"name":"Ала-Тоо Трек"},
          "last":{"body":"Встречаемся у фонтана","mine":$mine},"last_at":"$at","unread":$unread}]""",
    )

    private fun news(vararg rows: Pair<String, String>) = answer(
        "/rest/v1/booking_status_history",
        rows.joinToString(",", "[", "]") { (status, at) ->
            """{"to_status":"$status","created_at":"$at","bookings":{"id":"b1","desired_date":"2027-07-12","tours":{"title":"Ала-Арча"}}}"""
        },
    )

    /** my_hotel_requests: all of the person's requests, each with the time of its last change. */
    private fun stays(vararg rows: Triple<String, String, String>, cancelledBy: String = "host") = answer(
        "/rest/v1/rpc/my_hotel_requests",
        rows.joinToString(",", "[", "]") { (id, status, at) ->
            """{"id":"$id","status":"$status","status_at":"$at","cancelled_by":${if (status == "cancelled") "\"$cancelledBy\"" else "null"},
              "check_in":"2027-07-12","hotel_title":"Юрты","hotel":{"title":"Юрты у Сон-Куля"},"created_at":"2027-07-01T00:00:00Z"}"""
        },
    )

    private fun shown(): Map<String, Notification> = notifications.activeNotifications.associate { it.tag to it.notification }
    private fun Notification.title() = extras.getCharSequence(Notification.EXTRA_TITLE).toString()
    private fun Notification.text() = extras.getCharSequence(Notification.EXTRA_TEXT).toString()

    private fun AppGraph.run(work: suspend () -> Unit) {
        var done = false
        scope.launch {
            work()
            done = true
        }
        until { done }
    }

    private fun AppGraph.look() = run { push.lookForNews() }

    /** The phone's own work of asking, when it stands. */
    private fun asksByItself() = WorkManager.getInstance(compose.activity).getWorkInfosForUniqueWork("news").get()
        .any { it.state != WorkInfo.State.CANCELLED }

    private fun AppGraph.withGoogle() = PhonePush(compose.activity, chats, sessions, hike) { asked++ }

    @Test fun withoutGoogleThePhoneAsksByItself() {
        val graph = phone()
        // What was there before is not news.
        graph.look()
        assertTrue(shown().isEmpty())
        assertTrue(asksByItself())

        chats("2027-07-10T06:00:00Z", unread = 2)
        news("accepted" to "2027-07-10T06:01:00Z", "rejected" to "2027-07-10T05:59:00Z")
        graph.look()
        val seen = shown()
        assertEquals(setOf("chat:b1", "booking:b1"), seen.keys)
        assertEquals("Ала-Тоо Трек · «Ала-Арча»", seen["chat:b1"]?.text())
        // Of two answers about one booking the last one is said.
        assertEquals("Заявка подтверждена", seen["booking:b1"]?.title())
        val opens = shadowOf(seen["chat:b1"]?.contentIntent).savedIntent
        assertEquals("/account/bookings?chat=b1", opens.data?.let { "${it.path}?${it.query}" })

        notifications.cancelAll()
        graph.look()
        assertTrue(shown().isEmpty())
    }

    @Test fun whatThePersonDoesNotWantIsNotShown() {
        val graph = phone()
        graph.look()
        status(""""chat":false""")
        chats("2027-07-10T06:00:00Z", unread = 2)
        graph.look()
        assertTrue(shown().isEmpty())
        // My own message is not news, and neither is the conversation on the screen.
        status()
        chats("2027-07-10T07:00:00Z", unread = 1, mine = true)
        graph.look()
        chats("2027-07-10T08:00:00Z", unread = 1)
        graph.chats.onScreen = ChatKey.booking("b1")
        graph.look()
        assertTrue(shown().isEmpty())
    }

    @Test fun theAnswerAboutAStayIsSaidOnce() {
        stays(Triple("r1", "accepted", "2027-07-10T05:00:00Z"))
        val graph = phone()
        graph.look()
        assertTrue(shown().isEmpty())
        stays(
            Triple("r1", "cancelled", "2027-07-10T06:00:00Z"), Triple("r2", "accepted", "2027-07-10T06:01:00Z"),
            // Not an answer yet.
            Triple("r3", "new", "2027-07-10T06:02:00Z"),
        )
        graph.look()
        assertEquals(setOf("stay:r1", "stay:r2"), shown().keys)
        assertEquals("Владелец отменил вашу заявку на жильё", shown()["stay:r1"]?.title())
        val opens = shadowOf(shown()["stay:r2"]?.contentIntent).savedIntent
        assertEquals("/account/bookings?tab=hotels", opens.data?.let { "${it.path}?${it.query}" })
        notifications.cancelAll()
        graph.look()
        // What the person cancelled is known to them.
        stays(Triple("r2", "cancelled", "2027-07-10T07:00:00Z"), cancelledBy = "guest")
        graph.look()
        assertTrue(shown().isEmpty())
    }

    @Test fun aLostAnswerLosesNoNews() {
        val graph = phone()
        graph.look()
        answer("/rest/v1/booking_status_history", "{}", code = 500)
        graph.look()
        news("cancelled" to "2027-07-10T06:01:00Z")
        graph.look()
        assertEquals("Поездка отменена", shown()["booking:b1"]?.title())
    }

    @Test fun withGoogleTheServerSends() {
        val graph = phone()
        val push = graph.withGoogle()
        graph.run { push.sync() }
        assertEquals(1, asked)
        // Until the server can send to it, the phone asks.
        assertTrue(asksByItself())
        assertFalse(push.isInstant)

        status(thisDevice = true, ready = true)
        push.named("cXyZ_0123456789-abcdeF")
        until { push.isInstant }
        assertTrue(""""p_token":"cXyZ_0123456789-abcdeF","p_platform":"android"""" in sent.getValue("/rest/v1/rpc/register_push_device"))
        until { !asksByItself() }

        push.received(
            mapOf(
                "id" to "1", "kind" to "booking_accepted", "title" to "Заявка подтверждена", "body" to "…",
                "thread" to "booking:b1", "route" to """{"name":"booking","booking_id":"b1"}""", "path" to "/account/bookings",
            ),
        )
        assertEquals("Заявка подтверждена", shown()["booking:b1"]?.title())
        until { sent.containsKey("/rest/v1/rpc/my_tour_tickets") }

        // Google refused the server's key: the phone asks again, and begins with silence.
        status(thisDevice = true)
        notifications.cancelAll()
        graph.run { push.lookForNews() }
        assertFalse(push.isInstant)
        assertTrue(asksByItself())
        assertTrue(shown().isEmpty())
    }

    @Test fun switchedOffHereMeansOffOnlyHere() {
        status(thisDevice = true, ready = true)
        val graph = phone()
        val push = graph.withGoogle()
        push.named("cXyZ_0123456789-abcdeF")
        until { push.isInstant }
        graph.run { push.turn(false) }
        assertTrue("cXyZ_0123456789-abcdeF" in sent.getValue("/rest/v1/rpc/unregister_push_device"))
        push.received(mapOf("kind" to "test", "title" to "Т"))
        assertTrue(shown().isEmpty())
        assertFalse(asksByItself())
        // The account's switches were not touched, and a restart remembers.
        assertNull(sent["/rest/v1/rpc/set_app_push_prefs"])
        assertTrue(graph.withGoogle().isOffHere)
    }

    @Test fun whoSignsOutHearsNothingMore() {
        status(thisDevice = true, ready = true)
        val graph = phone()
        val push = graph.withGoogle()
        compose.runOnUiThread { push.start() }
        push.named("cXyZ_0123456789-abcdeF")
        until { push.isInstant }
        push.received(mapOf("kind" to "test", "title" to "Т"))
        assertEquals(1, shown().size)
        graph.run { graph.sessions.signOut() }
        assertTrue("cXyZ_0123456789-abcdeF" in sent.getValue("/rest/v1/rpc/unregister_push_device"))
        until { shown().isEmpty() }
        push.received(mapOf("kind" to "test", "title" to "Т"))
        assertTrue(shown().isEmpty())
    }

    @Test fun withoutPermissionNothingIsAsked() {
        shadowOf(notifications).setNotificationsEnabled(false)
        val graph = phone()
        val push = graph.withGoogle()
        graph.run { push.lookForNews() }
        assertEquals(0, asked)
        assertFalse(asksByItself())
        assertNull(sent["/rest/v1/rpc/my_booking_chats"])
    }
}
