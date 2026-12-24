package com.tourricon.app.features.tours

import com.tourricon.app.R
import com.tourricon.app.features.tours.BookingForm.Field
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Who may book what and when: the same cases as ios/TourriconTests/ToursTests.swift. */
class BookingFormTest {
    private val today = LocalDate.of(2027, 7, 1)
    private val full = TourDeparture("full", "2027-07-05", 0, "full")
    private val few = TourDeparture("few", "2027-07-12", 3, "open")
    private val many = TourDeparture("many", "2027-07-19", 40, "open")
    private val tour = BookableTour("tour", 12, TourDepartures(true, listOf(full, few, many)))
    private val withoutDates = BookableTour("t")

    private fun filled(tour: BookableTour = this.tour, departure: String? = null) =
        BookingForm.open(tour, "Айгуль", "+996 555 123 456", "", departure)

    @Test fun phonesAndEmails() {
        assertTrue(BookingForm.isPhone("+996 555 123 456"))
        assertTrue(BookingForm.isPhone("0 (555) 12-34-56"))
        for (wrong in listOf("12345", "+996 555 abc 456", "1234567890123456")) assertFalse(wrong, BookingForm.isPhone(wrong))
        assertTrue(BookingForm.isEmail(" a@b.kg "))
        assertFalse(BookingForm.isEmail("a@b"))
        assertEquals("", BookingForm.open(tour, "", "", "tg123@users.tourricon.app").email)
        // Apple returns the letters an organizer writes to a hidden address.
        assertEquals("", BookingForm.open(tour, "", "", "x7k2@PrivateRelay.appleid.com ").email)
        assertEquals("a@b.kg", BookingForm.open(tour, "", "", "a@b.kg").email)
    }

    @Test fun opensOnTheFirstOpenDeparture() {
        assertEquals("few", filled().departureId)
        assertFalse(filled().isOwnDate)
        // A full departure asked for is not chosen.
        assertEquals("few", filled(departure = "full").departureId)
        assertEquals("many", filled(departure = "many").departureId)
        assertTrue(filled(withoutDates).isOwnDate)
    }

    @Test fun seatsLimitThePeople() {
        val form = filled().copy(people = 9).fitted(tour)
        assertEquals(3, form.people)
        assertEquals(12, form.on(many, tour).maxPeople(tour))
        assertEquals(12, form.onOwnDate(null, tour).maxPeople(tour))
        assertEquals(BookingForm.DEFAULT_MAX, filled(withoutDates).copy(people = 99).fitted(withoutDates).people)
    }

    @Test fun noDatesWhenOnlyDeparturesAndNoneOpen() {
        assertTrue(BookableTour("t", dates = TourDepartures(false, listOf(full))).hasNoDates)
        assertFalse(BookableTour("t", dates = TourDepartures(false, listOf(few))).hasNoDates)
        assertFalse(withoutDates.hasNoDates)
    }

    @Test fun checks() {
        val form = BookingForm.open(tour, "", "", null).copy(email = "wrong", comment = "я".repeat(1001))
        assertEquals(
            mapOf(
                Field.NAME to R.string.app_booking_nameRequired,
                Field.PHONE to R.string.booking_phoneRequired,
                Field.EMAIL to R.string.app_booking_emailInvalid,
                Field.COMMENT to R.string.booking_commentTooLong,
            ),
            form.problems(tour, today),
        )
        assertEquals(R.string.booking_phoneInvalid, form.copy(phone = "123").problems(tour, today)[Field.PHONE])
        assertNull(form.request(tour, today))
    }

    @Test fun ownDateRules() {
        fun problem(date: LocalDate?) = filled().onOwnDate(date, tour).problems(tour, today)[Field.DATE]
        assertEquals(R.string.booking_dateRequired, problem(null))
        assertEquals(R.string.booking_errors_invalid_date, problem(today))
        // A departure's day is booked as the departure.
        assertEquals(R.string.booking_errors_invalid_date, problem(LocalDate.of(2027, 7, 12)))
        assertNull(problem(LocalDate.of(2027, 7, 2)))
        val chosenFull = filled().copy(departureId = "full")
        assertEquals(R.string.booking_departures_pickRequired, chosenFull.problems(tour, today)[Field.DATE])
    }

    @Test fun requests() {
        val form = filled().copy(people = 2, comment = "  Заберите из отеля ")
        assertEquals(
            BookingRequest("tour", "few", null, "Айгуль", "+996 555 123 456", null, 2, "Заберите из отеля"),
            form.request(tour, today),
        )
        val date = LocalDate.of(2027, 8, 1)
        assertEquals(
            BookingRequest("tour", null, date, "Айгуль", "+996 555 123 456", "a@b.kg", 2, null),
            form.onOwnDate(date, tour).copy(email = "a@b.kg", comment = " ").request(tour, today),
        )
    }

    @Test fun touristActions() {
        assertTrue(BookingRules.canCancel("new") && BookingRules.canCancel("accepted"))
        assertFalse(BookingRules.canCancel("completed"))
        assertTrue(BookingRules.canComplete("accepted", "2027-07-01", today))
        assertFalse(BookingRules.canComplete("accepted", "2027-07-02", today))
        assertFalse(BookingRules.canComplete("new", "2027-07-01", today))
    }

    @Test fun cancelReasons() {
        assertEquals("Изменились планы", BookingRules.reason("Изменились планы", " "))
        assertEquals("Изменились планы: заболел", BookingRules.reason("Изменились планы", "заболел"))
        assertNull(BookingRules.reason(null, "  "))
        assertEquals("переезд", BookingRules.reason(null, "переезд"))
        assertEquals(500, BookingRules.reason(null, "a".repeat(600))?.length)
    }
}
