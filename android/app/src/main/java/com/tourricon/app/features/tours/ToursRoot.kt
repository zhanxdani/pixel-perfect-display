package com.tourricon.app.features.tours

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Sort
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Landscape
import androidx.compose.material.icons.rounded.SearchOff
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.ChoiceChip
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.SearchField
import com.tourricon.app.core.design.Space
import kotlinx.coroutines.launch

/** The «Туры» tab: the catalogue with its search and filters. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ToursRoot() {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val language = stringResource(R.string.language)
    val model = viewModel(key = language) { CatalogModel(graph.tours, language) }
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val format = rememberFormat()
    val scope = rememberCoroutineScope()
    val grid = rememberLazyGridState()
    var refreshing by remember { mutableStateOf(false) }
    var filtering by rememberSaveable { mutableStateOf(false) }

    // Again when the network is back, if there was nothing to show.
    LaunchedEffect(online) {
        model.load()
        graph.tours.rates.load(language)
    }
    val reselected = navigator.reselectCount(AppTab.TOURS)
    LaunchedEffect(reselected) { if (reselected > 0) grid.animateScrollToItem(0) }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            scope.launch {
                refreshing = true
                model.load(force = true)
                refreshing = false
            }
        },
        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
    ) {
        when (val phase = model.phase) {
            Phase.Loading -> Column {
                TitleRow()
                LoadingState()
            }
            is Phase.Failed -> Column {
                TitleRow()
                FailedState(
                    phase,
                    more = stringResource(R.string.app_saved_open).takeIf { phase.offline },
                    onMore = { navigator.push(Route.SavedTours) },
                ) { scope.launch { model.load() } }
            }
            Phase.Ready -> LazyVerticalGrid(
                GridCells.Adaptive(320.dp),
                Modifier.fillMaxSize(),
                grid,
                contentPadding = PaddingValues(
                    start = Space.l, end = Space.l,
                    bottom = Space.xl + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding(),
                ),
                horizontalArrangement = Arrangement.spacedBy(Space.l),
                verticalArrangement = Arrangement.spacedBy(Space.m),
            ) {
                wide("title") { TitleRow(Modifier.padding(horizontal = 0.dp), inset = false) }
                stickyHeader("search", "search") { SearchRow(model) { filtering = true } }
                if (model.types.size > 1) wide("types") { Types(model) }
                wide("found") { FoundRow(model, format) }
                val found = model.found
                items(found, key = { it.id }, contentType = { "tour" }) { tour ->
                    TourCard(tour, format, Modifier.animateItem()) { navigator.push(Route.Tour(tour.slug)) }
                }
                if (found.isEmpty() && !model.isSearching) wide("empty") { Nothing(model) }
            }
        }
    }
    if (filtering) CatalogFilters(model, format) { filtering = false }
}

/** An item as wide as the screen, whatever the number of columns. */
private fun LazyGridScope.wide(key: String, content: @Composable () -> Unit) =
    item(key, { GridItemSpan(maxLineSpan) }, key) { content() }

@Composable
private fun TitleRow(modifier: Modifier = Modifier, inset: Boolean = true) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    Row(
        modifier.fillMaxWidth().padding(horizontal = if (inset) Space.l else 0.dp).padding(top = Space.l),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            stringResource(R.string.app_catalog_title),
            Modifier.weight(1f).padding(horizontal = Space.xs).semantics { heading() },
            style = MaterialTheme.typography.headlineLarge,
            fontWeight = FontWeight.Bold,
        )
        IconButton({ navigator.push(Route.SavedTours) }) {
            Icon(Icons.Outlined.BookmarkBorder, stringResource(R.string.app_saved_title))
        }
        IconButton({ graph.gate.require(R.string.auth_reason_booking) { navigator.push(Route.MyBookings) } }) {
            Icon(Icons.Outlined.ConfirmationNumber, stringResource(R.string.booking_myBookings))
        }
    }
}

/** Stays at the top while the tours scroll under it. */
@Composable
private fun SearchRow(model: CatalogModel, onFilters: () -> Unit) {
    val count = model.search.filterCount
    Column(Modifier.background(MaterialTheme.colorScheme.background).padding(vertical = Space.xs)) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s), verticalAlignment = Alignment.CenterVertically) {
            SearchField(
                model.search.text,
                { text -> model.update { it.copy(text = text) } },
                stringResource(R.string.catalog_search),
                stringResource(R.string.catalog_close),
                Modifier.weight(1f),
            )
            BadgedBox({ if (count > 0) Badge { Text("$count") } }) {
                FilledTonalIconButton(onFilters, Modifier.size(56.dp)) {
                    Icon(Icons.Rounded.Tune, stringResource(R.string.catalog_filters))
                }
            }
        }
        if (model.isSearching) LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = Space.xl))
    }
}

@Composable
private fun Types(model: CatalogModel) {
    val language = model.language
    val chosen = model.search.category
    val label = stringResource(R.string.catalog_typesLabel)
    LazyRow(
        Modifier.semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(Space.s),
    ) {
        item { ChoiceChip(stringResource(R.string.catalog_allTypes), chosen == null) { model.update { it.copy(category = null) } } }
        items(model.types, key = { it.id }) { type ->
            ChoiceChip(type.name(language), chosen == type.id, count = model.facets.byCategory[type.id] ?: 0) {
                model.update { it.copy(category = if (chosen == type.id) null else type.id) }
            }
        }
    }
}

/** How many tours there are, their order, and what narrows them, each with a cross. */
@Composable
private fun FoundRow(model: CatalogModel, format: ToursFormat) {
    Column {
        // With large text the sorting goes under the count.
        FlowRow(
            Modifier.fillMaxWidth(), Arrangement.SpaceBetween, itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                words(R.string.catalog_found, "count" to format.number(model.found.size)),
                Modifier.padding(horizontal = Space.xs).semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Sorting(model)
        }
        val active = model.search.active.filter { it != CatalogFilter.TEXT && it != CatalogFilter.CATEGORY }
        if (active.isNotEmpty()) {
            Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(Space.s)) {
                active.forEach { filter ->
                    val name = filterText(filter, model, format)
                    val remove = words(R.string.catalog_removeFilter, "name" to name)
                    InputChip(
                        selected = true,
                        onClick = { model.update { it.without(filter) } },
                        label = { Text(name) },
                        trailingIcon = { Icon(Icons.Rounded.Close, remove) },
                    )
                }
            }
        }
    }
}

@Composable
private fun Sorting(model: CatalogModel) {
    var open by remember { mutableStateOf(false) }
    Box {
        TextButton({ open = true }) {
            Icon(Icons.AutoMirrored.Rounded.Sort, stringResource(R.string.catalog_sort), Modifier.padding(end = Space.s))
            Text(stringResource(model.search.sort.title))
        }
        DropdownMenu(open, { open = false }) {
            CatalogSort.entries.forEach { sort ->
                DropdownMenuItem(
                    text = { Text(stringResource(sort.title)) },
                    trailingIcon = { if (sort == model.search.sort) Icon(Icons.Rounded.Check, null) },
                    onClick = {
                        open = false
                        model.update { it.copy(sort = sort) }
                    },
                )
            }
        }
    }
}

/** What an active filter says on its chip. */
@Composable
private fun filterText(filter: CatalogFilter, model: CatalogModel, format: ToursFormat): String {
    val search = model.search
    return when (filter) {
        CatalogFilter.TEXT -> search.query
        CatalogFilter.REGION -> model.regions.filter { it.id in search.regions }.joinToString { it.name(model.language) }
        CatalogFilter.CATEGORY -> model.types.firstOrNull { it.id == search.category }?.name(model.language).orEmpty()
        CatalogFilter.DURATION -> search.duration?.let { stringResource(it.chip) }.orEmpty()
        CatalogFilter.PRICE -> {
            val from = search.priceMin?.let(format::number)
            val to = search.priceMax?.let(format::number)
            when {
                from != null && to != null -> words(R.string.catalog_priceChipRange, "from" to from, "to" to to)
                from != null -> words(R.string.catalog_priceChipFrom, "from" to from)
                else -> words(R.string.catalog_priceChipTo, "to" to to.orEmpty())
            }
        }
        CatalogFilter.FORMAT -> stringResource(formatName(search.format.orEmpty()))
        CatalogFilter.RATING -> words(R.string.catalog_ratingChip, "n" to format.rating(search.minRating ?: 0.0))
        CatalogFilter.REVIEWS -> stringResource(R.string.catalog_withReviews)
    }
}

@Composable
private fun Nothing(model: CatalogModel) {
    val narrowed = model.search.active.isNotEmpty()
    ErrorState(
        if (narrowed) Icons.Rounded.SearchOff else Icons.Rounded.Landscape,
        stringResource(if (narrowed) R.string.catalog_nothingFound else R.string.catalog_emptyTitle),
        stringResource(if (narrowed) R.string.catalog_emptyFiltered else R.string.catalog_emptyText),
        Modifier.heightIn(max = 520.dp),
        action = stringResource(R.string.catalog_resetAll).takeIf { narrowed },
        onAction = { model.update { CatalogSearch(sort = it.sort) } },
    )
}
