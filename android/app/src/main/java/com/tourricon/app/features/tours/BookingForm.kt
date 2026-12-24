package com.tourricon.app.features.tours

import androidx.annotation.StringRes
import com.tourricon.app.R
import java.time.LocalDate

/** What is sent to the organizer. [departureId]: a seat on it is held while the request is new; without it, [date]. */
data class BookingRequest(
    val tourId: String,
    val departureId: String?,
    val date: LocalDate?,
    val name: String,
    val phone: String,
    val email: String?,
    val people: Int,
    val comment: String?,
)

/** The tour and its dates, as far as the booking form cares. */
data class BookableTour(val id: String, val maxPeople: Int? = null, val dates: TourDepartures = TourDepartures()) {
    val departures get() = dates.departures

    /** «Другая дата» is offered. */
    val allowsOwnDate get() = dates.allowsOwnDate

    /** Booked only on its departures, and none of them has a seat: no form. */
    val hasNoDates get() = !allowsOwnDate && departures.none { it.isOpen }
}

/**
 * The booking request as the person fills it in, and the site's rules for it
 * (src/components/booking/BookingSheet.tsx, docs/departures.md).
 */
data class BookingForm(
    val name: String = "",
    val phone: String = "",
    val email: String = "",
    val departureId: String? = null,
    /** «Другая дата» is chosen, or the tour has no departures at all. */
    val isOwnDate: Boolean = false,
    val date: LocalDate? = null,
    val people: Int = 1,
    val comment: String = "",
) {
    enum class Field { NAME, PHONE, EMAIL, DATE, COMMENT }

    fun departure(tour: BookableTour): TourDeparture? =
        if (isOwnDate) null else tour.departures.firstOrNull { it.id == departureId && it.isOpen }

    /** The tour's group size, and on a departure no more than the seats it has left. */
    fun maxPeople(tour: BookableTour): Int {
        val most = maxOf(1, tour.maxPeople ?: DEFAULT_MAX)
        return departure(tour)?.let { minOf(most, it.seatsLeft).coerceAtLeast(1) } ?: most
    }

    /** The number of people stays within what the chosen date allows. */
    fun fitted(tour: BookableTour) = copy(people = people.coerceIn(1, maxPeople(tour)))

    fun on(departure: TourDeparture, tour: BookableTour) = copy(departureId = departure.id, isOwnDate = false).fitted(tour)

    fun onOwnDate(date: LocalDate?, tour: BookableTour) = copy(isOwnDate = true, date = date).fitted(tour)

    /** What is wrong, by field; empty — the request can be sent. */
    fun problems(tour: BookableTour, today: LocalDate = LocalDate.now()): Map<Field, Int> = buildMap {
        fun wrong(field: Field, @StringRes text: Int) = put(field, text)
        if (name.isBlank()) wrong(Field.NAME, R.string.app_booking_nameRequired)
        if (phone.isBlank()) {
            wrong(Field.PHONE, R.string.booking_phoneRequired)
        } else if (!isPhone(phone)) {
            wrong(Field.PHONE, R.string.booking_phoneInvalid)
        }
        if (email.isNotBlank() && !isEmail(email)) wrong(Field.EMAIL, R.string.app_booking_emailInvalid)
        if (!isOwnDate) {
            if (departure(tour) == null) wrong(Field.DATE, R.string.booking_departures_pickRequired)
        } else if (date == null) {
            wrong(Field.DATE, R.string.booking_dateRequired)
        } else if (!isAllowed(date, tour, today)) {
            wrong(Field.DATE, R.string.booking_errors_invalid_date)
        }
        if (comment.trim().length > COMMENT_LIMIT) wrong(Field.COMMENT, R.string.booking_commentTooLong)
    }

    /** What to send; null while something is wrong. */
    fun request(tour: BookableTour, today: LocalDate = LocalDate.now()): BookingRequest? {
        if (problems(tour, today).isNotEmpty()) return null
        val departure = departure(tour)
        return BookingRequest(
            tourId = tour.id,
            departureId = departure?.id,
            date = if (departure == null) date else null,
            name = name.trim(),
            phone = phone.trim(),
            email = email.trim().ifEmpty { null },
            people = fitted(tour).people,
            comment = comment.trim().ifEmpty { null },
        )
    }

    companion object {
        const val COMMENT_LIMIT = 1000

        /** A tour without a group size takes up to this many people in a request. */
        const val DEFAULT_MAX = 50

        /** The form as it opens: on the departure asked for or the first open one; without any, a date of one's own. */
        fun open(tour: BookableTour, name: String, phone: String, email: String?, departureId: String? = null): BookingForm {
            val open = tour.departures.filter { it.isOpen }
            val chosen = open.firstOrNull { it.id == departureId } ?: open.firstOrNull()
            return BookingForm(
                name = name,
                phone = phone,
                email = contactEmail(email),
                departureId = chosen?.id,
                isOwnDate = chosen == null && tour.allowsOwnDate,
            )
        }

        /** From tomorrow on, and not a departure's day: that one is booked as the departure. */
        fun isAllowed(date: LocalDate, tour: BookableTour, today: LocalDate = LocalDate.now()): Boolean =
            date > today && tour.departures.none { it.startsOn == date.toString() }

        private val PHONE = Regex("""\+?[\d\s()-]{7,24}""")
        private val EMAIL = Regex("""[^\s@]+@[^\s@]+\.[^\s@]+""")

        /** 7–15 digits with spaces, brackets and dashes (isPhone in src/lib/phone.ts). */
        fun isPhone(value: String) = PHONE.matches(value.trim()) && value.count { it.isDigit() } in 7..15

        fun isEmail(value: String) = EMAIL.matches(value.trim())

        /** The address the site makes for an account without an email (a sign-in by Telegram or WhatsApp). */
        fun isServiceEmail(value: String) = value.trim().lowercase().endsWith("@users.tourricon.app")

        /** «Скрыть почту» of Apple: it passes on only Tourricon's own letters (isRelayEmail on the site). */
        private fun isRelayEmail(value: String) = value.trim().lowercase().endsWith("@privaterelay.appleid.com")

        /**
         * The account's address as a contact for the organizer, who writes from
         * their own mailbox: empty when such a letter would not arrive
         * (contactEmail in src/lib/auth.tsx). The person types one they read.
         */
        fun contactEmail(account: String?): String =
            account?.takeUnless { isServiceEmail(it) || isRelayEmail(it) }.orEmpty()
    }
}

/** What a traveller may do with their own booking (touristActions on the site). */
object BookingRules {
    fun canCancel(status: String) = status == "new" || status == "accepted"

    /** «Тур состоялся»: once the day of an accepted one has come. */
    fun canComplete(status: String, date: String, today: LocalDate = LocalDate.now()): Boolean =
        status == "accepted" && ToursFormat.day(date)?.let { today >= it } == true

    /**
     * «Изменились планы: …», or the person's own words when [choice] is null
     * («Другое»); null while those are empty. Not longer than the database takes.
     */
    fun reason(choice: String?, details: String): String? {
        val words = details.trim()
        val text = if (choice == null) words else if (words.isEmpty()) choice else "$choice: $words"
        return text.take(500).ifEmpty { null }
    }
}
