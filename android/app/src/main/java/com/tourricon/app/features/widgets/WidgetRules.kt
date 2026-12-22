package com.tourricon.app.features.widgets

import com.tourricon.app.core.BISHKEK
import com.tourricon.app.features.battle.Battle
import com.tourricon.app.features.hike.HikeNote
import com.tourricon.app.features.hike.HikeTrip
import com.tourricon.app.features.hike.TripRules
import com.tourricon.app.features.hike.day
import java.time.Instant
import java.time.temporal.ChronoUnit

/** What «Следующий тур» says about the trip at a moment. */
sealed interface TripMoment {
    /** 1 — tomorrow. */
    data class InDays(val days: Int) : TripMoment

    /** The day of the tour, no hour given. */
    data object Today : TripMoment

    /** The day of the tour, before the meeting. */
    data class Meeting(val at: Instant) : TripMoment
    data object OnTour : TripMoment
}

/** What the widgets show, and until when it is true: no phone here, the tests run it as it is. */
object WidgetRules {
    /** The nearest confirmed trip that is not over. */
    fun trip(trips: List<HikeTrip>, now: Instant): HikeTrip? = TripRules.upcoming(trips, now).firstOrNull { it.ticket != null }

    fun moment(trip: HikeTrip, note: HikeNote?, now: Instant): TripMoment {
        val days = ChronoUnit.DAYS.between(TripRules.today(now), day(trip.date)).toInt()
        val meeting = TripRules.meeting(trip, note)
        return when {
            days > 0 -> TripMoment.InDays(days)
            // The second day of a trek.
            days < 0 -> TripMoment.OnTour
            meeting == null -> TripMoment.Today
            now < meeting -> TripMoment.Meeting(meeting)
            else -> TripMoment.OnTour
        }
    }

    /** The season while it goes on: the kept one may be over by now. */
    fun season(battle: Battle?, now: Instant): Battle? =
        battle?.takeIf { known -> known.running?.let { now < it.endsAt } == true }

    /** The next moment at which a widget must say something else: the midnight, the meeting, the end. */
    fun redrawAt(trip: HikeTrip?, note: HikeNote?, season: Battle?, now: Instant): Instant? {
        if (trip == null && season == null) return null
        val midnight = TripRules.today(now).plusDays(1).atStartOfDay(BISHKEK).toInstant()
        return listOfNotNull(
            midnight,
            trip?.let { TripRules.meeting(it, note) },
            trip?.ticket?.let(TripRules::end),
            season?.running?.endsAt,
        ).filter { it > now }.min()
    }
}
