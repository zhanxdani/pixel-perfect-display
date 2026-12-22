package com.tourricon.app.features.widgets

import android.content.Context
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.annotation.StringRes
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.Notifier
import com.tourricon.app.features.battle.Battle
import com.tourricon.app.features.battle.BattleRules
import com.tourricon.app.features.battle.regionName
import com.tourricon.app.features.battle.regionShort
import com.tourricon.app.features.hike.HikeNote
import com.tourricon.app.features.hike.HikeTrip
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.words
import com.tourricon.app.features.widgets.WidgetRoom.Height
import java.time.Instant

/** How much a widget says: by the room it has on the home screen, and the size of the person's text. */
data class WidgetRoom(val wide: Boolean, val height: Height) {
    /** The least height in dp at the usual size of text. */
    enum class Height(val from: Float) { TINY(0f), SHORT(100f), MIDDLE(130f), TALL(168f) }

    companion object {
        /** Three cells: here the second column fits. */
        const val WIDE = 230f

        fun of(width: Float, height: Float, fontScale: Float) =
            WidgetRoom(width >= WIDE * fontScale, Height.entries.last { height >= it.from * fontScale })
    }
}

/**
 * The two widgets drawn with the phone's own views (res/layout/widget_*.xml),
 * in the language and with the words of the iPhone's widgets.
 */
class WidgetViews(private val context: Context) {
    private val notifier = Notifier(context)
    private val format = ToursFormat(AppConfig.language(context))

    /** «2 күндөн кийин» in large letters takes two lines of a small widget. */
    private val isLarge = context.resources.configuration.fontScale > 1.15f

    /** «Следующий тур»: the days until the nearest trip, on its day the countdown to the meeting, then «Тур идёт». */
    fun trip(trip: HikeTrip?, note: HikeNote?, signedIn: Boolean, room: WidgetRoom, now: Instant): RemoteViews =
        RemoteViews(context.packageName, R.layout.widget_trip).apply {
            val moment = trip?.let { WidgetRules.moment(it, note, now) }
            val meeting = (moment as? TripMoment.Meeting)?.at
            val isShort = room.height <= Height.SHORT
            show(R.id.widget_head, room.height != Height.TINY)
            val isTall = room.height == Height.TALL
            val lead = context.getString(R.string.widgets_trip_meetingIn)
            setTextViewText(
                R.id.widget_caption, if (meeting != null && isShort) lead else context.getString(R.string.widgets_trip_label),
            )
            val lines = when {
                isShort -> 1
                isTall -> if (room.wide) 2 else 3
                else -> if (meeting == null && (room.wide || !isLarge)) 2 else 1
            }
            setInt(R.id.widget_when, "setMaxLines", if (isShort) 1 else 2)
            setInt(R.id.widget_title, "setMaxLines", lines)
            show(R.id.widget_lead, meeting != null && !isShort)
            show(R.id.widget_clock, meeting != null)
            show(R.id.widget_when, meeting == null && (trip != null || signedIn))
            if (meeting != null) {
                val base = SystemClock.elapsedRealtime() + (meeting.toEpochMilli() - now.toEpochMilli())
                setChronometer(R.id.widget_clock, base, null, true)
                setTextViewText(R.id.widget_lead, lead)
            }
            val place = trip?.ticket?.meeting?.place?.takeIf { room.wide && isTall && it.isNotBlank() }
            show(R.id.widget_place, place != null)
            if (place != null) {
                setTextViewText(R.id.widget_place, place)
                setTextViewCompoundDrawablesRelative(R.id.widget_place, R.drawable.ic_widget_place, 0, 0, 0)
            }
            if (trip != null && moment != null) {
                setTextViewText(R.id.widget_title, trip.title.ifEmpty { context.getString(R.string.trip_untitled) })
                setTextViewText(R.id.widget_when, words(moment))
                opens(Route.Booking(trip.bookingId).webPath)
            } else {
                setTextViewText(
                    R.id.widget_title, context.getString(if (signedIn) R.string.widgets_trip_none else R.string.widgets_signedOut),
                )
                setTextViewText(R.id.widget_when, context.getString(R.string.widgets_trip_find) + " →")
                opens((if (signedIn) AppTab.TOURS else AppTab.PROFILE).rootPath)
            }
        }

    private fun words(moment: TripMoment): String = when (moment) {
        is TripMoment.InDays ->
            if (moment.days == 1) context.getString(R.string.widgets_trip_tomorrow)
            else counted(moment.days, R.string.widgets_trip_in_one, R.string.widgets_trip_in_few, R.string.widgets_trip_in_many)
        TripMoment.Today, is TripMoment.Meeting -> context.getString(R.string.widgets_trip_today)
        TripMoment.OnTour -> context.getString(R.string.widgets_trip_onTour)
    }

    /**
     * «Моя область»: the place of the person's region in the season, its points
     * and the days left; with more room, the first three regions. [known]: the
     * battle was read at least once.
     */
    fun season(season: Battle?, known: Boolean, room: WidgetRoom, now: Instant): RemoteViews =
        RemoteViews(context.packageName, R.layout.widget_season).apply {
            val running = season?.running
            setTextViewText(
                R.id.widget_caption, running?.names?.text(format.language) ?: context.getString(R.string.widgets_gallery_season_name),
            )
            val regions = season?.regions.orEmpty().sortedBy { it.place }
            val mine = season?.me?.takeIf { it.joined }?.let { me -> regions.firstOrNull { it.code == me.region } }
            val leader = regions.firstOrNull()
            val isTall = room.height == Height.TALL
            show(R.id.widget_head, room.height != Height.TINY)
            setInt(R.id.widget_title, "setMaxLines", if (mine == null) if (isTall) 4 else 3 else if (isTall) 2 else 1)
            // «Иссык-Кульская область» where it stands alone, «Иссык-Куль» next to the others.
            val isWhole = isTall && !room.wide
            setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP, if (mine == null || isWhole) 14f else 16f)
            setTextViewText(
                R.id.widget_title,
                when {
                    mine != null -> if (isWhole) region(mine.code) else short(mine.code)
                    running != null -> context.getString(R.string.widgets_season_choose)
                    known -> context.getString(R.string.widgets_season_closed)
                    else -> context.getString(R.string.widgets_gallery_season_text)
                },
            )
            show(R.id.widget_standing, mine != null)
            if (mine != null) {
                setTextViewText(R.id.widget_place, "#${mine.place}")
                setTextViewTextSize(R.id.widget_place, TypedValue.COMPLEX_UNIT_SP, if (room.height > Height.SHORT) 30f else 20f)
                setTextColor(R.id.widget_place, context.getColor(medal(mine.place)))
                setTextViewText(R.id.widget_of, context.words(R.string.widgets_season_of, "count" to maxOf(regions.size, BattleRules.REGIONS.size)))
            }
            val second = when {
                !isTall -> null
                mine != null -> points(mine.points)
                running != null && leader != null -> context.words(R.string.widgets_season_leader, "region" to short(leader.code))
                else -> null
            }
            show(R.id.widget_points, second != null)
            setTextViewText(R.id.widget_points, second.orEmpty())
            val days = running?.endsAt?.let { BattleRules.daysLeft(it, now) }
            show(R.id.widget_left, days != null && room.height > Height.SHORT)
            if (days != null) {
                setTextViewText(
                    R.id.widget_left,
                    if (days == 0) context.getString(R.string.widgets_season_lastDay)
                    else counted(days, R.string.widgets_season_left_one, R.string.widgets_season_left_few, R.string.widgets_season_left_many),
                )
            }
            show(R.id.widget_leaders, room.wide && regions.isNotEmpty())
            for ((index, ids) in LEADERS.withIndex()) {
                val row = regions.getOrNull(index)
                show(ids.row, row != null)
                if (row == null) continue
                setTextViewText(ids.name, short(row.code))
                setTextViewText(ids.points, format.number(row.points))
            }
            opens(AppTab.BATTLE.rootPath)
        }

    private fun region(code: String) = regionName(code)?.let(context::getString) ?: code
    private fun short(code: String) = regionShort(code)?.let(context::getString) ?: code
    private fun points(n: Int) = counted(n, R.string.widgets_season_points_one, R.string.widgets_season_points_few, R.string.widgets_season_points_many)

    private fun medal(place: Int): Int = when (place) {
        1 -> R.color.widget_gold
        2 -> R.color.widget_silver
        3 -> R.color.widget_bronze
        else -> R.color.widget_mint
    }

    /** «через 3 дня», «ещё 5 дней», «12 очков». */
    private fun counted(n: Int, @StringRes one: Int, @StringRes few: Int, @StringRes many: Int): String {
        val form = format.form(n)
        return context.words(if (form == 0) one else if (form == 1) few else many, "n" to format.number(n))
    }

    private fun RemoteViews.show(id: Int, shown: Boolean) = setViewVisibility(id, if (shown) View.VISIBLE else View.GONE)

    private fun RemoteViews.opens(path: String) = setOnClickPendingIntent(android.R.id.background, notifier.opening(path))

    private class Leader(val row: Int, val name: Int, val points: Int)

    private companion object {
        val LEADERS = listOf(
            Leader(R.id.widget_leader_1, R.id.widget_leader_1_name, R.id.widget_leader_1_points),
            Leader(R.id.widget_leader_2, R.id.widget_leader_2_name, R.id.widget_leader_2_points),
            Leader(R.id.widget_leader_3, R.id.widget_leader_3_name, R.id.widget_leader_3_points),
        )
    }
}
