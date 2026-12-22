package com.tourricon.app.features.hike

import android.Manifest
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import androidx.core.net.toUri
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.MainActivity
import com.tourricon.app.app.Route
import com.tourricon.app.app.TourriconApplication
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.design.Palette
import com.tourricon.app.features.tours.words
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.launch

/**
 * The live card of the tour's day and the reminders (DayRules), as the phone's
 * notifications. «Сбор через 1:20» is the system's own countdown, so it goes
 * on with the app closed; an alarm wakes the app only when something changes:
 * the morning, the reminder, the meeting, the end.
 *
 * On Android 16 and newer the card asks to be a Live Update: it stands at the
 * top of the lock screen and as a chip next to the clock. On older ones it is
 * an ordinary notification that stays in its place.
 */
class TourDay(
    private val context: Context,
    private val prefs: SharedPreferences,
    private val now: () -> Instant,
) {
    private val manager = NotificationManagerCompat.from(context)

    /** The person's own switch; on until they turn it off. */
    var isOn by mutableStateOf(prefs.getBoolean(ON, true))
        private set

    /** The booking whose card is on the screen now. */
    var shown by mutableStateOf<String?>(null)
        private set

    /** Turned on again, the card comes back even if it was swiped away. */
    fun turn(on: Boolean) {
        isOn = on
        prefs.edit {
            putBoolean(ON, on)
            if (on) remove(DISMISSED)
        }
    }

    /** The person swiped the card away: it does not come back for this booking. */
    fun dismissed(bookingId: String) {
        shown = null
        prefs.edit { putString(DISMISSED, bookingId) }
    }

    /** Brings the notifications and the alarm to what is known now. [remind]: the alarm rang, reminders are due. */
    fun show(trips: List<HikeTrip>, notes: Map<String, HikeNote>, remind: Boolean) {
        val at = now()
        val rules = DayRules(trips, notes)
        val allowed = isAllowed()
        if (remind && allowed) remind(rules.reminders, at)
        val card = rules.card(at)
            ?.takeIf { allowed && isOn && it.trip.bookingId != prefs.getString(DISMISSED, null) }
        if (card == null) manager.cancel(CARD, 0) else post(CARD, card(card, at))
        shown = card?.trip?.bookingId
        wakeAt(rules.next(at)?.takeIf { allowed })
    }

    private fun isAllowed() = manager.areNotificationsEnabled()

    private fun post(tag: String, notification: NotificationCompat.Builder) {
        // Asked for by the switch and by the meeting time (NotificationsAccess).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        manager.notify(tag, 0, notification.build())
    }

    // The words

    private fun card(card: DayCard, at: Instant): NotificationCompat.Builder {
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(CARD, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName(context.getString(R.string.notify_day))
                .setDescription(context.getString(R.string.notify_day_text))
                .setShowBadge(false)
                .build(),
        )
        val trip = card.trip
        val ticket = trip.ticket
        val state = when (card.phase) {
            DayPhase.TODAY -> context.getString(R.string.wallet_activity_today)
            DayPhase.WAITING -> context.words(R.string.wallet_activity_meetingAt, "time" to clock(trip, card.meeting))
            DayPhase.ON_TOUR -> context.getString(R.string.wallet_activity_onTour)
        }
        val more = if (card.phase == DayPhase.ON_TOUR) {
            ticket?.endsAt?.takeIf { it == card.until }
                ?.let { context.words(R.string.wallet_activity_until, "time" to clock(trip, it)) }
        } else {
            ticket?.meeting?.place
        }
        val builder = base(CARD, title(trip), listOfNotNull(state, more).joinToString(" · "), Route.Ticket(trip.bookingId).webPath)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setTimeoutAfter(Duration.between(at, card.until).toMillis())
            .setDeleteIntent(HikeReceiver.intent(context, HikeReceiver.DISMISSED, trip.bookingId))
            .addAction(
                0, context.getString(R.string.trip_writeGuide),
                open(Route.BookingChat(trip.bookingId, organizer = false).webPath),
            )
            .setRequestPromotedOngoing(true)
            .setShowWhen(false)
        if (card.phase == DayPhase.WAITING && card.meeting != null) {
            builder.setShowWhen(true).setWhen(card.meeting.toEpochMilli())
                .setUsesChronometer(true).setChronometerCountDown(true)
        }
        return builder
    }

    private fun remind(reminders: List<Reminder>, at: Instant) {
        val done = prefs.getStringSet(REMINDED, null).orEmpty()
        val due = reminders.filter { it.at <= at && at < it.meeting && it.id !in done }
        for (reminder in due) {
            manager.createNotificationChannel(
                NotificationChannelCompat.Builder(REMINDERS, NotificationManagerCompat.IMPORTANCE_HIGH)
                    .setName(context.getString(R.string.notify_reminders)).build(),
            )
            // An alarm may be late, and the phone may have been off: «через два часа» is said only when it is so.
            val late = at > reminder.at.plus(Duration.ofMinutes(20))
            val time = clock(reminder.trip, reminder.meeting)
            val place = reminder.trip.ticket?.meeting?.place
            post(
                "hike:${reminder.trip.bookingId}",
                base(
                    REMINDERS,
                    context.words(if (late) R.string.reminder_soon else R.string.reminder_title, "tour" to title(reminder.trip)),
                    if (place == null) {
                        context.words(R.string.reminder_body, "time" to time)
                    } else {
                        context.words(R.string.reminder_body_place, "time" to time, "place" to place)
                    },
                    AppTab.HIKE.rootPath,
                )
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setAutoCancel(true),
            )
        }
        val known = reminders.mapTo(mutableSetOf()) { it.id }
        prefs.edit { putStringSet(REMINDED, done.filterTo(mutableSetOf()) { it in known } + due.map { it.id }) }
    }

    private fun base(channel: String, title: String, text: String, path: String) =
        NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(Palette.of(dark = false).accent.toArgb())
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open(path))

    /** Opens a place of the app by its address on the site (MainActivity.follow). */
    private fun open(path: String): PendingIntent = PendingIntent.getActivity(
        context, 0,
        Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData((AppConfig.SITE + path).toUri()),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun title(trip: HikeTrip) = trip.title.ifEmpty { context.getString(R.string.trip_untitled) }

    // The alarm

    /**
     * Without the right to exact alarms (Android 14 gives it only by hand)
     * two are set: one is at most ten minutes late but waits while the phone
     * lies still in the night, the other wakes it even then, within the hour.
     * The first to ring replaces both.
     */
    private fun wakeAt(moment: Instant?) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val soon = HikeReceiver.intent(context, HikeReceiver.WAKE, "soon")
        val asleep = HikeReceiver.intent(context, HikeReceiver.WAKE, "asleep")
        alarms.cancel(soon)
        alarms.cancel(asleep)
        val at = (moment ?: return).toEpochMilli()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, asleep)
        } else {
            alarms.setWindow(AlarmManager.RTC_WAKEUP, at, Duration.ofMinutes(10).toMillis(), soon)
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, asleep)
        }
    }

    companion object {
        const val CARD = "tour-day"
        const val REMINDERS = "tour-reminders"
        private const val ON = "card"
        private const val DISMISSED = "card.dismissed"
        private const val REMINDED = "reminded"
    }
}

private val CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/** The clock of the place where a trip gathers: a tour abroad has its own. */
val HikeTrip.zone: ZoneId
    get() = ticket?.meeting?.zone?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: BISHKEK

/** «07:30» at the meeting point. */
fun clock(trip: HikeTrip, moment: Instant?): String = moment?.atZone(trip.zone)?.format(CLOCK).orEmpty()

/** The alarm, the start of the phone, a new version of the app and the swipe of the live card. */
class HikeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val hike = (context.applicationContext as TourriconApplication).graph.hike
        when (intent.action) {
            DISMISSED -> hike.day.dismissed(intent.data?.schemeSpecificPart.orEmpty())
            WAKE, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                val done = goAsync()
                hike.scope.launch {
                    try {
                        hike.wake()
                    } finally {
                        done.finish()
                    }
                }
            }
        }
    }

    companion object {
        const val WAKE = "com.tourricon.app.WAKE"
        const val DISMISSED = "com.tourricon.app.DISMISSED"

        fun intent(context: Context, action: String, about: String): PendingIntent = PendingIntent.getBroadcast(
            context, 0,
            Intent(context, HikeReceiver::class.java).setAction(action).setData("hike:$about".toUri()),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}
