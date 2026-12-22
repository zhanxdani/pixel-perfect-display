package com.tourricon.app.features.hike

import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import com.tourricon.app.app.MainActivity
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** What the phone says by itself on the day of the tour. */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, qualifiers = "ru", sdk = [26, 36])
class TourDayTest {
    private val context: Application = ApplicationProvider.getApplicationContext()
    private val notifications = context.getSystemService(NotificationManager::class.java)
    private val alarms = context.getSystemService(AlarmManager::class.java)
    private var now = bishkek("2027-07-12", "06:00")
    private val day = TourDay(context, context.getSharedPreferences("hike", Context.MODE_PRIVATE)) { now }
    private val trips = listOf(trip(ticket("b1", "2027-07-12")))

    @Before fun allow() = shadowOf(context).grantPermissions("android.permission.POST_NOTIFICATIONS")

    private fun show(remind: Boolean = false, trips: List<HikeTrip> = this.trips, notes: Map<String, HikeNote> = emptyMap()) =
        day.show(trips, notes, remind)

    private fun card(): Notification? = shadowOf(notifications).getNotification(TourDay.CARD, 0)
    private fun reminder(): Notification? = shadowOf(notifications).getNotification("hike:b1", 0)
    private fun Notification.title() = extras.getCharSequence(Notification.EXTRA_TITLE).toString()
    private fun Notification.text() = extras.getCharSequence(Notification.EXTRA_TEXT).toString()
    private fun nextAlarm(): Instant? =
        shadowOf(alarms).scheduledAlarms.minOfOrNull { it.triggerAtMs }?.let(Instant::ofEpochMilli)

    @Test fun theCardCountsDownAndThenSaysTheTourIsOn() {
        show()
        checkNotNull(card()).let {
            assertEquals("Ала-Арча: ледник Ак-Сай", it.title())
            assertEquals("Сбор в 07:30 · Бишкек, площадь Ала-Тоо", it.text())
            assertEquals(bishkek("2027-07-12", "07:30").toEpochMilli(), it.`when`)
            assertTrue(it.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN))
            assertTrue(it.flags and Notification.FLAG_ONGOING_EVENT != 0)
            val opens = shadowOf(it.contentIntent).savedIntent
            assertEquals(Intent.ACTION_VIEW, opens.action)
            assertEquals(MainActivity::class.java.name, opens.component?.className)
        }
        assertEquals("b1", day.shown)

        now = bishkek("2027-07-12", "07:30")
        show()
        checkNotNull(card()).let {
            assertEquals("Тур идёт · до 16:30", it.text())
            assertFalse(it.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN))
        }

        now = bishkek("2027-07-12", "16:30")
        show()
        assertNull(card())
        assertNull(day.shown)
    }

    @Test fun theCardGoesAwayWhenItIsSwipedOrTurnedOff() {
        show()
        day.dismissed("b1")
        assertNull(day.shown)
        notifications.cancelAll()
        show()
        assertNull(card())
        // The switch, off and on again, brings it back.
        day.turn(false)
        show()
        assertNull(card())
        day.turn(true)
        show()
        assertTrue(card() != null)
        // Whoever comes next to this phone sees nothing of it.
        show(trips = emptyList())
        assertNull(card())
        assertNull(nextAlarm())
    }

    @Test fun theReminderComesOnceWithTheAlarm() {
        now = bishkek("2027-07-12", "05:30")
        show()
        assertNull(reminder())
        show(remind = true)
        checkNotNull(reminder()).let {
            assertEquals("Через два часа: Ала-Арча: ледник Ак-Сай", it.title())
            assertEquals("Встреча в 07:30: Бишкек, площадь Ала-Тоо. Проверьте вещи по списку.", it.text())
        }
        notifications.cancelAll()
        now = bishkek("2027-07-12", "05:40")
        show(remind = true)
        assertNull(reminder())
        // The guide moved the meeting: that one is reminded of anew.
        val moved = mapOf("b1" to HikeNote(meeting = 7 * 60))
        show(remind = true, notes = moved)
        assertEquals("Скоро сбор: Ала-Арча: ледник Ак-Сай", reminder()?.title())
    }

    @Test fun theEveningBeforeSaysThatTheTripIsTomorrow() {
        now = bishkek("2027-07-11", "19:03")
        show(remind = true)
        checkNotNull(reminder()).let {
            assertEquals("Завтра поездка: «Ала-Арча: ледник Ак-Сай»", it.title())
            assertEquals("Встреча в 07:30: Бишкек, площадь Ала-Тоо. Проверьте вещи по списку.", it.text())
        }
        notifications.cancelAll()
        show(remind = true)
        assertNull(reminder())
        // In the morning the other one takes its place.
        now = bishkek("2027-07-12", "05:30")
        show(remind = true)
        assertEquals("Через два часа: Ала-Арча: ледник Ак-Сай", reminder()?.title())
    }

    @Test fun withoutAnHourTheEveningSaysWhereToAsk() {
        now = bishkek("2027-07-11", "20:00")
        show(remind = true, trips = listOf(trip(ticket("b1", "2027-07-12", time = null))))
        assertEquals("Место сбора: Бишкек, площадь Ала-Тоо. Время уточните у организатора в чате.", reminder()?.text())
    }

    @Test fun tripsSwitchedOffAreNotRemindedOfInTheEvening() {
        day.remindsEve = false
        now = bishkek("2027-07-11", "19:00")
        show(remind = true)
        assertNull(reminder())
        now = bishkek("2027-07-12", "05:30")
        show(remind = true)
        assertTrue(reminder() != null)
    }

    @Test fun nothingRemindsOfAMeetingThatBegan() {
        now = bishkek("2027-07-12", "07:31")
        show(remind = true)
        assertNull(reminder())
    }

    @Test fun theAlarmStandsOnTheNextChange() {
        now = bishkek("2027-07-10", "12:00")
        show()
        assertNull(card())
        assertEquals(bishkek("2027-07-11", "19:00"), nextAlarm())
        now = bishkek("2027-07-11", "19:00")
        show()
        assertEquals(bishkek("2027-07-12", "04:30"), nextAlarm())
        now = bishkek("2027-07-12", "05:30")
        show()
        assertEquals(bishkek("2027-07-12", "07:30"), nextAlarm())
    }

    @Test fun withoutPermissionNothingIsShownAndNothingWakesThePhone() {
        shadowOf(notifications).setNotificationsEnabled(false)
        show(remind = true)
        assertNull(card())
        assertNull(nextAlarm())
    }
}
