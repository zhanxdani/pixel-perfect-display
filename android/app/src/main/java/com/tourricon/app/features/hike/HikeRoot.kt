package com.tourricon.app.features.hike

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Hiking
import androidx.compose.material.icons.rounded.OfflinePin
import androidx.compose.material.icons.rounded.SearchOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SearchField
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.SavedTour
import com.tourricon.app.features.tours.TourPhoto
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.photoUrl
import com.tourricon.app.features.tours.rememberFormat
import com.tourricon.app.features.tours.words
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * «В походе»: everything a person needs on the way, from the phone's own
 * copy. A guest sees it too: the sky, the saved tours and the articles need
 * no account.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HikeRoot() {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val hike = graph.hike
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val trips by hike.trips.collectAsStateWithLifecycle()
    val notes by hike.notes.collectAsStateWithLifecycle()
    val guides by hike.guides.collectAsStateWithLifecycle()
    val saved by graph.tours.saved.tours.collectAsStateWithLifecycle()
    val format = rememberFormat()
    val scope = rememberCoroutineScope()
    val scroll = rememberScrollState()
    var query by rememberSaveable { mutableStateOf("") }
    var refreshing by remember { mutableStateOf(false) }
    var climbs by remember { mutableIntStateOf(0) }
    var now by remember { mutableStateOf(hike.now()) }

    // When the tab opens, the app comes back to the front, the network returns or someone signs in.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle, online, session?.user?.id) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { hike.refresh(pull = false) }
    }
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                now = hike.now()
                delay(30_000)
            }
        }
    }
    val reselected = navigator.reselectCount(AppTab.HIKE)
    LaunchedEffect(reselected) {
        if (reselected > 0) {
            query = ""
            scroll.animateScrollTo(0)
        }
    }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            scope.launch {
                refreshing = true
                hike.refresh(pull = true)
                refreshing = false
                climbs++
            }
        },
        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
    ) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val wide = maxWidth >= 760.dp
            Column(
                Modifier.fillMaxSize().verticalScroll(scroll).navigationBarsPadding().padding(Space.l),
                Arrangement.spacedBy(Space.l),
                Alignment.CenterHorizontally,
            ) {
                Column(
                    Modifier.widthIn(max = if (wide) ReadableWidth * 2 + Space.xl else ReadableWidth).fillMaxWidth(),
                    Arrangement.spacedBy(Space.l),
                ) {
                    Text(
                        stringResource(R.string.title),
                        Modifier.padding(horizontal = Space.xs).semantics { heading() },
                        style = MaterialTheme.typography.headlineLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    val articles = guides.orEmpty()
                    if (articles.isNotEmpty()) {
                        SearchField(
                            query, { query = it }, stringResource(R.string.search_prompt), stringResource(R.string.catalog_close),
                            Modifier.fillMaxWidth(if (wide) 0.5f else 1f),
                        )
                    }
                    if (articles.isNotEmpty() && query.isNotBlank()) {
                        Found(GuideRules.search(articles, query))
                        return@Column
                    }
                    val way = @Composable {
                        HikeSky(now, hike.weather(now), climbs)
                        SyncLine(hike.guidesState, online, format, now)
                        Trips(session != null, trips?.let { TripRules.upcoming(it, now) }, notes, now, format)
                    }
                    val reading = @Composable {
                        Saved(saved)
                        ArticleList(articles, hike.guidesState, known = guides != null)
                    }
                    if (wide) {
                        Row(horizontalArrangement = Arrangement.spacedBy(Space.xl)) {
                            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.l)) { way() }
                            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.l)) { reading() }
                        }
                    } else {
                        way()
                        reading()
                    }
                }
            }
        }
    }
}

/** «Всё на этой вкладке открывается без сети», and how fresh it is. */
@Composable
private fun SyncLine(state: GuidesState, online: Boolean, format: ToursFormat, now: Instant) = Row(
    Modifier.padding(horizontal = Space.s).semantics(mergeDescendants = true) {},
    Arrangement.spacedBy(Space.m),
    Alignment.CenterVertically,
) {
    val synced = state.syncedAt
    Icon(
        if (online) Icons.Rounded.OfflinePin else Icons.Rounded.CloudOff, null,
        Modifier.size(22.dp), tint = MaterialTheme.colorScheme.primary,
    )
    Column {
        Text(stringResource(R.string.offline_line), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        Quiet(
            when {
                synced == null -> stringResource(R.string.offline_never)
                !online -> stringResource(R.string.offline_now)
                GuideRules.isStale(state, now) -> stringResource(R.string.offline_stale)
                else -> words(R.string.offline_synced, "date" to format.moment(synced))
            },
        )
    }
}

@Composable
private fun Trips(signedIn: Boolean, trips: List<HikeTrip>?, notes: Map<String, HikeNote>, now: Instant, format: ToursFormat) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    if (!signedIn) {
        return Notice(
            Icons.Rounded.Hiking, stringResource(R.string.guest_title), stringResource(R.string.guest_text),
            stringResource(R.string.guest_signIn),
        ) { graph.gate.signIn(R.string.auth_reason_hike) }
    }
    if (trips == null) return
    val nearest = trips.firstOrNull { it.ticket != null }
    if (nearest == null) {
        Notice(
            Icons.Rounded.Hiking, stringResource(R.string.trip_none_title), stringResource(R.string.trip_none_text),
            stringResource(R.string.trip_none_action),
        ) { navigator.show(AppTab.TOURS) }
    } else {
        val note = notes[nearest.bookingId] ?: HikeNote()
        TripCard(nearest, note, now, format)
        Checklist(nearest, note)
    }
    val rest = trips - setOfNotNull(nearest)
    if (rest.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        SectionHeader(stringResource(R.string.bookings_title))
        RowGroup(
            rest.map { trip ->
                {
                    PlaceRow(
                        trip.title.ifEmpty { stringResource(R.string.trip_untitled) },
                        format.long(day(trip.date)),
                        end = {
                            if (trip.ticket != null) {
                                Pill(stringResource(R.string.bookings_confirmed), Tone.GOOD)
                            } else {
                                Pill(stringResource(R.string.bookings_waiting), Tone.WARNING)
                            }
                        },
                    ) { navigator.push(Route.Booking(trip.bookingId)) }
                }
            },
        )
    }
}

@Composable
private fun Saved(tours: List<SavedTour>) {
    val navigator = LocalNavigator.current
    if (tours.isEmpty()) {
        return Notice(
            Icons.Rounded.BookmarkBorder, stringResource(R.string.saved_title), stringResource(R.string.saved_empty),
            stringResource(R.string.saved_action), ButtonKind.SECONDARY,
        ) { navigator.show(AppTab.TOURS) }
    }
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        SectionHeader(stringResource(R.string.saved_title))
        RowGroup(
            tours.map { saved ->
                {
                    val page = saved.copy.page
                    PlaceRow(
                        page.tour.title, page.regionName,
                        start = {
                            TourPhoto(
                                saved.photos.firstOrNull() ?: photoUrl(page.photos.firstOrNull(), 300),
                                Modifier.size(56.dp).clip(RoundedCornerShape(Radius.control)),
                            )
                        },
                    ) { navigator.push(Route.Tour(page.tour.slug)) }
                }
            },
        )
    }
}

@Composable
private fun ArticleList(guides: List<HikeGuide>, state: GuidesState, known: Boolean) {
    if (guides.isNotEmpty()) {
        Text(
            stringResource(R.string.articles_title),
            Modifier.padding(horizontal = Space.xs).semantics { heading() },
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
        )
        return Articles(guides)
    }
    if (!known) return
    if (state.syncedAt == null && !state.missing) {
        Notice(
            Icons.AutoMirrored.Rounded.MenuBook,
            stringResource(R.string.articles_never_title), stringResource(R.string.articles_never_text),
        )
    } else {
        Notice(
            Icons.AutoMirrored.Rounded.MenuBook,
            stringResource(R.string.articles_soon_title), stringResource(R.string.articles_soon_text),
        )
    }
}

@Composable
private fun Found(guides: List<HikeGuide>) =
    if (guides.isEmpty()) {
        Notice(Icons.Rounded.SearchOff, stringResource(R.string.search_empty_title), stringResource(R.string.search_empty_text))
    } else {
        Box(Modifier.widthIn(max = ReadableWidth)) { Articles(guides) }
    }

// The pieces

@Composable
private fun PlaceRow(
    title: String,
    text: String?,
    start: @Composable () -> Unit = {},
    end: @Composable () -> Unit = {},
    onOpen: () -> Unit,
) = Row(
    Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen).padding(horizontal = Space.l, vertical = Space.m),
    Arrangement.spacedBy(Space.m),
    Alignment.CenterVertically,
) {
    start()
    Column(Modifier.weight(1f)) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        text?.takeIf { it.isNotBlank() }?.let { Quiet(it) }
    }
    end()
}

/** Nothing here yet: why, and what can be done about it. */
@Composable
private fun Notice(
    icon: ImageVector,
    title: String,
    text: String,
    action: String? = null,
    kind: ButtonKind = ButtonKind.PRIMARY,
    onAction: () -> Unit = {},
) = AppCard {
    Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.m)) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
            Icon(icon, null, Modifier.size(28.dp), tint = MaterialTheme.colorScheme.primary)
            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.xs)) {
                Text(
                    title,
                    Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Quiet(text)
            }
        }
        if (action != null) AppButton(action, onAction, kind = kind)
    }
}
