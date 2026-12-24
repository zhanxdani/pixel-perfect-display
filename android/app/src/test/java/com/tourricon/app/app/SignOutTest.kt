package com.tourricon.app.app

import android.app.NotificationManager
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import com.tourricon.app.ScreenTest
import com.tourricon.app.features.battle.Battle
import com.tourricon.app.features.battle.BattleHome
import com.tourricon.app.features.chats.ChatKey
import com.tourricon.app.features.chats.ChatRow
import com.tourricon.app.features.chats.PhonePush
import com.tourricon.app.features.hike.HikeNote
import com.tourricon.app.features.hike.TourDay
import com.tourricon.app.features.hike.bishkek
import java.io.File
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.Shadows.shadowOf

/**
 * Whoever takes the phone after the person signed out finds nothing of theirs:
 * neither on its screen nor in the app. Each section forgets its own things
 * (its `start`); this test fails when one of them does not, and when the app
 * gets a new place to keep things that this list does not name.
 */
class SignOutTest : ScreenTest() {
    private val notifications by lazy { compose.activity.getSystemService(NotificationManager::class.java) }
    private val shown get() = notifications.activeNotifications.map { it.tag }.toSet()

    /** Of whom the rows of a file are; everyone's (the articles, the tours) are `null`. */
    private val databases = mapOf(
        "battle.db" to "SELECT NULLIF(owner, '') FROM kept",
        "chats.db" to "SELECT NULLIF(owner, '') FROM kept",
        "hike.db" to "SELECT NULLIF(owner, '') FROM kept",
        "passport.db" to "SELECT NULLIF(owner, '') FROM kept",
        // A check-in waits for its person, whoever else signs in meanwhile; the messages go.
        "outbox.db" to "SELECT kind FROM outbox WHERE kind <> 'xp.claim'",
        // The tours the phone keeps are not an account's: a guest keeps them too.
        "tours.db" to "SELECT NULL",
    )

    /** The files of settings, and the words in them that are about the person. */
    private val settings = mapOf(
        "hike" to setOf("reminded", "card.dismissed"),
        "push" to setOf("owner", "marks"),
        "appearance" to emptySet(),
        // The version of the app the phone was told about.
        "updates" to emptySet(),
        // The session itself: SessionStore forgets it, SessionStoreTest checks.
        "session" to emptySet(),
    )

    @Test fun nothingOfThePersonStaysOnThePhone() {
        now = { bishkek("2027-07-12", "05:40") }
        shadowOf(compose.activity.application).grantPermissions("android.permission.POST_NOTIFICATIONS")
        answer(
            "/rest/v1/rpc/my_tour_tickets",
            """[{"booking_id":"b1","reference":"3F2B8C1E","date":"2027-07-12","people":2,"traveller":"Айгерим",
              "tour":{"slug":"ala-archa","title":"Ала-Арча"},"duration_hours":9,
              "meeting":{"place":"Бишкек","time":"07:30","time_zone":"Asia/Bishkek",
                "day_starts_at":"2027-07-11T18:00:00+00:00","starts_at":"2027-07-12T01:30:00+00:00"},
              "ends_at":"2027-07-12T10:30:00+00:00","organizer":{"name":"Ала-Тоо Трек"},"version":1}]""",
        )
        answer("/rest/v1/bookings", "[]")
        answer("/rest/v1/rpc/my_passport", """{"stamps":[],"regions":[]}""")
        answer("/rest/v1/rpc/send_booking_message", "{}", 503)
        val graph = graph(person)
        show(graph) {}
        compose.runOnUiThread { graph.start() }
        graph.run { hike.wake() }
        graph.run { hike.note("b1") { HikeNote(ticks = setOf("bring:Дождевик")) } }
        graph.run { battle.keepHome(BattleHome(Battle()), "u") }
        graph.run { chats.keepRows(listOf(ChatRow(ChatKey.booking("b1"), "Ала-Тоо Трек")), "u") }
        graph.run { chats.messages.send("Где встречаемся?", ChatKey.booking("b1")) }
        graph.run { passport.refresh() }
        assertEquals(setOf(TourDay.CARD, "hike:b1"), shown)
        assertEquals(setOf("battle.db", "chats.db", "hike.db", "passport.db", "outbox.db"), personal().keys)

        // The app starts again with the same person: what was said stays said.
        compose.runOnUiThread { PhonePush(compose.activity, graph.chats, graph.sessions, graph.hike, null).start() }
        compose.waitForIdle()
        assertTrue("hike:b1" in shown)

        graph.run { sessions.signOut() }
        until { shown.isEmpty() && personal().isEmpty() }
        for (name in settings()) {
            val left = compose.activity.getSharedPreferences(name, Context.MODE_PRIVATE).all.keys
            assertEquals(name, emptySet<String>(), left intersect settings.getValue(name))
        }
    }

    private fun AppGraph.run(work: suspend AppGraph.() -> Unit) {
        var done = false
        scope.launch {
            work()
            done = true
        }
        until { done }
    }

    /** The files with something personal in them, and what it is. */
    private fun personal(): Map<String, List<String>> {
        val files = compose.activity.databaseList().filter { it.endsWith(".db") && !it.startsWith("androidx") }
        assertEquals("a new file of the app: does it go with the person?", emptySet<String>(), files.toSet() - databases.keys)
        return files.associateWith { name ->
            SQLiteDatabase.openDatabase(compose.activity.getDatabasePath(name).path, null, SQLiteDatabase.OPEN_READONLY).use { file ->
                file.rawQuery(databases.getValue(name), null).use { rows ->
                    buildList { while (rows.moveToNext()) rows.getString(0)?.let(::add) }
                }
            }
        }.filterValues { it.isNotEmpty() }
    }

    private fun settings(): List<String> {
        val files = File(compose.activity.dataDir, "shared_prefs").list().orEmpty().map { it.removeSuffix(".xml") }
            .filterNot { it.startsWith("androidx") }
        assertEquals("new settings of the app: do they go with the person?", emptySet<String>(), files.toSet() - settings.keys)
        return files
    }
}
