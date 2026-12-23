package com.tourricon.app.features.passport

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.features.battle.Battle
import com.tourricon.app.features.battle.BattleRules
import com.tourricon.app.features.battle.Gold
import com.tourricon.app.features.battle.regionTitle
import com.tourricon.app.features.tours.rememberFormat
import com.tourricon.app.features.tours.words
import kotlinx.coroutines.launch

/**
 * «Паспорт путешественника» (docs/ios-passport.md): the map of Kyrgyzstan
 * painted where one has been, or by the season's race, and the stamps of the
 * places, a page for each region. On a tablet the pages lie beside the map.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PassportScreen(onBack: () -> Unit) {
    val graph = LocalGraph.current
    val section = graph.passport
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var season by rememberSaveable { mutableStateOf(false) }
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    var battle by remember { mutableStateOf<Battle?>(null) }
    var failed by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }

    suspend fun load() {
        failed = section.refresh().isFailure
        if (season) quietly { graph.battle.api.battle() }.onSuccess { battle = it }
    }
    LaunchedEffect(session?.user?.id, online) {
        section.open()
        load()
    }
    LaunchedEffect(season) {
        if (season && battle == null) {
            battle = graph.battle.keptHome(session?.user?.id)?.battle
            quietly { graph.battle.api.battle() }.onSuccess { battle = it }
        }
    }

    Page(stringResource(R.string.passport_title), onBack) { insets ->
        val passport = section.passport
        when {
            passport != null -> PullToRefreshBox(
                refreshing,
                {
                    scope.launch {
                        refreshing = true
                        load()
                        refreshing = false
                    }
                },
                Modifier.fillMaxSize().padding(top = insets.calculateTopPadding()),
            ) {
                val head: @Composable () -> Unit = {
                    Summary(passport)
                    MapCard(
                        passport, battle, season, { season = it }, chosen,
                        { chosen = if (chosen == it) null else it },
                    )
                }
                Pages(passport, chosen, insets.calculateBottomPadding(), head)
            }

            failed -> ErrorState(
                Icons.Rounded.CloudOff, stringResource(R.string.passport_failed_title), stringResource(R.string.passport_failed_text),
                Modifier.padding(insets), stringResource(R.string.battle_action_retry), { scope.launch { load() } },
            )

            else -> LoadingState(Modifier.padding(insets))
        }
    }
}

@Composable
private fun Pages(passport: Passport, chosen: String?, bottom: Dp, head: @Composable () -> Unit) = BoxWithConstraints {
    // A region tapped on the map comes first.
    val pages = passport.pages.sortedByDescending { chosen != null && it.region == chosen }
    val press = remember { StampPress() }
    val list = rememberLazyListState()
    val padding = PaddingValues(Space.l, Space.l, Space.l, Space.xl + bottom)
    val stamps: LazyListScope.() -> Unit = {
        if (pages.isEmpty()) item("empty") { Empty() }
        items(pages, { it.region ?: "other" }) { page ->
            PageOfStamps(page, page.region != null && page.region == chosen, press, Modifier.animateItem().widthIn(max = ReadableWidth))
        }
    }
    if (maxWidth >= 840.dp) {
        LaunchedEffect(chosen) { if (chosen != null) list.animateScrollToItem(0) }
        Row {
            Column(
                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(padding),
                Arrangement.spacedBy(Space.l),
            ) { head() }
            VerticalDivider()
            LazyColumn(Modifier.weight(1f).fillMaxHeight(), list, padding, verticalArrangement = Arrangement.spacedBy(Space.l), content = stamps)
        }
    } else {
        LazyColumn(
            Modifier.fillMaxSize(), list, padding,
            verticalArrangement = Arrangement.spacedBy(Space.l), horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            item("head") { Column(Modifier.widthIn(max = ReadableWidth), Arrangement.spacedBy(Space.l)) { head() } }
            stamps()
        }
    }
}

// The head

@Composable
private fun Summary(passport: Passport) = AppCard {
    Row(Modifier.padding(Space.l).height(IntrinsicSize.Min), Arrangement.spacedBy(Space.l), Alignment.CenterVertically) {
        val regions = passport.regions.count { it.code in BattleRules.REGIONS }
        Figure("${passport.stamps.size}", stringResource(R.string.passport_summary_stamps))
        VerticalDivider(Modifier.fillMaxHeight())
        Figure("$regions/${BattleRules.REGIONS.size}", stringResource(R.string.passport_summary_regions))
    }
}

@Composable
private fun Figure(value: String, name: String) = Column(Modifier.semantics(mergeDescendants = true) {}) {
    Text(value, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
    Text(name, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

// The map

@Composable
private fun MapCard(
    passport: Passport,
    battle: Battle?,
    season: Boolean,
    onSeason: (Boolean) -> Unit,
    chosen: String?,
    onChoose: (String) -> Unit,
) = AppCard {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.m)) {
        Modes(season, onSeason)
        KyrgyzstanMap(
            fill = { code ->
                val empty = colors.surfaceContainerHighest
                if (season) seasonFill(battle, code, colors.primary, empty) else mineFill(passport, code, colors.primary, empty)
            },
            outlined = battle?.me?.region?.takeIf { season },
            chosen = chosen,
            onTap = onChoose,
        )
        caption(passport, battle, season, chosen)?.let {
            Text(
                it, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Modes(season: Boolean, onSeason: (Boolean) -> Unit) = SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
    val colors = MaterialTheme.colorScheme
    listOf(false to R.string.passport_mode_mine, true to R.string.passport_mode_season).forEachIndexed { index, (mode, title) ->
        SegmentedButton(
            selected = season == mode,
            onClick = { onSeason(mode) },
            shape = SegmentedButtonDefaults.itemShape(index, 2),
            colors = SegmentedButtonDefaults.colors(
                activeContainerColor = colors.primaryContainer,
                activeContentColor = colors.onPrimaryContainer,
                inactiveContainerColor = Color.Transparent,
            ),
            border = BorderStroke(1.dp, colors.outlineVariant),
            icon = {},
        ) { Text(stringResource(title), fontWeight = FontWeight.SemiBold, maxLines = 1) }
    }
}

/** Where one has been: the more stamps, the deeper the colour. */
internal fun mineFill(passport: Passport, code: String, accent: Color, empty: Color): Color {
    val count = passport.count(code)
    return if (count == 0) empty else accent.copy(alpha = (0.4f + 0.15f * count).coerceAtMost(0.95f))
}

/**
 * The season: the leaders gold, silver and bronze, the rest by their place.
 * With no season get_battle still lists the regions in order, all at zero:
 * those places mean nothing, and the map stays grey.
 */
internal fun seasonFill(battle: Battle?, code: String, accent: Color, empty: Color): Color {
    val place = battle?.takeIf { it.season != null }?.regions?.firstOrNull { it.code == code }?.place ?: return empty
    return when (place) {
        1 -> Gold
        2 -> Color(0xFFBFC7D1)
        3 -> Color(0xFFCC8C5C)
        else -> accent.copy(alpha = (0.65f - 0.4f * (place - 4) / (battle.regions.size - 3).coerceAtLeast(1)).coerceIn(0.15f, 0.65f))
    }
}

@Composable
private fun caption(passport: Passport, battle: Battle?, season: Boolean, chosen: String?): String? {
    // The region's own place; me.region_place is the person's place inside it.
    val mine = battle?.takeIf { it.season != null && it.me?.joined == true }?.let { known ->
        known.regions.firstOrNull { it.code == known.me?.region }
    }
    return when {
        chosen != null -> words(R.string.passport_map_region, "region" to regionTitle(chosen), "stamps" to passport.count(chosen))

        !season -> stringResource(R.string.passport_map_mine)
        battle == null -> null
        mine != null -> words(R.string.passport_map_season_mine, "region" to regionTitle(mine.code), "place" to mine.place)
        battle.season == null -> stringResource(R.string.passport_map_season_closed)
        // The season is over: the battle shows its final standings.
        battle.running == null -> stringResource(R.string.passport_map_season_last)
        else -> stringResource(R.string.passport_map_season)
    }
}

// The pages

/** A page of paper: the region's name and its stamps. */
@Composable
private fun PageOfStamps(page: PassportPage, highlighted: Boolean, press: StampPress, modifier: Modifier) {
    val section = LocalGraph.current.passport
    val format = rememberFormat()
    // The blows of all pages wait for one another, but only the page that is struck jumps.
    val own = remember { StampPress() }
    val title by animateColorAsState(if (highlighted) PassportPaper.accent else PassportPaper.ink, label = "title")
    BoxWithConstraints(modifier.fillMaxWidth().paperJump(own).passportPaper().padding(Space.l)) {
        val columns = ((maxWidth + Space.s) / (124.dp + Space.s)).toInt().coerceAtLeast(1)
        val width = (maxWidth - Space.s * (columns - 1)) / columns - 0.5.dp
        Column(verticalArrangement = Arrangement.spacedBy(Space.l)) {
            Text(
                page.region?.let { regionTitle(it) } ?: stringResource(R.string.passport_other),
                Modifier.semantics { heading() },
                style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = title,
            )
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(Space.s), verticalArrangement = Arrangement.spacedBy(Space.l),
                maxItemsInEachRow = columns,
            ) {
                for (stamp in page.stamps) {
                    StampView(
                        stamp, format, press, Modifier.widthIn(max = width),
                        isNew = stamp.key in section.fresh, onLanded = own::landed, onStruck = section::struck,
                    )
                }
            }
        }
    }
}

@Composable
private fun Empty() = AppCard(Modifier.widthIn(max = ReadableWidth)) {
    val navigator = LocalNavigator.current
    Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.m)) {
        Text(stringResource(R.string.passport_empty_title), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text(
            stringResource(R.string.passport_empty_text),
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        AppButton(stringResource(R.string.passport_empty_action), { navigator.show(AppTab.TOURS) })
    }
}

/**
 * «Новый штамп»: shown once when the app opens after a trip was added to the
 * passport. The stamps are struck on the sheet, one after another; the rest
 * are struck in the passport itself.
 */
@Composable
fun StampArrival() {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val section = graph.passport
    val top = navigator.stack(navigator.selectedTab).last().route
    // Not over the camera or the sign-in; and the passport strikes them itself.
    if (section.news.isEmpty() || top == Route.Checkin || graph.gate.request != null) return
    if (top == Route.Passport) {
        LaunchedEffect(Unit) { section.newsRead() }
        return
    }
    val stamps = section.news.take(2)
    val press = remember { StampPress() }
    val format = rememberFormat()
    // What scrolls cuts the tool that comes from above, so it scrolls only where the sheet may not fit.
    val tight = LocalConfiguration.current.screenHeightDp < 640 || LocalDensity.current.fontScale > 1.3f
    val scroll = rememberScrollState()
    AppSheet(section::newsRead) { slideAway ->
        Column(
            (if (tight) Modifier.verticalScroll(scroll) else Modifier).padding(Space.xl, 0.dp, Space.xl, Space.xl),
            Arrangement.spacedBy(Space.xl), Alignment.CenterHorizontally,
        ) {
            SheetTitle(stringResource(R.string.passport_arrival_title))
            Row(
                Modifier.widthIn(max = 420.dp).fillMaxWidth().paperJump(press).passportPaper().padding(Space.l),
                Arrangement.spacedBy(Space.s), Alignment.Top,
            ) {
                for (stamp in stamps) {
                    StampView(
                        stamp, format, press, Modifier.weight(1f), isNew = true, size = if (stamps.size == 1) 170.dp else 130.dp,
                        // The sheet comes up first, then the blows from left to right.
                        after = 700, onStruck = section::struck,
                    )
                }
            }
            Text(
                stringResource(R.string.passport_arrival_text),
                style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
            )
            AppButton(
                stringResource(R.string.passport_arrival_open),
                {
                    slideAway()
                    navigator.open(Route.Passport)
                },
            )
        }
    }
}
