package com.tourricon.app.features.hike

import android.view.WindowManager
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.design.AlaToo
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Palette
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.openOutside
import com.tourricon.app.core.rememberNotificationAccess
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.rememberFormat
import com.tourricon.app.features.tours.words
import java.util.Locale
import kotlinx.coroutines.launch

/** The page a guide's camera opens (docs/departures.md, «Отметка по билету»). */
private fun checkinUrl(bookingId: String) = "${AppConfig.SITE}/checkin/$bookingId"

/** The ticket of a confirmed booking, from the phone's own copy: it opens without a network. */
@Composable
fun TicketScreen(bookingId: String, onBack: () -> Unit) {
    val graph = LocalGraph.current
    val hike = graph.hike
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val trips by hike.trips.collectAsStateWithLifecycle()
    val notes by hike.notes.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val userId = session?.user?.id
    val trip = trips?.firstOrNull { it.bookingId == bookingId && it.ticket != null }
    /** Null: the server was not asked yet. */
    var answered by remember(userId) { mutableStateOf<Boolean?>(null) }
    suspend fun ask() {
        answered = null
        answered = hike.refreshTrips(force = true)
    }
    LaunchedEffect(userId) { if (userId != null) ask() }

    Page(stringResource(R.string.wallet_title), onBack) { insets ->
        val inside = Modifier.padding(insets)
        when {
            userId == null -> ErrorState(
                Icons.Rounded.AccountCircle,
                stringResource(R.string.wallet_guest_title),
                stringResource(R.string.auth_reason_hike),
                inside,
                action = stringResource(R.string.wallet_guest_signIn),
                onAction = { graph.gate.signIn(R.string.auth_reason_hike) },
            )
            trip != null -> Ticket(trip, notes[bookingId], insets)
            trips == null || answered == null -> LoadingState(inside)
            answered == false -> ErrorState(
                Icons.Rounded.WifiOff,
                stringResource(R.string.offline_title),
                stringResource(R.string.ticket_offline),
                inside,
                action = stringResource(R.string.offline_retry),
                onAction = { scope.launch { ask() } },
            )
            else -> ErrorState(
                Icons.Rounded.ConfirmationNumber,
                stringResource(R.string.wallet_missing_title),
                stringResource(R.string.wallet_missing_text),
                inside,
            )
        }
    }
}

@Composable
private fun Ticket(trip: HikeTrip, note: HikeNote?, insets: PaddingValues) {
    val ticket = trip.ticket ?: return
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    var large by rememberSaveable { mutableStateOf(false) }
    Box(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(insets),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(
            Modifier.widthIn(max = ReadableWidth).padding(Space.l),
            verticalArrangement = Arrangement.spacedBy(Space.l),
        ) {
            Paper(trip, ticket, note) { large = true }
            val rows = buildList<@Composable () -> Unit> {
                val point = ticket.meeting
                if (point.lat != null && point.lng != null) {
                    add {
                        ListRow(stringResource(R.string.ticket_map), Icons.Rounded.Place, opens = false) {
                            context.openOutside("geo:${point.lat},${point.lng}?q=${point.lat},${point.lng}".toUri())
                        }
                    }
                }
                ticket.organizer.phone?.takeIf { it.isNotBlank() }?.let { phone ->
                    add {
                        ListRow(stringResource(R.string.ticket_call), Icons.Rounded.Call, opens = false) {
                            context.openOutside("tel:${phone.filter { it.isDigit() || it == '+' }}".toUri())
                        }
                    }
                }
                add {
                    ListRow(stringResource(R.string.trip_writeGuide), Icons.Rounded.Forum) {
                        navigator.push(Route.BookingChat(trip.bookingId, organizer = false))
                    }
                }
            }
            RowGroup(rows)
            DaySwitch(trip.bookingId)
        }
    }
    if (large) LargeCode(trip.bookingId, ticket.reference) { large = false }
}

// The ticket itself

private val CUT = 12.dp

/** A piece of a paper ticket: round corners outside and, where the other piece is torn off, two half circles cut out. */
private class PieceShape(private val tornBelow: Boolean) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val round = CornerRadius(with(density) { Radius.card.toPx() })
        val cut = with(density) { CUT.toPx() }
        val y = if (tornBelow) size.height else 0f
        val body = Path().apply {
            addRoundRect(
                RoundRect(
                    Rect(Offset.Zero, size),
                    topLeft = if (tornBelow) round else CornerRadius.Zero,
                    topRight = if (tornBelow) round else CornerRadius.Zero,
                    bottomRight = if (tornBelow) CornerRadius.Zero else round,
                    bottomLeft = if (tornBelow) CornerRadius.Zero else round,
                ),
            )
        }
        val holes = Path().apply {
            addOval(Rect(Offset(0f, y), cut))
            addOval(Rect(Offset(size.width, y), cut))
        }
        return Outline.Generic(Path.combine(PathOperation.Difference, body, holes))
    }
}

/** The same teal in both themes: a ticket is a thing, not a page. */
@Composable
private fun Paper(trip: HikeTrip, ticket: Ticket, note: HikeNote?, onEnlarge: () -> Unit) {
    val format = rememberFormat()
    val teal = Palette.of(dark = false)
    val meeting = TripRules.meeting(trip, note)
    val unknown = stringResource(R.string.wallet_field_unknown)
    Column {
        Surface(shape = PieceShape(tornBelow = true), color = teal.accent, contentColor = teal.onAccent) {
            Column {
                AlaToo(Modifier.fillMaxWidth().height(96.dp))
                Column(
                    Modifier.padding(start = Space.xl, end = Space.xl, top = Space.l, bottom = Space.xl),
                    verticalArrangement = Arrangement.spacedBy(Space.l),
                ) {
                    Text(
                        trip.title.ifEmpty { stringResource(R.string.trip_untitled) },
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    Field(R.string.wallet_field_date, format.full(day(ticket.date)))
                    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(Space.l)) {
                        Field(
                            R.string.wallet_field_time, meeting?.let { clock(trip, it) } ?: unknown,
                            Modifier.weight(1f), large = meeting != null,
                        )
                        Field(R.string.wallet_field_people, "${ticket.people}", Modifier.weight(1f), large = true)
                    }
                    Field(R.string.wallet_field_place, ticket.meeting.place ?: unknown)
                    Field(
                        R.string.wallet_field_guide,
                        listOfNotNull(ticket.organizer.name, ticket.organizer.phone).filter { it.isNotBlank() }
                            .joinToString(" · ").ifEmpty { unknown },
                    )
                }
            }
        }
        Surface(shape = PieceShape(tornBelow = false), color = Color.White, contentColor = INK) {
            Column(
                Modifier.fillMaxWidth().padding(start = Space.xl, end = Space.xl, top = Space.xl, bottom = Space.l),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(Space.s),
            ) {
                QrImage(
                    checkinUrl(trip.bookingId),
                    words(R.string.ticket_code, "reference" to ticket.reference),
                    margin = Space.s,
                    modifier = Modifier.widthIn(max = 232.dp).clip(RoundedCornerShape(Radius.control))
                        .clickable(onClickLabel = stringResource(R.string.ticket_enlarge), role = Role.Button, onClick = onEnlarge),
                )
                Reference(ticket.reference)
                Text(
                    stringResource(R.string.ticket_scan),
                    style = MaterialTheme.typography.bodyMedium,
                    color = INK.copy(alpha = 0.7f),
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

private val INK = Color(0xFF171D1E)

@Composable
private fun Field(name: Int, value: String, modifier: Modifier = Modifier, large: Boolean = false) =
    Column(modifier.semantics(mergeDescendants = true) {}) {
        Text(
            stringResource(name),
            style = MaterialTheme.typography.labelMedium,
            color = Palette.of(dark = false).onAccent.copy(alpha = 0.78f),
        )
        Text(
            value,
            style = if (large) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.titleMedium,
            fontWeight = if (large) FontWeight.Bold else FontWeight.SemiBold,
        )
    }

/** What is said aloud when the code cannot be scanned. */
@Composable
private fun Reference(reference: String) = Text(
    "${stringResource(R.string.wallet_field_reference)} ${reference.uppercase(Locale.ROOT)}",
    style = MaterialTheme.typography.titleMedium,
    fontWeight = FontWeight.SemiBold,
    letterSpacing = 1.sp,
)

/** The code over the whole screen, as bright as the phone can: in the sun by the bus and in a dark camp alike. */
@Composable
private fun LargeCode(bookingId: String, reference: String, onClose: () -> Unit) = Dialog(
    onClose,
    DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
) {
    val window = (LocalView.current.parent as? DialogWindowProvider)?.window
    DisposableEffect(window) {
        window?.apply {
            attributes = attributes.apply { screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL }
            addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        onDispose {}
    }
    Box(Modifier.fillMaxSize().background(Color.White).safeDrawingPadding(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            QrImage(
                checkinUrl(bookingId),
                words(R.string.ticket_code, "reference" to reference),
                margin = Space.xl,
                modifier = Modifier.weight(1f, fill = false).widthIn(max = 560.dp),
            )
            Surface(color = Color.White, contentColor = INK) { Reference(reference) }
        }
        IconButton(onClose, Modifier.align(Alignment.TopEnd).padding(Space.s)) {
            Icon(Icons.Rounded.Close, stringResource(R.string.web_close), tint = INK)
        }
    }
}

/** «Тур на экране блокировки»: the live card of the tour's day. */
@Composable
private fun DaySwitch(bookingId: String) {
    val hike = LocalGraph.current.hike
    val access = rememberNotificationAccess()
    val on = hike.day.isOn && access.isAllowed
    AppCard {
        Row(
            Modifier.toggleable(on, role = Role.Switch) { turnOn ->
                hike.day.turn(turnOn)
                if (turnOn) access.turnOn()
                hike.scope.launch { hike.showDay() }
            }.padding(Space.l),
            Arrangement.spacedBy(Space.l),
            Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.xs)) {
                Text(stringResource(R.string.wallet_activity_toggle), style = MaterialTheme.typography.titleMedium)
                Quiet(stringResource(R.string.wallet_activity_toggle_hint))
                AnimatedVisibility(on && hike.day.shown == bookingId) {
                    Text(
                        stringResource(R.string.wallet_activity_running),
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
            Switch(on, onCheckedChange = null)
        }
    }
}

/** The way to a ticket from a booking. */
@Composable
fun TicketButton(bookingId: String, kind: ButtonKind = ButtonKind.PRIMARY) {
    val navigator = LocalNavigator.current
    AppButton(
        stringResource(R.string.trip_ticket),
        { navigator.push(Route.Ticket(bookingId)) },
        kind = kind,
        icon = Icons.Rounded.ConfirmationNumber,
    )
}
