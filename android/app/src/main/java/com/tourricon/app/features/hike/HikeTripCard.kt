package com.tourricon.app.features.hike

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Hiking
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.NotificationAccess
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.rememberNotificationAccess
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.words
import java.time.Instant
import java.util.Locale
import kotlinx.coroutines.launch

/** The nearest confirmed trip: when, where, with whom, and the ways to the ticket and the guide. */
@Composable
fun TripCard(trip: HikeTrip, note: HikeNote, now: Instant, format: ToursFormat) {
    val hike = LocalGraph.current.hike
    val navigator = LocalNavigator.current
    val access = rememberNotificationAccess()
    var editing by rememberSaveable { mutableStateOf(false) }
    val meeting = TripRules.meeting(trip, note)
    val today = DayRules(listOf(trip), mapOf(trip.bookingId to note)).card(now)

    AppCard {
        Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.l)) {
            Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
                if (today == null) {
                    Pill(stringResource(R.string.trip_nearest), Tone.ACCENT)
                } else {
                    Pill(
                        when (today.phase) {
                            DayPhase.TODAY -> stringResource(R.string.wallet_activity_today)
                            DayPhase.WAITING -> words(R.string.wallet_activity_meetingAt, "time" to clock(trip, meeting))
                            DayPhase.ON_TOUR -> stringResource(R.string.wallet_activity_onTour)
                        },
                        Tone.GOOD,
                    )
                }
                Text(
                    trip.title.ifEmpty { stringResource(R.string.trip_untitled) },
                    Modifier.semantics { heading() },
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                )
            }
            Fact(Icons.Rounded.CalendarMonth, R.string.trip_date, format.full(day(trip.date)))
            Fact(
                Icons.Rounded.Schedule, R.string.trip_meeting,
                when {
                    meeting == null -> stringResource(R.string.trip_meeting_unknown)
                    // A tour in another country gathers by the clock of that place.
                    trip.zone != BISHKEK -> clock(trip, meeting)
                    else -> words(R.string.trip_meeting_value, "time" to clock(trip, meeting))
                },
            )
            trip.ticket?.meeting?.place?.let { Fact(Icons.Rounded.Place, R.string.trip_place, it) }
            trip.ticket?.organizer?.name?.let { Fact(Icons.Rounded.Hiking, R.string.trip_guide, it) }
            Reminding(meeting, now, access) { editing = true }
            Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
                TicketButton(trip.bookingId)
                AppButton(
                    stringResource(R.string.trip_writeGuide),
                    { navigator.push(Route.BookingChat(trip.bookingId, organizer = false)) },
                    kind = ButtonKind.SECONDARY,
                    icon = Icons.Rounded.Forum,
                )
                TextButton({ navigator.push(Route.Booking(trip.bookingId)) }, Modifier.align(Alignment.CenterHorizontally)) {
                    Text(stringResource(R.string.trip_openBooking))
                }
            }
        }
    }
    if (editing) {
        // The time of the note is Bishkek's, as its words say.
        val minutes = meeting?.atZone(BISHKEK)?.let { it.hour * 60 + it.minute }
        MeetingSheet(minutes ?: (8 * 60), canRemove = note.meeting != null, onClose = { editing = false }) { chosen ->
            hike.scope.launch { hike.note(trip.bookingId) { it.copy(meeting = chosen) } }
            if (chosen != null) access.offer()
        }
    }
}

@Composable
private fun Fact(icon: ImageVector, name: Int, value: String) = Row(
    Modifier.semantics(mergeDescendants = true) {},
    Arrangement.spacedBy(Space.m),
) {
    Icon(icon, null, Modifier.padding(top = 2.dp).size(22.dp), tint = MaterialTheme.colorScheme.primary)
    Column(Modifier.weight(1f)) {
        Text(
            stringResource(name),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(value, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
    }
}

/** Whether the phone will remind two hours before the meeting, and what is missing for it. */
@Composable
private fun Reminding(meeting: Instant?, now: Instant, access: NotificationAccess, onEdit: () -> Unit) = Column {
    val passed = meeting != null && now >= meeting.minus(Reminder.LEAD)
    if (!passed) {
        val works = meeting != null && access.isAllowed
        Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
            Icon(
                if (meeting != null && !access.isAllowed) Icons.Rounded.NotificationsOff else Icons.Rounded.NotificationsActive,
                null,
                Modifier.size(22.dp),
                tint = if (works) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
            )
            Quiet(
                stringResource(
                    when {
                        meeting == null -> R.string.trip_reminder_needTime
                        access.isAllowed -> R.string.trip_reminder_on
                        else -> R.string.trip_reminder_off
                    },
                ),
                Modifier.weight(1f),
            )
        }
    }
    Row(Modifier.padding(start = 22.dp), Arrangement.spacedBy(Space.xs)) {
        TextButton(onEdit) {
            Text(stringResource(if (meeting == null) R.string.trip_meeting_set else R.string.trip_meeting_change))
        }
        if (!passed && meeting != null && !access.isAllowed) {
            TextButton(access::turnOn) { Text(stringResource(R.string.trip_reminder_settings)) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MeetingSheet(minutes: Int, canRemove: Boolean, onClose: () -> Unit, onSave: (Int?) -> Unit) = AppSheet(onClose) { slideAway ->
    val time = rememberTimePickerState(minutes / 60, minutes % 60, is24Hour = true)
    fun done(chosen: Int?) {
        onSave(chosen)
        slideAway()
    }
    Column(
        Modifier.verticalScroll(rememberScrollState()).padding(start = Space.xl, end = Space.xl, bottom = Space.xl),
        Arrangement.spacedBy(Space.l),
        Alignment.CenterHorizontally,
    ) {
        SheetTitle(stringResource(R.string.meeting_title), Modifier.fillMaxWidth())
        TimePicker(time)
        Quiet(stringResource(R.string.meeting_footer))
        AppButton(stringResource(R.string.meeting_save), { done(time.hour * 60 + time.minute) })
        if (canRemove) AppButton(stringResource(R.string.meeting_remove), { done(null) }, kind = ButtonKind.DANGER)
    }
}

/** «Программа и что взять»: what is ticked is kept on this phone only. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun Checklist(trip: HikeTrip, note: HikeNote) = AppCard {
    val hike = LocalGraph.current.hike
    val haptics = LocalHapticFeedback.current
    val all = TripRules.ticks(trip)
    val done = all.count { it in note.ticks }
    fun tick(line: String) {
        haptics.performHapticFeedback(if (line in note.ticks) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
        hike.scope.launch {
            hike.note(trip.bookingId) { it.copy(ticks = if (line in it.ticks) it.ticks - line else it.ticks + line) }
        }
    }
    Column(Modifier.padding(vertical = Space.l), Arrangement.spacedBy(Space.s)) {
        Text(
            stringResource(R.string.checklist_title),
            Modifier.padding(horizontal = Space.l).semantics { heading() },
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
        )
        if (all.isEmpty()) {
            Quiet(stringResource(R.string.checklist_empty), Modifier.padding(horizontal = Space.l))
            return@Column
        }
        val part by animateFloatAsState(done.toFloat() / all.size, label = "done")
        LinearWavyProgressIndicator(
            { part }, Modifier.fillMaxWidth().padding(horizontal = Space.l, vertical = Space.xs).clearAndSetSemantics {},
        )
        Quiet(words(R.string.checklist_progress, "done" to done, "all" to all.size), Modifier.padding(horizontal = Space.l))
        if (trip.bring.isNotEmpty()) {
            Group(R.string.checklist_bring)
            for (item in trip.bring) {
                val line = TripRules.tick(item)
                Line(item.replaceFirstChar { it.titlecase(Locale.ROOT) }, null, line in note.ticks) { tick(line) }
            }
        }
        if (trip.days.isNotEmpty()) {
            Group(R.string.checklist_programme)
            for (day in trip.days) {
                val line = TripRules.tick(day.number)
                val name = listOfNotNull(
                    words(R.string.checklist_day, "n" to day.number), day.title?.takeIf { it.isNotBlank() },
                )
                Line(name.joinToString(" · "), day.description?.takeIf { it.isNotBlank() }, line in note.ticks) { tick(line) }
            }
        }
    }
}

@Composable
private fun Group(name: Int) = Text(
    stringResource(name),
    Modifier.padding(start = Space.l, end = Space.l, top = Space.m).semantics { heading() },
    style = MaterialTheme.typography.titleSmall,
    fontWeight = FontWeight.SemiBold,
    color = MaterialTheme.colorScheme.primary,
)

@Composable
private fun Line(title: String, text: String?, done: Boolean, onTick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val tint by animateColorAsState(if (done) colors.primary else colors.outline, label = "tick")
    Row(
        Modifier.fillMaxWidth().toggleable(done, role = Role.Checkbox) { onTick() }
            .padding(horizontal = Space.l, vertical = Space.m),
        Arrangement.spacedBy(Space.m),
    ) {
        Icon(if (done) Icons.Rounded.CheckCircle else Icons.Outlined.RadioButtonUnchecked, null, Modifier.size(24.dp), tint)
        Column(Modifier.weight(1f), Arrangement.spacedBy(Space.xs)) {
            Text(
                title,
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = if (text == null) FontWeight.Normal else FontWeight.SemiBold,
                color = if (done) colors.onSurfaceVariant else colors.onSurface,
            )
            text?.let { Quiet(it) }
        }
    }
}
