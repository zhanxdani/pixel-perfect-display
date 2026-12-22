package com.tourricon.app.features.tours

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.tourricon.app.R
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.AlaToo
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.tell
import com.tourricon.app.features.chats.PushOffer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** «Заявка на тур»: the form, or why this person cannot send one. Shown while the model has an open booking. */
@Composable
fun BookingSheet(model: TourPageModel) {
    val booking = model.booking ?: return
    val tour = model.bookable ?: return
    val navigator = LocalNavigator.current
    fun go(route: Route) {
        model.closeBooking()
        navigator.push(route)
    }
    AppSheet(model::closeBooking) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = Space.xl)
                .padding(bottom = Space.xl),
            verticalArrangement = Arrangement.spacedBy(Space.l),
        ) {
            val sent = booking.sentId
            val form = booking.form
            val booker = model.booker
            when {
                sent != null -> Sent { go(Route.Booking(sent)) }
                form != null && tour.hasNoDates -> Message(R.string.booking_departures_none)
                form != null -> Form(model, booking, tour, form)
                booker is Booker.AlreadySent -> Message(R.string.booking_alreadySent) {
                    AppButton(stringResource(R.string.booking_alreadySentLink), { go(Route.Booking(booker.bookingId)) })
                }
                booker == Booker.OwnTour -> Message(R.string.booking_ownTour)
                booker == Booker.IncompleteProfile ->
                    Message(R.string.booking_completeProfile_title, R.string.booking_completeProfile_text) {
                        AppButton(
                            stringResource(R.string.booking_completeProfile_button),
                            { go(Route.Web("/account/complete")) },
                        )
                    }
                else -> CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally).padding(Space.xl))
            }
        }
    }
}

@Composable
private fun Message(title: Int, text: Int? = null, action: @Composable () -> Unit = {}) {
    SheetTitle(stringResource(title))
    if (text != null) Text(stringResource(text), style = MaterialTheme.typography.bodyLarge)
    action()
}

@Composable
private fun Sent(onOpen: () -> Unit) {
    AlaToo(Modifier.fillMaxWidth().height(168.dp).clip(RoundedCornerShape(Radius.card)))
    Column(
        Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Space.s),
    ) {
        Text(
            stringResource(R.string.booking_successTitle),
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
        )
        Text(
            stringResource(R.string.booking_successText),
            style = MaterialTheme.typography.bodyLarge,
            textAlign = TextAlign.Center,
        )
    }
    PushOffer(visible = true)
    AppButton(stringResource(R.string.booking_alreadySentLink), onOpen)
}

@Composable
private fun ColumnScope.Form(model: TourPageModel, booking: Booking, tour: BookableTour, form: BookingForm) {
    val format = rememberFormat()
    // The app's own: the answer may come after the screen is closed.
    val context = LocalContext.current.applicationContext
    @Composable fun problem(field: BookingForm.Field) = booking.problems[field]?.let { stringResource(it) }
    SheetTitle(stringResource(R.string.booking_sheetTitle))
    Dates(tour, form, format, problem(BookingForm.Field.DATE), model::edit)
    People(tour, form, model::edit)
    FormField(
        stringResource(R.string.booking_name), form.name, { model.edit(form.copy(name = it)) },
        problem = problem(BookingForm.Field.NAME),
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
    )
    FormField(
        stringResource(R.string.booking_phone), form.phone, { model.edit(form.copy(phone = it)) },
        hint = stringResource(R.string.booking_phonePlaceholder),
        problem = problem(BookingForm.Field.PHONE),
        keyboard = KeyboardOptions(keyboardType = KeyboardType.Phone),
    )
    FormField(
        stringResource(R.string.booking_email), form.email, { model.edit(form.copy(email = it)) },
        problem = problem(BookingForm.Field.EMAIL),
        keyboard = KeyboardOptions(keyboardType = KeyboardType.Email),
    )
    FormField(
        stringResource(R.string.booking_comment), form.comment, { model.edit(form.copy(comment = it)) },
        hint = stringResource(R.string.booking_commentPlaceholder),
        problem = problem(BookingForm.Field.COMMENT),
        lines = 2..6,
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
    )
    val price = model.page?.tour?.price ?: 0.0
    if (price > 0) {
        Text(
            words(
                R.string.booking_summary, "count" to form.people, "price" to format.number(price),
                "total" to format.number(price * form.people),
            ),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
    booking.failure?.let {
        Text(
            stringResource(it),
            Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            color = MaterialTheme.colorScheme.error,
        )
    }
    AppButton(stringResource(R.string.booking_submit), { model.send(context::tell) }, busy = booking.isSending)
    Quiet(stringResource(R.string.app_booking_free), Modifier.align(Alignment.CenterHorizontally))
}

@Composable
private fun Label(text: Int) = Text(
    stringResource(text),
    Modifier.semantics { heading() },
    style = MaterialTheme.typography.titleMedium,
    fontWeight = FontWeight.SemiBold,
)

/** The open departures and «Другая дата», one of them chosen. */
@Composable
private fun Dates(
    tour: BookableTour,
    form: BookingForm,
    format: ToursFormat,
    problem: String?,
    onEdit: (BookingForm) -> Unit,
) {
    var picking by remember { mutableStateOf(false) }
    val open = tour.departures.filter { it.isOpen }
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        Label(if (open.isEmpty()) R.string.booking_date else R.string.booking_departures_pick)
        open.forEach { departure ->
            DateRow(
                format.departure(departure.startsOn), seatsText(departure, format),
                chosen = !form.isOwnDate && form.departureId == departure.id,
            ) { onEdit(form.on(departure, tour)) }
        }
        if (open.isNotEmpty() && tour.allowsOwnDate) {
            DateRow(
                stringResource(R.string.booking_departures_other), stringResource(R.string.booking_departures_otherHint),
                chosen = form.isOwnDate,
            ) { onEdit(form.onOwnDate(form.date, tour)) }
        }
        if (form.isOwnDate) {
            AppButton(
                form.date?.let(format::long) ?: stringResource(R.string.booking_dateRequired),
                { picking = true },
                kind = ButtonKind.SECONDARY,
                icon = Icons.Rounded.CalendarMonth,
            )
        }
        if (problem != null) {
            Text(
                problem,
                Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
    }
    if (picking) {
        OwnDate(tour, form.date, { picking = false }) { date ->
            picking = false
            onEdit(form.onOwnDate(date, tour))
        }
    }
}

@Composable
private fun DateRow(title: String, text: String, chosen: Boolean, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(Radius.control)
    Surface(
        Modifier.clip(shape).selectable(chosen, role = Role.RadioButton, onClick = onClick),
        shape = shape,
        color = if (chosen) colors.primaryContainer else colors.surfaceContainerLowest,
        contentColor = if (chosen) colors.onPrimaryContainer else colors.onSurface,
        border = if (chosen) BorderStroke(1.5.dp, colors.primary) else null,
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = Space.l, vertical = Space.s),
            Arrangement.spacedBy(Space.m), Alignment.CenterVertically,
        ) {
            RadioButton(chosen, null)
            Column {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Text(text, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OwnDate(tour: BookableTour, date: LocalDate?, onClose: () -> Unit, onPick: (LocalDate) -> Unit) {
    // The picker counts days in UTC.
    fun day(millis: Long) = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
    val today = remember { LocalDate.now() }
    val state = rememberDatePickerState(
        initialSelectedDateMillis = date?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli(),
        yearRange = today.year..today.year + 2,
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long) = BookingForm.isAllowed(day(utcTimeMillis), tour, today)
        },
    )
    DatePickerDialog(
        onDismissRequest = onClose,
        confirmButton = {
            TextButton({ state.selectedDateMillis?.let { onPick(day(it)) } }, enabled = state.selectedDateMillis != null) {
                Text(stringResource(R.string.dialog_ok))
            }
        },
        dismissButton = { TextButton(onClose) { Text(stringResource(R.string.dialog_cancel)) } },
    ) { DatePicker(state) }
}

@Composable
private fun People(tour: BookableTour, form: BookingForm, onEdit: (BookingForm) -> Unit) {
    val max = form.maxPeople(tour)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Label(R.string.booking_participants)
            Quiet(
                words(
                    if (form.departure(tour) == null) R.string.booking_participantsHint else R.string.booking_departures_participantsLeft,
                    "max" to max,
                ),
            )
        }
        FilledTonalIconButton({ onEdit(form.copy(people = form.people - 1)) }, enabled = form.people > 1) {
            Icon(Icons.Rounded.Remove, stringResource(R.string.people_less))
        }
        Text(
            "${form.people}",
            Modifier.padding(horizontal = Space.l).semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.titleLarge,
        )
        FilledTonalIconButton({ onEdit(form.copy(people = form.people + 1)) }, enabled = form.people < max) {
            Icon(Icons.Rounded.Add, stringResource(R.string.people_more))
        }
    }
}
