package com.tourricon.app.features.widgets

import android.app.AlarmManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.widget.Chronometer
import android.widget.FrameLayout
import android.widget.GridLayout
import android.widget.RemoteViews
import android.widget.TextView
import androidx.core.content.pm.ShortcutManagerCompat
import com.github.takahirom.roborazzi.captureRoboImage
import com.tourricon.app.R
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppGraph
import com.tourricon.app.features.battle.Battle
import com.tourricon.app.features.battle.BattleHome
import com.tourricon.app.features.battle.BattleMe
import com.tourricon.app.features.battle.BattleSeason
import com.tourricon.app.features.battle.Names
import com.tourricon.app.features.battle.RegionScore
import com.tourricon.app.features.hike.HikeNote
import com.tourricon.app.features.hike.HikeTrip
import com.tourricon.app.features.hike.bishkek
import com.tourricon.app.features.hike.ticket
import com.tourricon.app.features.hike.trip
import java.time.Instant
import java.util.Locale
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The widgets of the home screen: what they say and when, and how they look in each size. */
class WidgetsTest : ScreenTest() {
    private val morning = bishkek("2026-12-22", "09:00")

    private fun season(
        me: BattleMe? = BattleMe(joined = true, region = "naryn"), ends: Instant = bishkek("2027-03-01", "00:00"), status: String = "active",
    ) = Battle(
        open = true,
        season = BattleSeason(Names("Зимний сезон", "Winter season", "Кышкы сезон"), bishkek("2026-12-01", "00:00"), ends, status),
        regions = listOf(
            RegionScore("issyk_kul", points = 18420, place = 1), RegionScore("naryn", points = 15210, place = 2),
            RegionScore("chui", points = 14980, place = 3), RegionScore("bishkek", points = 9100, place = 4),
        ),
        me = me,
    )

    // The rules

    @Test fun theDaysThenTheMeetingThenTheTour() {
        val trip = trip(ticket("a", "2026-12-24"))
        fun at(date: String, time: String, note: HikeNote? = null) = WidgetRules.moment(trip, note, bishkek(date, time))
        assertEquals(TripMoment.InDays(2), at("2026-12-22", "23:59"))
        assertEquals(TripMoment.InDays(1), at("2026-12-23", "00:00"))
        assertEquals(TripMoment.Meeting(bishkek("2026-12-24", "07:30")), at("2026-12-24", "00:00"))
        // The person's own note of the meeting comes first.
        assertEquals(TripMoment.Meeting(bishkek("2026-12-24", "06:45")), at("2026-12-24", "06:00", HikeNote(meeting = 405)))
        assertEquals(TripMoment.OnTour, at("2026-12-24", "07:30"))
        val noHour = trip(ticket("b", "2026-12-24", time = null))
        assertEquals(TripMoment.Today, WidgetRules.moment(noHour, null, bishkek("2026-12-24", "12:00")))
        val trek = trip(ticket("c", "2026-12-20", hours = 96.0))
        assertEquals(TripMoment.OnTour, WidgetRules.moment(trek, null, morning))
    }

    @Test fun aRequestWithoutAnAnswerIsNotATripYet() {
        val asked = HikeTrip("asked", "2026-12-23", "Сон-Куль")
        val sure = trip(ticket("sure", "2026-12-24"))
        assertEquals("sure", WidgetRules.trip(listOf(asked, sure), morning)?.bookingId)
        assertNull(WidgetRules.trip(listOf(asked), morning))
        assertNull(WidgetRules.trip(listOf(sure), bishkek("2026-12-24", "16:30")))
    }

    @Test fun itIsDrawnAgainWhenTimeChangesIt() {
        val trip = trip(ticket("a", "2026-12-24"))
        assertNull(WidgetRules.redrawAt(null, null, null, morning))
        assertEquals(bishkek("2026-12-23", "00:00"), WidgetRules.redrawAt(trip, null, null, morning))
        assertEquals(bishkek("2026-12-24", "07:30"), WidgetRules.redrawAt(trip, null, null, bishkek("2026-12-24", "01:00")))
        assertEquals(bishkek("2026-12-24", "16:30"), WidgetRules.redrawAt(trip, null, null, bishkek("2026-12-24", "07:30")))
        val ending = season(ends = bishkek("2026-12-22", "18:00"))
        assertEquals(bishkek("2026-12-22", "18:00"), WidgetRules.redrawAt(null, null, ending, morning))
        // A season that is over is not shown, even if the app was not opened since.
        assertNull(WidgetRules.season(ending, bishkek("2026-12-22", "18:00")))
        assertNull(WidgetRules.season(season().copy(open = false), morning))
        // One that has not begun yet.
        assertNull(WidgetRules.season(season(status = "upcoming"), morning))
    }

    // The look

    private class Shown(val views: RemoteViews, val width: Int, val height: Int)

    /** The widgets on a home screen, each in its size. */
    private fun shoot(name: String, context: Context, columns: Int, vararg shown: Shown) = compose.runOnUiThread {
        val density = context.resources.displayMetrics.density
        fun px(dp: Int) = (dp * density).toInt()
        val grid = GridLayout(context).apply {
            columnCount = columns
            setBackgroundColor(Color.rgb(0x9F, 0xB4, 0xC0))
            setPadding(px(8), px(8), px(8), px(8))
        }
        for (one in shown) {
            val cell = FrameLayout(context)
            cell.addView(one.views.apply(context, cell))
            grid.addView(
                cell,
                GridLayout.LayoutParams().apply {
                    width = px(one.width)
                    height = px(one.height)
                    setMargins(px(8), px(8), px(8), px(8))
                },
            )
        }
        compose.activity.setContentView(grid, ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        grid.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED)
        grid.layout(0, 0, grid.measuredWidth, grid.measuredHeight)
        for (index in 0 until grid.childCount) fits(grid.getChildAt(index))
        grid.captureRoboImage("build/screenshots/$name.png")
    }

    /** No line of a widget is cut by its edge. */
    private fun fits(cell: View) {
        fun check(view: View, bottom: Int) {
            if (view.visibility != View.VISIBLE) return
            if (view is TextView) assertTrue("«${view.text}» is cut", view.height > 0 && view.height >= view.layout.height)
            if (view is ViewGroup) {
                for (index in 0 until view.childCount) {
                    val child = view.getChildAt(index)
                    assertTrue("a child of $view is below it", child.visibility != View.VISIBLE || child.bottom <= view.height)
                    check(child, bottom)
                }
            }
        }
        check(cell, cell.height)
    }

    private fun tripIn(context: Context, trip: HikeTrip?, at: Instant, width: Int, height: Int, signedIn: Boolean = true): Shown {
        val room = WidgetRoom.of(width.toFloat(), height.toFloat(), context.resources.configuration.fontScale)
        return Shown(WidgetViews(context).trip(trip, null, signedIn, room, at), width, height)
    }

    private fun seasonIn(context: Context, battle: Battle?, width: Int, height: Int, known: Boolean = true): Shown {
        val room = WidgetRoom.of(width.toFloat(), height.toFloat(), context.resources.configuration.fontScale)
        return Shown(WidgetViews(context).season(battle, known, room, morning), width, height)
    }

    @Config(qualifiers = HOME)
    @Test fun theNextTour() {
        val context = compose.activity
        val trip = trip(ticket("a", "2026-12-24"))
        shoot(
            "widget-trip", context, 2,
            tripIn(context, trip, morning, 160, 180), tripIn(context, trip, morning, 320, 180),
            tripIn(context, trip, bishkek("2026-12-24", "06:10"), 160, 180), tripIn(context, trip, bishkek("2026-12-24", "06:10"), 320, 180),
            tripIn(context, trip, bishkek("2026-12-23", "10:00"), 160, 132), tripIn(context, trip, bishkek("2026-12-24", "10:00"), 320, 110),
            tripIn(context, null, morning, 160, 180), tripIn(context, null, morning, 320, 132, signedIn = false),
            tripIn(context, trip, bishkek("2026-12-24", "06:10"), 160, 110), tripIn(context, trip, bishkek("2026-12-24", "06:10"), 320, 132),
        )
    }

    @Config(qualifiers = HOME)
    @Test fun myRegion() {
        val context = compose.activity
        shoot(
            "widget-season", context, 2,
            seasonIn(context, season(), 160, 180), seasonIn(context, season(), 320, 180),
            seasonIn(context, season(me = null), 160, 180), seasonIn(context, season(me = null), 320, 132),
            seasonIn(context, null, 160, 132), seasonIn(context, season(), 320, 110),
            seasonIn(context, null, 160, 180, known = false), seasonIn(context, season(), 320, 132),
            seasonIn(context, season(BattleMe(joined = true, region = "issyk_kul")), 160, 180),
            seasonIn(context, season(BattleMe(joined = true, region = "issyk_kul"), ends = bishkek("2026-12-22", "23:00")), 320, 180),
        )
    }

    @Config(qualifiers = HOME)
    @Test fun largeTextAndKyrgyz() {
        val context = compose.activity.createConfigurationContext(
            Configuration(compose.activity.resources.configuration).apply {
                fontScale = 1.5f
                setLocale(Locale.forLanguageTag("ky"))
            },
        )
        val trip = trip(ticket("a", "2026-12-24"))
        shoot(
            "widget-large-text", context, 2,
            tripIn(context, trip, morning, 160, 200), tripIn(context, trip, bishkek("2026-12-24", "06:10"), 320, 260),
            seasonIn(context, season(), 160, 200), seasonIn(context, season(), 320, 260),
            tripIn(context, trip, bishkek("2026-12-24", "06:10"), 160, 150), seasonIn(context, season(me = null), 380, 200), tripIn(context, trip, morning, 160, 260),
        )
    }

    // The phone

    private fun place(widget: Class<out TourriconWidget>, id: Int) {
        val manager = AppWidgetManager.getInstance(compose.activity)
        shadowOf(manager).setAllowedToBindAppWidgets(true)
        assertTrue(manager.bindAppWidgetIdIfAllowed(id, ComponentName(compose.activity, widget)))
    }

    private fun <V : View> drawn(id: Int, text: Int): V? =
        shadowOf(AppWidgetManager.getInstance(compose.activity)).getViewFor(id)?.findViewById<V>(text)

    @Suppress("DEPRECATION")
    private fun redraws() = shadowOf(compose.activity.getSystemService(AlarmManager::class.java)).scheduledAlarms
        .filter { shadowOf(it.operation).savedIntent.action == TourriconWidget.REDRAW }

    private fun AppGraph.run(work: suspend AppGraph.() -> Unit) {
        var done = false
        compose.runOnUiThread { scope.launch { work(); done = true } }
        until { done }
    }

    @Test fun theyFollowWhatThePhoneKnows() {
        now = { morning }
        answer("/rest/v1/rpc/my_tour_tickets", TICKETS)
        answer("/rest/v1/bookings", "[]")
        val graph = graph(person)
        // Without a screen of Compose each look at what was drawn waits two seconds for one.
        show(null) {}
        // Nothing on the home screen: nothing is drawn, and nothing wakes the app.
        graph.run { redrawNow() }
        assertEquals(0, redraws().size)

        place(NextTripWidget::class.java, 1)
        place(SeasonWidget::class.java, 2)
        graph.run { redrawNow() }
        assertEquals("Поездок пока нет", drawn<TextView>(1, R.id.widget_title)?.text.toString())
        assertEquals(0, redraws().size)

        compose.runOnUiThread { graph.widgets.start() }
        graph.run { hike.refreshTrips(force = true) }
        until { drawn<TextView>(1, R.id.widget_title)?.text.toString() == "Ледник Ак-Сай" }
        assertEquals("через 2 дня", drawn<TextView>(1, R.id.widget_when)?.text.toString())
        assertEquals(bishkek("2026-12-23", "00:00").toEpochMilli(), redraws().single().triggerAtMs)

        graph.run { battle.keepHome(BattleHome(season()), "u") }
        until { drawn<TextView>(2, R.id.widget_place)?.text.toString() == "#2" }

        // Somebody who signed out leaves nothing of theirs on the home screen.
        graph.start()
        graph.run { sessions.signOut() }
        until { drawn<TextView>(1, R.id.widget_title)?.text.toString() == "Войдите в Tourricon" }
        until { drawn<View>(2, R.id.widget_standing)?.visibility != View.VISIBLE }
    }

    private suspend fun AppGraph.redrawNow() = widgets.redraw()

    @Test fun theCountdownRuns() {
        val views = WidgetViews(compose.activity)
        val trip = trip(ticket("a", "2026-12-24"))
        val room = WidgetRoom(wide = false, height = WidgetRoom.Height.TALL)
        val clock = compose.runOnIdle {
            views.trip(trip, null, true, room, bishkek("2026-12-24", "06:10")).apply(compose.activity, FrameLayout(compose.activity))
                .findViewById<Chronometer>(R.id.widget_clock)
        }
        assertEquals(View.VISIBLE, clock.visibility)
        assertTrue(clock.isCountDown)
        assertTrue("«${clock.text}»", clock.text.toString().startsWith("1:"))
    }

    @Test fun theShortcutOpensTheCamera() {
        setShortcuts(compose.activity)
        val shortcut = ShortcutManagerCompat.getDynamicShortcuts(compose.activity).single()
        assertEquals("Отметить поход", shortcut.shortLabel)
        assertEquals("/account/xp/claim", shortcut.intent.data?.path)
    }

    private companion object {
        const val HOME = "ru-w600dp-h1200dp-xhdpi"

        const val TICKETS = """[{"booking_id":"b1","reference":"1A2B3C4D","date":"2026-12-24","people":2,
          "tour":{"slug":"ala-archa","title":"Ледник Ак-Сай"},"hours":9,
          "meeting":{"place":"Бишкек","day_starts_at":"2026-12-23T18:00:00Z","starts_at":"2026-12-24T01:30:00Z"},
          "ends_at":"2026-12-24T10:30:00Z","organizer":{"name":"Айбек","phone":"+996555123456"}}]"""
    }
}
