package com.tourricon.app.features.tours

import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The catalogue of tours: what is loaded and what the search leaves of it.
 *
 * Like the site (docs/catalog.md), the whole list of public tours comes at
 * once and is narrowed on the phone. A text is looked for on the phone at
 * once; in English and Kyrgyz the database's own search then takes over,
 * because it knows the translations' word forms.
 */
class CatalogModel(private val section: ToursSection, val language: String) : ViewModel() {
    var phase by mutableStateOf<Phase>(Phase.Loading)
        private set
    var tours by mutableStateOf<List<CatalogTour>>(emptyList())
        private set
    private var categories by mutableStateOf<List<CatalogRef>>(emptyList())
    private var allRegions by mutableStateOf<List<CatalogRef>>(emptyList())
    var search by mutableStateOf(CatalogSearch())
        private set

    /** The database's answer for a text: the text and the places of the tours it found; null places: it did not answer. */
    private var answer by mutableStateOf<Pair<String, Map<String, Int>?>?>(null)
    private var asking: Job? = null

    suspend fun load(force: Boolean = false) = coroutineScope {
        if (phase == Phase.Ready && !force) return@coroutineScope
        if (tours.isEmpty()) phase = Phase.Loading
        val types = async { quietly { section.api.categories() } }
        val places = async { quietly { section.api.regions() } }
        val cards = quietly { section.api.cards(language) }
        types.await().onSuccess { categories = it }
        places.await().onSuccess { allRegions = it }
        cards.onSuccess { list ->
            tours = Catalog.newestFirst(list)
            section.cards = list.associateBy { it.slug }
            phase = Phase.Ready
        }.onFailure {
            // A refresh that failed keeps what is on the screen.
            if (tours.isEmpty()) phase = Phase.Failed(it.isOffline)
        }
    }

    private val asksServer = language != "ru"

    /** The database's answer for the typed text has not come yet. */
    val isSearching: Boolean get() = asksServer && search.query.isNotEmpty() && answer?.first != search.query

    fun update(change: (CatalogSearch) -> CatalogSearch) {
        val before = search.query
        search = change(search)
        if (asksServer && search.query != before) ask(search.query)
    }

    private fun ask(query: String) {
        asking?.cancel()
        if (query.isEmpty()) return
        asking = viewModelScope.launch {
            // The person is still typing.
            delay(350)
            val ids = quietly { section.api.search(query, language) }.getOrNull()
            answer = query to ids?.withIndex()?.associate { it.value to it.index }
        }
    }

    // What the screen shows

    private val rank: Map<String, Int>? get() = answer?.takeIf { search.query.isNotEmpty() && it.first == search.query }?.second

    /** The tours the filters choose from: all of them, or the ones the database found for the text. */
    private val pool: List<CatalogTour> get() = rank?.let { found -> tours.filter { it.id in found } } ?: tours

    /** Without the text when the database has already applied it. */
    private val applied: CatalogSearch get() = if (rank != null) search.without(CatalogFilter.TEXT) else search

    /** Every tour that matches, in the chosen order. */
    val found: List<CatalogTour> by derivedStateOf { Catalog.visible(pool, applied, rank) }
    val facets: CatalogFacets by derivedStateOf { CatalogFacets(pool, applied) }

    /** The tour types and the regions that have tours. */
    val types: List<CatalogRef> by derivedStateOf {
        val used = tours.flatMapTo(mutableSetOf()) { it.categoryIds }
        categories.filter { it.id in used }
    }
    val regions: List<CatalogRef> by derivedStateOf {
        val used = tours.flatMapTo(mutableSetOf()) { it.regionIds }
        allRegions.filter { it.id in used }
    }
}
