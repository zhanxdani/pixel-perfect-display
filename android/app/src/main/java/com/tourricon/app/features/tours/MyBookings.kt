package com.tourricon.app.features.tours

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.app.routeBeside
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.ChoiceChip
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.openBorder
import com.tourricon.app.core.openOutside
import com.tourricon.app.core.tell
import com.tourricon.app.features.hike.TicketButton
import com.tourricon.app.features.hike.TripRules
import com.tourricon.app.features.hike.day
import java.time.Instant
import kotlinx.coroutines.launch

/** «Мои заявки»: every booking of the person, newest first. */
@Composable
fun MyBookingsScreen(onBack: () -> Unit) {
    val navigator = LocalNavigator.current
    val store = LocalGraph.current.tours.bookings
    var status by rememberSaveable { mutableStateOf<String?>(null) }
    // The person's other requests have no screen here: the site's page does.
    val others = { navigator.push(Route.Web(Route.MyBookings.webPath)) }
    Page(stringResource(R.string.booking_myBookings), onBack) { insets ->
        Bookings(store, insets) {
            if (store.bookings.isEmpty()) {
                ErrorState(
                    Icons.Rounded.ConfirmationNumber,
                    stringResource(R.string.app_bookings_empty_title),
                    stringResource(R.string.app_bookings_empty_text),
                    action = stringResource(R.string.catalog_allTours),
                    onAction = { navigator.show(AppTab.TOURS) },
                    more = stringResource(R.string.bookings_others),
                    onMore = others,
                )
                return@Bookings
            }
            val shown = store.bookings.filter { status == null || it.status == status }
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Space.l),
                verticalArrangement = Arrangement.spacedBy(Space.m),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                item { Statuses(store.bookings, status) { status = it } }
                items(shown, key = { it.id }) { booking ->
                    BookingRow(booking, Modifier.animateItem().widthIn(max = ReadableWidth)) {
                        navigator.push(Route.Booking(booking.id))
                    }
                }
                item {
                    RowGroup(
                        listOf({
                            ListRow(
                                stringResource(R.string.bookings_others),
                                Icons.Rounded.Public,
                                note = stringResource(R.string.bookings_others_text),
                                onClick = others,
                            )
                        }),
                        Modifier.widthIn(max = ReadableWidth),
                    )
                }
            }
        }
    }
}

/** The person's bookings once they are read: a wheel, a failure, or the content, pulled down to read again. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Bookings(store: BookingsStore, insets: PaddingValues, content: @Composable () -> Unit) {
    val graph = LocalGraph.current
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val userId = session?.user?.id
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    LaunchedEffect(userId, online) { store.load(userId) }
    if (userId == null) {
        ErrorState(
            Icons.Rounded.AccountCircle,
            stringResource(R.string.booking_myBookings),
            stringResource(R.string.booking_guestTitle),
            action = stringResource(R.string.booking_login),
            onAction = { graph.gate.signIn(R.string.auth_reason_booking) },
        )
        return
    }
    PullToRefreshBox(
        refreshing,
        {
            scope.launch {
                refreshing = true
                store.load(userId)
                refreshing = false
            }
        },
        Modifier.padding(insets).fillMaxSize(),
    ) {
        when (val phase = store.phase) {
            Phase.Loading -> LoadingState()
            is Phase.Failed -> FailedState(phase) { scope.launch { store.load(userId) } }
            Phase.Ready -> content()
        }
    }
}

@Composable
private fun Statuses(bookings: List<TouristBooking>, chosen: String?, onChoose: (String?) -> Unit) {
    val label = stringResource(R.string.booking_filterLabel)
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).semantics { contentDescription = label },
        Arrangement.spacedBy(Space.s),
    ) {
        ChoiceChip(stringResource(R.string.booking_filterAll), chosen == null) { onChoose(null) }
        BookingStatuses.forEach { status ->
            val count = bookings.count { it.status == status }
            if (count > 0) {
                ChoiceChip(stringResource(statusName(status)), chosen == status, count = count) {
                    onChoose(if (chosen == status) null else status)
                }
            }
        }
    }
}

/** A booking in the list: the tour, the date, the people, the status. */
@Composable
private fun BookingRow(booking: TouristBooking, modifier: Modifier = Modifier, onOpen: (() -> Unit)?) {
    val format = rememberFormat()
    val isBeside = routeBeside() == Route.Booking(booking.id)
    Surface(
        onOpen ?: {}, modifier.fillMaxWidth().semantics { if (isBeside) selected = true },
        enabled = onOpen != null,
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
        border = openBorder(isBeside),
    ) {
        Row(Modifier.padding(Space.m), Arrangement.spacedBy(Space.m)) {
            TourPhoto(
                photoUrl(booking.tour?.cover, 300),
                Modifier.size(92.dp).clip(RoundedCornerShape(Radius.control)),
            )
            Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                Text(
                    booking.tour?.title ?: stringResource(R.string.booking_tourUnavailable),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Quiet("${format.long(booking.date)} · ${words(R.string.booking_people, "count" to booking.people)}")
                Pill(stringResource(statusName(booking.status)), statusTone(booking.status))
            }
        }
    }
}

/** One booking: what was asked for, its status, the organizer's contacts once it is confirmed, and what can be done with it. */
@Composable
fun BookingScreen(id: String, onBack: () -> Unit) {
    val store = LocalGraph.current.tours.bookings
    Page(stringResource(R.string.app_booking_title), onBack) { insets ->
        Bookings(store, insets) {
            val booking = store.find(id)
            if (booking == null) {
                ErrorState(
                    Icons.Rounded.ConfirmationNumber,
                    stringResource(R.string.app_booking_missing),
                    stringResource(R.string.booking_tourUnavailable),
                )
            } else {
                Detail(store, booking)
            }
        }
    }
}

@Composable
private fun Detail(store: BookingsStore, booking: TouristBooking) {
    val navigator = LocalNavigator.current
    val scope = LocalGraph.current.scope
    val context = LocalContext.current
    var cancelling by rememberSaveable { mutableStateOf(false) }
    val busy = booking.id in store.busy
    // In the app's scope: it goes on when the screen is left.
    fun change(status: String, reason: String? = null) {
        scope.launch { store.change(booking, status, reason)?.let(context::tell) }
    }
    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier.widthIn(max = ReadableWidth).padding(Space.l),
            verticalArrangement = Arrangement.spacedBy(Space.l),
        ) {
            BookingRow(booking, onOpen = booking.tour?.slug?.takeIf { it.isNotEmpty() }?.let { { navigator.push(Route.Tour(it)) } })
            Terms(booking)
            if (booking.status == "new") Quiet(stringResource(R.string.booking_successText), Modifier.padding(horizontal = Space.l))
            // The phone keeps the tickets of the trips from yesterday on (my_tour_tickets).
            if (booking.status == "accepted" && day(booking.date) >= TripRules.today(Instant.now()).minusDays(1)) {
                TicketButton(booking.id)
            }
            store.contacts[booking.id]?.let { Contacts(it) }
            AppButton(
                stringResource(R.string.booking_chat_openTourist),
                { navigator.push(Route.BookingChat(booking.id, organizer = false)) },
                kind = ButtonKind.SECONDARY,
                icon = Icons.Rounded.Forum,
            )
            if (BookingRules.canComplete(booking.status, booking.date)) {
                AppButton(stringResource(R.string.booking_actions_tourHappened), { change("completed") }, busy = busy)
            }
            if (BookingRules.canCancel(booking.status)) {
                AppButton(
                    stringResource(R.string.booking_actions_cancelBooking), { cancelling = true },
                    kind = ButtonKind.DANGER, enabled = !busy,
                )
            }
        }
    }
    if (cancelling) {
        CancelSheet({ cancelling = false }) { reason ->
            cancelling = false
            change("cancelled", reason)
        }
    }
}

@Composable
private fun Terms(booking: TouristBooking) = AppCard {
    val format = rememberFormat()
    Column(Modifier.padding(Space.l), verticalArrangement = Arrangement.spacedBy(Space.m)) {
        Line(R.string.booking_date, format.long(booking.date))
        Line(R.string.booking_participants, "${booking.people}")
        val price = booking.tour?.price ?: 0.0
        if (price > 0) {
            Line(R.string.app_booking_total, words(R.string.booking_total, "total" to format.number(price * booking.people)))
            Quiet(stringResource(R.string.booking_payDirect))
        }
        booking.comment?.takeIf { it.isNotBlank() }?.let { Line(R.string.booking_comment, it) }
        booking.cancelReason?.takeIf { it.isNotBlank() }?.let {
            Quiet(words(R.string.booking_reasonLabel, "reason" to it))
        }
    }
}

@Composable
private fun Line(name: Int, value: String) = Row(
    Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(Space.l),
) {
    Quiet(stringResource(name))
    Text(
        value, Modifier.weight(1f),
        style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, textAlign = TextAlign.End,
    )
}

@Composable
private fun Contacts(contacts: BookingContacts) {
    val context = LocalContext.current
    val whatsapp = contacts.whatsapp?.filter { it.isDigit() }.orEmpty()
    val telegram = contacts.telegram?.trim(' ', '@').orEmpty()
    val rows = buildList<@Composable () -> Unit> {
        contacts.phone?.takeIf { it.isNotBlank() }?.let { phone ->
            val address = "tel:" + phone.filter { it.isDigit() || it == '+' }
            add {
                ListRow(stringResource(R.string.booking_contacts_phone), Icons.Rounded.Call, value = phone, opens = false) {
                    context.openOutside(address.toUri())
                }
            }
        }
        if (whatsapp.isNotEmpty()) {
            add {
                ListRow(
                    stringResource(R.string.booking_contacts_whatsapp), Icons.AutoMirrored.Rounded.Chat,
                    value = "+$whatsapp", opens = false,
                ) { context.openOutside(whatsAppUrl(whatsapp).toUri()) }
            }
        }
        if (telegram.isNotEmpty()) {
            add {
                ListRow(
                    stringResource(R.string.booking_contacts_telegram), Icons.AutoMirrored.Rounded.Send,
                    value = "@$telegram", opens = false,
                ) { context.openOutside("https://t.me/$telegram".toUri()) }
            }
        }
    }
    if (rows.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        SectionHeader(stringResource(R.string.booking_contacts_title))
        contacts.name?.takeIf { it.isNotBlank() }?.let {
            Text(it, Modifier.padding(horizontal = Space.l), style = MaterialTheme.typography.titleMedium)
        }
        RowGroup(rows)
    }
}

/** «Отменить заявку»: a reason from the list or one's own words. The organizer sees it. */
@Composable
private fun CancelSheet(onClose: () -> Unit, onSubmit: (String) -> Unit) {
    val reasons = listOf(
        R.string.booking_reasonDialog_touristCancel_1, R.string.booking_reasonDialog_touristCancel_2,
        R.string.booking_reasonDialog_touristCancel_3, R.string.booking_reasonDialog_touristCancel_4,
        R.string.booking_reasonDialog_other,
    ).map { stringResource(it) }
    var chosen by rememberSaveable { mutableStateOf<Int?>(null) }
    var details by rememberSaveable { mutableStateOf("") }
    var asked by rememberSaveable { mutableStateOf(false) }
    val other = chosen == reasons.lastIndex
    val reason = chosen?.let { BookingRules.reason(if (other) null else reasons[it], details) }
    AppSheet(onClose) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = Space.xl)
                .padding(bottom = Space.xl),
            verticalArrangement = Arrangement.spacedBy(Space.m),
        ) {
            SheetTitle(stringResource(R.string.booking_reasonDialog_cancelTitle))
            Quiet(words(R.string.booking_reasonDialog_text, "who" to stringResource(R.string.booking_reasonDialog_whoOrganizer)))
            RowGroup(
                reasons.mapIndexed { index, text ->
                    {
                        Row(
                            Modifier.fillMaxWidth().selectable(chosen == index, role = Role.RadioButton) { chosen = index }
                                .heightIn(min = 56.dp).padding(horizontal = Space.l),
                            Arrangement.spacedBy(Space.m), Alignment.CenterVertically,
                        ) {
                            RadioButton(chosen == index, null)
                            Text(text, style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                },
            )
            if (asked && chosen == null) {
                Text(stringResource(R.string.booking_reasonDialog_choose), color = MaterialTheme.colorScheme.error)
            }
            FormField(
                stringResource(R.string.booking_reasonDialog_details), details, { details = it },
                hint = stringResource(R.string.booking_reasonDialog_detailsPlaceholder),
                problem = stringResource(R.string.booking_reasonDialog_detailsRequired).takeIf { asked && other && reason == null },
                lines = 2..5,
                keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            AppButton(
                stringResource(R.string.booking_reasonDialog_submit),
                {
                    asked = true
                    reason?.let(onSubmit)
                },
                kind = ButtonKind.DANGER,
            )
        }
    }
}
