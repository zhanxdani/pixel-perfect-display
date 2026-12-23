package com.tourricon.app.features.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.widget.RemoteViews
import com.tourricon.app.app.TourriconApplication
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.features.battle.BattleSection
import com.tourricon.app.features.hike.HikeSection
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

/**
 * The widgets of the home screen (docs/android-app.md, «Виджеты»). They draw
 * what the app read last and ask the network for nothing. They are drawn again
 * when the trips, the notes or the battle change on the phone, and at the
 * moments when time alone changes them (WidgetRules.redrawAt).
 */
class HomeWidgets(
    private val context: Context,
    private val sessions: SessionStore,
    private val hike: HikeSection,
    private val battle: BattleSection,
    private val scope: CoroutineScope,
    private val now: () -> Instant,
) {
    private val manager: AppWidgetManager? = AppWidgetManager.getInstance(context)

    fun start() {
        scope.launch {
            combine(hike.trips, hike.notes, battle.homes, sessions.session) { _, _, _, _ -> }.collectLatest { redraw() }
        }
    }

    suspend fun redraw() {
        val trips = placed(NextTripWidget::class.java)
        val seasons = placed(SeasonWidget::class.java)
        if (trips.isEmpty() && seasons.isEmpty()) return wakeAt(null)
        val at = now()
        val views = WidgetViews(context)
        val session = sessions.session.value
        val (kept, notes) = if (trips.isEmpty()) emptyList<Nothing>() to emptyMap() else hike.kept()
        val trip = WidgetRules.trip(kept, at)
        val note = trip?.let { notes[it.bookingId] }
        val home = if (seasons.isEmpty()) null else battle.keptHome(session?.user?.id)
        val season = WidgetRules.season(home?.battle, at)
        for (id in trips) draw(id) { views.trip(trip, note, session != null, it, at) }
        for (id in seasons) draw(id) { views.season(season, known = home != null, it, at) }
        wakeAt(WidgetRules.redrawAt(trip, note, season, at))
    }

    private fun placed(widget: Class<out TourriconWidget>): IntArray =
        manager?.getAppWidgetIds(ComponentName(context, widget)) ?: IntArray(0)

    /** From Android 12 the phone itself chooses among the sizes; before it the widget's own size is asked for. */
    private fun draw(id: Int, views: (WidgetRoom) -> RemoteViews) {
        val manager = manager ?: return
        val scale = context.resources.configuration.fontScale
        val drawn = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val sizes = listOf(0f, WidgetRoom.WIDE).flatMap { width ->
                WidgetRoom.Height.entries.map { SizeF(maxOf(width * scale, 1f), maxOf(it.from * scale, 1f)) }
            }
            RemoteViews(sizes.associateWith { views(WidgetRoom.of(it.width, it.height, scale)) })
        } else {
            val options = manager.getAppWidgetOptions(id)
            // The phone held upright: the least width and the greatest height.
            val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 150)
            val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 150)
            views(WidgetRoom.of(width.toFloat(), height.toFloat(), scale))
        }
        manager.updateAppWidget(id, drawn)
    }

    /** Not a wake-up: nobody looks at a widget while the phone sleeps. */
    private fun wakeAt(moment: Instant?) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val redraw = PendingIntent.getBroadcast(
            context, 0, Intent(context, NextTripWidget::class.java).setAction(TourriconWidget.REDRAW),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        if (moment == null) alarms.cancel(redraw)
        else alarms.setWindow(AlarmManager.RTC, moment.toEpochMilli(), Duration.ofMinutes(10).toMillis(), redraw)
    }
}

/** The system asks for a picture: a new widget, another size, the start of the phone, another language or clock. */
abstract class TourriconWidget : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action in SETOFF) redraw(context) else super.onReceive(context, intent)
    }

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = redraw(context)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) redraw(context)
    }

    /** The last one is gone: the alarm goes with it. */
    override fun onDisabled(context: Context) = redraw(context)

    private fun redraw(context: Context) {
        val graph = (context.applicationContext as TourriconApplication).graph
        val done = goAsync()
        graph.scope.launch {
            try {
                graph.widgets.redraw()
            } finally {
                done.finish()
            }
        }
    }

    companion object {
        const val REDRAW = "com.tourricon.app.REDRAW"
        private val SETOFF = setOf(REDRAW, Intent.ACTION_LOCALE_CHANGED, Intent.ACTION_TIME_CHANGED)
    }
}

/** «Следующий тур». */
class NextTripWidget : TourriconWidget()

/** «Моя область». */
class SeasonWidget : TourriconWidget()
