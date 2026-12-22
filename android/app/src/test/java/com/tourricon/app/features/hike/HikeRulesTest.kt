package com.tourricon.app.features.hike

import com.google.zxing.BinaryBitmap
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.features.tours.TourPage
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A moment by the clock of Bishkek. */
fun bishkek(date: String, time: String): Instant =
    LocalDate.parse(date).atTime(LocalTime.parse(time)).atZone(BISHKEK).toInstant()

fun ticket(id: String, date: String, time: String? = "07:30", hours: Double? = 9.0, slug: String = "ala-archa"): Ticket {
    val start = time?.let { bishkek(date, it) }
    return Ticket(
        bookingId = id, reference = "1A2B3C4D", date = date, people = 2, tour = Ticket.Tour(slug, "Ала-Арча: ледник Ак-Сай"),
        hours = hours,
        meeting = Ticket.Meeting(place = "Бишкек, площадь Ала-Тоо", dayStartsAt = bishkek(date, "00:00"), startsAt = start),
        endsAt = if (start != null && hours != null) start.plus(Duration.ofMinutes((hours * 60).toLong())) else null,
        organizer = Ticket.Organizer("Айбек", "+996555123456"),
    )
}

fun trip(ticket: Ticket) = HikeTrip(ticket.bookingId, ticket.date, ticket.tour.title, ticket.tour.slug, ticket)

/** The rules of «В походе» without a phone, a network or a store. */
class HikeRulesTest {
    // The trips

    @Test fun aTrekStaysTillItsEndAndARequestGoesWithItsDate() {
        val trek = trip(ticket("a", "2027-07-10", hours = 72.0))
        val noHour = trip(ticket("b", "2027-07-12", time = null, hours = 9.0))
        val asked = HikeTrip("c", "2027-07-11")
        val trips = listOf(noHour, asked, trek)
        assertEquals(listOf("a", "b"), TripRules.upcoming(trips, bishkek("2027-07-12", "06:00")).map { it.bookingId })
        // The trek ends on the 13th at 7:30, the tour without an hour with its day.
        assertEquals(listOf("a"), TripRules.upcoming(trips, bishkek("2027-07-13", "07:29")).map { it.bookingId })
        assertEquals(emptyList<HikeTrip>(), TripRules.upcoming(trips, bishkek("2027-07-13", "07:30")))
    }

    @Test fun anAnswerReplacesTheTripsAndKeepsTheirProgramme() {
        val now = bishkek("2027-07-09", "12:00")
        val day = TourPage.Day(1, "Подъём")
        val kept = listOf(
            trip(ticket("a", "2027-07-12")).copy(days = listOf(day), bring = listOf("Дождевик")),
            HikeTrip("b", "2027-08-03", "Сон-Куль"),
            trip(ticket("cancelled", "2027-07-20")),
        )
        val waiting = listOf(WaitingBooking("d", "2027-09-01", Ticket.Tour("kol", "Кёль-Тор")))

        val merged = TripRules.merge(listOf(ticket("a", "2027-07-13"), ticket("b", "2027-08-03")), waiting, kept, now)
        assertEquals(listOf("a", "b", "d"), merged.map { it.bookingId })
        assertEquals("2027-07-13", merged[0].date)
        assertEquals(listOf(day), merged[0].days)
        assertEquals(listOf("Дождевик"), merged[0].bring)
        assertTrue(merged[1].ticket != null)
        assertNull(merged[2].ticket)

        // The tour of the booking is another one: its programme is not this one's.
        assertTrue(TripRules.merge(listOf(ticket("a", "2027-07-13", slug = "other")), waiting, kept, now)[0].days.isEmpty())
        // The requests did not come: the kept one stays.
        assertEquals(listOf("a", "b"), TripRules.merge(listOf(ticket("a", "2027-07-13")), null, kept, now).map { it.bookingId })
    }

    @Test fun aTrekTheServerNoLongerNamesStaysOnThePhone() {
        val trek = trip(ticket("a", "2027-07-10", hours = 96.0))
        // From yesterday on the server names it itself: a cancelled one goes.
        assertEquals(0, TripRules.merge(emptyList(), emptyList(), listOf(trek), bishkek("2027-07-11", "12:00")).size)
        assertEquals(1, TripRules.merge(emptyList(), emptyList(), listOf(trek), bishkek("2027-07-12", "12:00")).size)
    }

    @Test fun thePersonsTimeGoesBeforeTheOrganizers() {
        val trip = trip(ticket("a", "2027-07-12"))
        assertEquals(bishkek("2027-07-12", "07:30"), TripRules.meeting(trip, null))
        assertEquals(bishkek("2027-07-12", "06:15"), TripRules.meeting(trip, HikeNote(meeting = 6 * 60 + 15)))
        assertNull(TripRules.meeting(trip(ticket("a", "2027-07-12", time = null)), HikeNote()))
        assertNull(TripRules.meeting(HikeTrip("b", "2027-07-12"), null))
    }

    @Test fun anAnswerOfTheServerIsRead() {
        val tickets = BackendJson.decodeFromString<List<Ticket>>(
            """[{"booking_id":"b1","reference":"1A2B3C4D","date":"2027-07-12","people":2,"traveller":"Айгерим",
              "tour":{"slug":"x","title":"Y"},"duration_hours":9.5,"meeting":{"place":null,"time":"07:30","time_zone":"Asia/Bishkek",
              "day_starts_at":"2027-07-11T18:00:00+00:00","starts_at":"2027-07-12T01:30:00+00:00","lat":42.8,"lng":74.6},
              "ends_at":"2027-07-12T11:00:00+00:00","organizer":{"name":"А","phone":null,"whatsapp":null,"telegram":null},"version":3}]""",
        )
        assertEquals("07:30", clock(trip(tickets.single()), tickets.single().meeting.startsAt))
        assertEquals(tickets, BackendJson.decodeFromString<List<Ticket>>(BackendJson.encodeToString(tickets)))
    }

    // The day of the tour

    @Test fun theCardFollowsTheDay() {
        val rules = DayRules(listOf(trip(ticket("a", "2027-07-12"))), emptyMap())
        fun phase(time: String) = rules.card(bishkek("2027-07-12", time))?.phase
        // Three hours before the meeting: earlier than six in the morning.
        assertNull(phase("04:29"))
        assertEquals(DayPhase.WAITING, phase("04:30"))
        assertEquals(DayPhase.WAITING, phase("07:29"))
        assertEquals(DayPhase.ON_TOUR, phase("07:30"))
        assertEquals(DayPhase.ON_TOUR, phase("16:29"))
        assertNull(phase("16:30"))
    }

    @Test fun theCardNeedsNoHourAndGoesWithTheFirstDayOfATrek() {
        val rules = DayRules(listOf(trip(ticket("a", "2027-07-12", time = null, hours = 72.0))), emptyMap())
        assertNull(rules.card(bishkek("2027-07-12", "05:59")))
        assertEquals(DayPhase.TODAY, rules.card(bishkek("2027-07-12", "06:00"))?.phase)
        assertEquals(bishkek("2027-07-13", "00:00"), rules.card(bishkek("2027-07-12", "20:00"))?.until)
        assertNull(rules.card(bishkek("2027-07-13", "00:00")))
        // A request that waits for its answer is not a tour yet.
        assertNull(DayRules(listOf(HikeTrip("b", "2027-07-12")), emptyMap()).card(bishkek("2027-07-12", "12:00")))
    }

    @Test fun theNextMomentIsTheNearestChange() {
        val rules = DayRules(listOf(trip(ticket("a", "2027-07-12"))), emptyMap())
        val moments = generateSequence(rules.next(bishkek("2027-07-01", "12:00"))) { rules.next(it) }.toList()
        assertEquals(
            // The evening before; the card, the reminder, the meeting, the end.
            listOf(bishkek("2027-07-11", "19:00")) + listOf("04:30", "05:30", "07:30", "16:30").map { bishkek("2027-07-12", it) },
            moments,
        )
    }

    @Test fun anotherHourIsAnotherReminder() {
        val trip = trip(ticket("a", "2027-07-12"))
        val (eve, first) = DayRules(listOf(trip), emptyMap()).reminders
        val (sameEve, second) = DayRules(listOf(trip), mapOf("a" to HikeNote(meeting = 9 * 60))).reminders
        assertEquals(bishkek("2027-07-12", "07:00"), second.at)
        assertTrue(first.id != second.id)
        // «Завтра поездка» is said once, whatever becomes of the hour.
        assertEquals(eve.id, sameEve.id)
    }

    @Test fun theEveningBeforeNeedsNoHour() {
        val eve = DayRules(listOf(trip(ticket("a", "2027-07-12", time = null))), emptyMap()).reminders.single()
        assertEquals(bishkek("2027-07-11", "19:00") to bishkek("2027-07-12", "00:00"), eve.at to eve.until)
        // A request that waits for its answer is not a trip to remind of.
        assertTrue(DayRules(listOf(HikeTrip("b", "2027-07-12")), emptyMap()).reminders.isEmpty())
    }

    // The articles

    private val guides = BackendJson.decodeFromString<List<HikeGuide>>(
        """[
        {"id":"3","category":"new-one","sort_order":1,"title":"Другое","lang":"ru"},
        {"id":"2","category":"gear","sort_order":2,"title":"Рюкзак","summary":"Что положить","lang":"ru",
         "body":[{"type":"steps","items":["Тёплая куртка","Фонарик"]},{"type":"video","url":"x"},{"type":"list"},5]},
        {"id":"1","category":"clothing","sort_order":5,"title":"Как одеться","lang":"ru","body":[{"type":"paragraph","text":"Слоями."}]},
        {"id":"0","category":"gear","sort_order":1,"title":"Вода","lang":"ru"}]""",
    )

    @Test fun articlesStandInTheSitesOrder() {
        assertEquals(listOf("1", "0", "2", "3"), GuideRules.sorted(guides).map { it.id })
        assertEquals(listOf("steps", "list"), guides[1].blocks.map { it.type })
    }

    @Test fun everyWordIsFoundWithoutItsMarks() {
        fun found(query: String) = GuideRules.search(guides, query).map { it.id }
        assertEquals(listOf("2"), found("теплая рюкзак"))
        assertEquals(listOf("2"), found("  ПОЛОЖИТЬ фонарик "))
        assertEquals(emptyList<String>(), found("рюкзак слоями"))
        assertEquals(4, found(" ").size)
    }

    @Test fun articlesAreAskedForRarelyAndInFullNowAndThen() {
        val at = bishkek("2027-07-12", "12:00")
        val state = GuidesState("ru", "v1", syncedAt = at, fullAt = at)
        fun after(time: Duration) = at.plus(time)
        assertFalse(GuideRules.isDue(state, "ru", pull = false, now = after(Duration.ofMinutes(14))))
        assertTrue(GuideRules.isDue(state, "ru", pull = false, now = after(Duration.ofMinutes(15))))
        assertTrue(GuideRules.isDue(state, "en", pull = false, now = at))
        assertTrue(GuideRules.isDue(state, "ru", pull = true, now = at))
        // The phone's clock went back.
        assertTrue(GuideRules.isDue(state, "ru", pull = false, now = at.minusSeconds(60)))

        assertEquals("v1", GuideRules.since(state, "ru", pull = false, now = after(Duration.ofHours(1))))
        assertNull(GuideRules.since(state, "en", pull = false, now = at))
        assertNull(GuideRules.since(state, "ru", pull = true, now = at))
        assertNull(GuideRules.since(state, "ru", pull = false, now = after(Duration.ofDays(3))))
        assertTrue(GuideRules.isStale(state, after(Duration.ofDays(8))))
        assertFalse(GuideRules.isStale(GuidesState(), at))
    }

    // The sky and the code

    /** Against the published times, as on the iPhone (ios/TourriconTests/Hike/SunTimesTests.swift). */
    @Test fun theSunRisesByTheCalendarOfBishkek() {
        fun close(date: String, time: String, moment: Instant) {
            val apart = Duration.between(bishkek(date, time), moment).abs()
            assertTrue("$date $time is ${apart.toMinutes()} min from $moment", apart <= Duration.ofMinutes(6))
        }
        SunTimes.of(LocalDate.parse("2027-06-21")).let {
            close("2027-06-21", "05:24", it.rise)
            close("2027-06-21", "20:42", it.set)
        }
        SunTimes.of(LocalDate.parse("2026-12-22")).let {
            close("2026-12-22", "08:27", it.rise)
            close("2026-12-22", "17:31", it.set)
            assertEquals(0f, it.fraction(it.rise), 0.001f)
            assertEquals(1f, it.fraction(it.set), 0.001f)
        }
    }

    @Test fun degreesHaveTheirSign() {
        assertEquals(listOf("+7°", "0°", "−3°", "0°"), listOf(6.6, 0.0, -3.4, -0.2).map(::degrees))
    }

    @Test fun aCameraReadsTheCode() {
        val text = "https://tourricon.com/checkin/3f2b8c1e-5a7d-4e11-9c2f-0a1b2c3d4e5f"
        val code = QrCode(text)
        val scale = 6
        val side = (code.size + 8) * scale
        val pixels = IntArray(side * side) { at ->
            val (x, y) = (at % side) / scale - 4 to (at / side) / scale - 4
            val dark = x in 0 until code.size && y in 0 until code.size && code.isDark(x, y)
            if (dark) 0xFF000000.toInt() else 0xFFFFFFFF.toInt()
        }
        val picture = BinaryBitmap(HybridBinarizer(RGBLuminanceSource(side, side, pixels)))
        assertEquals(text, MultiFormatReader().decode(picture).text)
    }
}
