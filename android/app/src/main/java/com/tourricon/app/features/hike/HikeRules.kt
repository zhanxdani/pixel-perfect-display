package com.tourricon.app.features.hike

import com.tourricon.app.core.BISHKEK
import java.text.Normalizer
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.Locale
import kotlin.math.PI
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.round
import kotlin.math.sin

// The rules of «В походе»: no network and no store here, the tests run them as they are.

/** How the answers of the database become the kept trips, and which of them are shown. */
object TripRules {
    /** The programme is read for this many nearest confirmed trips. */
    const val DETAILED = 3

    fun today(now: Instant): LocalDate = now.atZone(BISHKEK).toLocalDate()

    /** The moment a confirmed trip is over: its end when the hour is known, else the end of its last day. */
    fun end(ticket: Ticket): Instant = ticket.endsAt ?: ticket.meeting.dayStartsAt.plus(
        Duration.ofDays(ceil((ticket.hours ?: 0.0) / 24).toLong().coerceAtLeast(1)),
    )

    /**
     * The trips that are ahead or on, nearest first. A trek of three days
     * stays till its end; a request without an answer goes with its date.
     */
    fun upcoming(trips: List<HikeTrip>, now: Instant): List<HikeTrip> = trips
        .filter { trip -> trip.ticket?.let { end(it) > now } ?: (day(trip.date) >= today(now)) }
        .sortedWith(compareBy({ it.date }, { it.bookingId }))

    /**
     * The kept trips after an answer. [waiting] null: that request failed, and
     * the requests that waited stay as they were. The programme stays with its
     * booking until it is read again.
     */
    fun merge(tickets: List<Ticket>, waiting: List<WaitingBooking>?, kept: List<HikeTrip>, now: Instant): List<HikeTrip> {
        val before = kept.associateBy { it.bookingId }
        val confirmed = tickets.map { ticket ->
            val slug = ticket.tour.slug.ifEmpty { null }
            val old = before[ticket.bookingId]?.takeIf { it.slug == slug }
            HikeTrip(
                ticket.bookingId, ticket.date, ticket.tour.title, slug, ticket,
                old?.days.orEmpty(), old?.bring.orEmpty(),
            )
        }
        val ids = confirmed.mapTo(mutableSetOf()) { it.bookingId }
        // The database names the trips from yesterday on: the third day of a
        // trek is known to the phone only.
        val walking = kept.filter {
            it.ticket != null && it.bookingId !in ids && day(it.date) < today(now).minusDays(1)
        }
        val asked = waiting?.map { HikeTrip(it.id, it.date.take(10), it.tour?.title.orEmpty(), it.tour?.slug) }
            ?: kept.filter { it.ticket == null }
        return upcoming(confirmed + walking + asked.filter { it.bookingId !in ids }, now)
    }

    /** When to be at the meeting point: the person's own note first, then what the organizer wrote. */
    fun meeting(trip: HikeTrip, note: HikeNote?): Instant? =
        note?.meeting?.let { day(trip.date).atStartOfDay(BISHKEK).plusMinutes(it.toLong()).toInstant() }
            ?: trip.ticket?.meeting?.startsAt

    fun tick(day: Int) = "day:$day"
    fun tick(item: String) = "bring:$item"

    /** Every line of the checklist. */
    fun ticks(trip: HikeTrip): List<String> = trip.days.map { tick(it.number) } + trip.bring.map(::tick)
}

enum class DayPhase { TODAY, WAITING, ON_TOUR }

/** The live card of the tour's day. */
data class DayCard(val trip: HikeTrip, val meeting: Instant?, val phase: DayPhase, val until: Instant)

/** What the phone says before a confirmed trip, once. */
sealed interface Reminder {
    val trip: HikeTrip
    val at: Instant

    /** From this moment on it is not true any more. */
    val until: Instant
    val id: String

    /** «Завтра поездка»: at seven in the evening. */
    data class Eve(override val trip: HikeTrip, override val until: Instant, val meeting: Instant?) : Reminder {
        override val at: Instant = until.minus(EVENING)
        override val id = "${trip.bookingId}:eve:${trip.date}"
    }

    /** «Через два часа»: before the meeting. */
    data class Meeting(override val trip: HikeTrip, override val until: Instant) : Reminder {
        override val at: Instant = until.minus(LEAD)

        /** Another hour of the meeting is another reminder. */
        override val id = "${trip.bookingId}:${until.epochSecond}"
    }

    companion object {
        val LEAD: Duration = Duration.ofHours(2)

        /** From seven till the midnight the trip's day begins with. */
        private val EVENING: Duration = Duration.ofHours(5)
    }
}

/**
 * What the phone says by itself about the confirmed trips, without a network
 * and with the app closed: the card of the tour's day and the reminders, the
 * evening before and two hours before the meeting.
 */
class DayRules(trips: List<HikeTrip>, notes: Map<String, HikeNote>) {
    private class Span(val trip: HikeTrip, val meeting: Instant?, val from: Instant, val until: Instant)

    private val confirmed = trips.filter { it.ticket != null }
    private val spans = confirmed.map { trip ->
        val ticket = checkNotNull(trip.ticket)
        val meeting = TripRules.meeting(trip, notes[trip.bookingId])
        val start = ticket.meeting.dayStartsAt
        // In the morning, or three hours before an early meeting; never past the day itself.
        val from = listOfNotNull(start.plus(MORNING), meeting?.minus(BEFORE)).min()
        Span(trip, meeting, maxOf(from, start), minOf(TripRules.end(ticket), start.plus(Duration.ofDays(1))))
    }

    val reminders: List<Reminder> = confirmed.flatMap { trip ->
        val meeting = TripRules.meeting(trip, notes[trip.bookingId])
        val eve = Reminder.Eve(trip, checkNotNull(trip.ticket).meeting.dayStartsAt, meeting)
        listOfNotNull(eve, meeting?.let { Reminder.Meeting(trip, it) })
    }

    /** The card to show at [now]: of today's tour whose meeting is nearest. */
    fun card(now: Instant): DayCard? = spans.filter { now >= it.from && now < it.until }
        .minByOrNull { it.meeting ?: it.from }
        ?.let { span ->
            val phase = when {
                span.meeting == null -> DayPhase.TODAY
                now < span.meeting -> DayPhase.WAITING
                else -> DayPhase.ON_TOUR
            }
            DayCard(span.trip, span.meeting, phase, span.until)
        }

    /** The next moment after [now] when something of this changes. */
    fun next(now: Instant): Instant? =
        (spans.flatMap { listOfNotNull(it.from, it.meeting, it.until) } + reminders.map { it.at })
            .filter { it > now }.minOrNull()

    private companion object {
        val MORNING: Duration = Duration.ofHours(6)
        val BEFORE: Duration = Duration.ofHours(3)
    }
}

/** How the articles keep in step with the server (docs/hike-guides.md). */
object GuideRules {
    private val CHECK_EVERY: Duration = Duration.ofMinutes(15)

    /** Two changes written in one moment would otherwise be missed. */
    private val FULL_EVERY: Duration = Duration.ofDays(3)
    private val STALE_AFTER: Duration = Duration.ofDays(7)

    /** The site's order of the sections; one this version does not know comes last. */
    val CATEGORIES = listOf("clothing", "gear", "safety", "health", "tips")

    /** Whether to ask the server now; [pull]: the person asked. */
    fun isDue(state: GuidesState, language: String, pull: Boolean, now: Instant): Boolean {
        val last = state.syncedAt
        return pull || state.language != language || last == null || now < last || now >= last.plus(CHECK_EVERY)
    }

    /** `p_since` of the request; null asks for everything. */
    fun since(state: GuidesState, language: String, pull: Boolean, now: Instant): String? {
        val full = state.fullAt
        val fresh = full != null && now >= full && now < full.plus(FULL_EVERY)
        return state.version.takeIf { !pull && state.language == language && fresh }
    }

    fun isStale(state: GuidesState, now: Instant): Boolean = state.syncedAt?.let { now > it.plus(STALE_AFTER) } ?: false

    fun sorted(guides: List<HikeGuide>): List<HikeGuide> =
        guides.sortedWith(compareBy({ place(it.category) }, { it.category }, { it.order }, { it.id }))

    private fun place(category: String) = CATEGORIES.indexOf(category).let { if (it < 0) CATEGORIES.size else it }

    /** Every word of the query is in the title, the summary or the text. Case, «ё» and accents do not matter. */
    fun search(guides: List<HikeGuide>, query: String): List<HikeGuide> {
        val words = fold(query).split(SPACES).filter { it.isNotEmpty() }
        if (words.isEmpty()) return guides
        return guides.filter { guide ->
            val text = fold((listOf(guide.title, guide.summary.orEmpty()) + guide.blocks.map { it.plainText }).joinToString("\n"))
            words.all { it in text }
        }
    }

    /** «Ёлка» and «елка» are one word, and so are «й» and «и»: people type without the marks. */
    private fun fold(text: String): String =
        Normalizer.normalize(text.lowercase(Locale.ROOT), Normalizer.Form.NFD).replace(MARKS, "")

    private val SPACES = Regex("\\s+")
    private val MARKS = Regex("\\p{Mn}+")
}

/** Sunrise and sunset in Bishkek, worked out on the phone (the NOAA equation, within a few minutes). */
class SunTimes(val rise: Instant, val set: Instant) {
    /** 0 at sunrise, 1 at sunset; below 0 or above 1 at night. */
    fun fraction(now: Instant): Float =
        (Duration.between(rise, now).toMillis().toDouble() / Duration.between(rise, set).toMillis()).toFloat()

    companion object {
        private const val LATITUDE = 42.8746
        private const val LONGITUDE = 74.5698
        private const val J2000 = 2_451_545.0
        private const val EPOCH = 2_440_587.5

        fun of(day: LocalDate): SunTimes {
            val noon = day.atTime(12, 0).atZone(BISHKEK).toEpochSecond() / 86_400.0 + EPOCH
            val meanNoon = round(noon - J2000 + 0.0008) - LONGITUDE / 360
            val anomaly = (357.5291 + 0.98560028 * meanNoon) % 360
            val m = rad(anomaly)
            val center = 1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m)
            val ecliptic = rad((anomaly + center + 180 + 102.9372) % 360)
            val transit = J2000 + meanNoon + 0.0053 * sin(m) - 0.0069 * sin(2 * ecliptic)
            val declination = asin(sin(ecliptic) * sin(rad(23.4397)))
            val phi = rad(LATITUDE)
            val half = acos((sin(rad(-0.833)) - sin(phi) * sin(declination)) / (cos(phi) * cos(declination))) / (2 * PI)
            fun moment(julian: Double) = Instant.ofEpochSecond(((julian - EPOCH) * 86_400).toLong())
            return SunTimes(moment(transit - half), moment(transit + half))
        }

        private fun rad(degrees: Double) = degrees * PI / 180
    }
}
