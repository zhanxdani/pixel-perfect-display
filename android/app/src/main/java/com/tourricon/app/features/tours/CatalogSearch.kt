package com.tourricon.app.features.tours

import androidx.annotation.StringRes
import com.tourricon.app.R
import java.text.Normalizer

/** The order of the catalogue. Without a choice: newest first, as loaded. */
enum class CatalogSort(@param:StringRes val title: Int) {
    NEW(R.string.catalog_sortNew),
    PRICE_ASC(R.string.catalog_sortPriceAsc),
    PRICE_DESC(R.string.catalog_sortPriceDesc),
    RATING(R.string.catalog_sortRating),
}

/** The duration choices of the filters: each is a pair of hours (DURATIONS in src/lib/catalog.ts). */
enum class CatalogDuration(val min: Int?, val max: Int?, @param:StringRes val title: Int, @param:StringRes val chip: Int) {
    SHORT(null, 4, R.string.catalog_durations_short, R.string.catalog_durationChips_short),
    DAY(null, 24, R.string.catalog_durations_day, R.string.catalog_durationChips_day),
    DAYS(25, 72, R.string.catalog_durations_days, R.string.catalog_durationChips_days),
    LONG(73, null, R.string.catalog_durations_long, R.string.catalog_durationChips_long),
}

/** The filters of the catalogue, in the order the screen shows them. */
enum class CatalogFilter { TEXT, REGION, CATEGORY, DURATION, PRICE, FORMAT, RATING, REVIEWS }

/**
 * What the catalogue is narrowed by: the twin of the site's /tours?…
 * parameters (docs/catalog.md; CatalogSearch in src/lib/catalog.ts).
 */
data class CatalogSearch(
    /** As typed. */
    val text: String = "",
    /** Region ids: any of them. */
    val regions: Set<String> = emptySet(),
    val category: String? = null,
    val duration: CatalogDuration? = null,
    /** Price per person, in som. */
    val priceMin: Int? = null,
    val priceMax: Int? = null,
    val format: String? = null,
    /** From this rating; tours without reviews are left out. */
    val minRating: Double? = null,
    val withReviews: Boolean = false,
    val sort: CatalogSort = CatalogSort.NEW,
) {
    val query: String get() = text.trim()

    fun uses(filter: CatalogFilter): Boolean = when (filter) {
        CatalogFilter.TEXT -> query.isNotEmpty()
        CatalogFilter.REGION -> regions.isNotEmpty()
        CatalogFilter.CATEGORY -> category != null
        CatalogFilter.DURATION -> duration != null
        CatalogFilter.PRICE -> priceMin != null || priceMax != null
        CatalogFilter.FORMAT -> format != null
        CatalogFilter.RATING -> minRating != null
        CatalogFilter.REVIEWS -> withReviews
    }

    val active: List<CatalogFilter> get() = CatalogFilter.entries.filter(::uses)

    /** The number on «Фильтры»: the text aside. */
    val filterCount: Int get() = active.count { it != CatalogFilter.TEXT }

    fun without(filter: CatalogFilter): CatalogSearch = when (filter) {
        CatalogFilter.TEXT -> copy(text = "")
        CatalogFilter.REGION -> copy(regions = emptySet())
        CatalogFilter.CATEGORY -> copy(category = null)
        CatalogFilter.DURATION -> copy(duration = null)
        CatalogFilter.PRICE -> copy(priceMin = null, priceMax = null)
        CatalogFilter.FORMAT -> copy(format = null)
        CatalogFilter.RATING -> copy(minRating = null)
        CatalogFilter.REVIEWS -> copy(withReviews = false)
    }

    /** «Сбросить всё»: every filter off; the text and the order stay. */
    fun cleared() = CatalogSearch(text = text, sort = sort)

    fun toggled(region: String) = copy(regions = if (region in regions) regions - region else regions + region)

    /** Whether a tour passes the filters: all of them, or all but [except] (tourMatches on the site). */
    fun matches(tour: CatalogTour, except: CatalogFilter? = null): Boolean = CatalogFilter.entries.all { filter ->
        filter == except || !uses(filter) || passes(tour, filter)
    }

    private fun passes(tour: CatalogTour, filter: CatalogFilter): Boolean = when (filter) {
        CatalogFilter.TEXT -> mentions(tour, query)
        CatalogFilter.REGION -> tour.regionIds.any { it in regions }
        CatalogFilter.CATEGORY -> category in tour.categoryIds
        CatalogFilter.DURATION -> tour.durationHours?.let { hours ->
            hours >= (duration?.min ?: 0) && hours <= (duration?.max ?: Int.MAX_VALUE)
        } ?: false
        CatalogFilter.PRICE -> tour.price >= (priceMin ?: 0) && tour.price <= (priceMax ?: Int.MAX_VALUE)
        CatalogFilter.FORMAT -> tour.format == format
        CatalogFilter.RATING -> tour.reviews > 0 && tour.rating >= (minRating ?: 0.0)
        CatalogFilter.REVIEWS -> tour.reviews > 0
    }

    companion object {
        /** The title, the short description, the places and, for a trip abroad, its countries, cities and activities. */
        fun mentions(tour: CatalogTour, query: String): Boolean {
            val needle = fold(query)
            val world = tour.world
            val texts = listOf(tour.title, tour.summary) + tour.locationNames +
                world?.stops.orEmpty().flatMap { listOf(it.countryName, it.cityName) } +
                world?.activities.orEmpty().map { it.name }
            return texts.any { it != null && needle in fold(it) }
        }

        private val ACCENTS = Regex("\\p{Mn}+")

        /** Lower case without accents: «ё» as «е», «Й» as «и» on both sides. */
        private fun fold(text: String) = Normalizer.normalize(text.lowercase(), Normalizer.Form.NFD).replace(ACCENTS, "")
    }
}

/** How many tours each type and each region would show with the other filters as they are (catalogFacets on the site). */
class CatalogFacets(tours: List<CatalogTour>, search: CatalogSearch) {
    val byCategory: Map<String, Int> =
        tours.filter { search.matches(it, CatalogFilter.CATEGORY) }.flatMap { it.categoryIds }.groupingBy { it }.eachCount()
    val byRegion: Map<String, Int> =
        tours.filter { search.matches(it, CatalogFilter.REGION) }.flatMap { it.regionIds.distinct() }.groupingBy { it }.eachCount()
}

object Catalog {
    /**
     * The tours matching the search, in its order. [tours] come newest first;
     * [rank] is the order of the database's own search, best first, used
     * unless another order is chosen.
     */
    fun visible(tours: List<CatalogTour>, search: CatalogSearch, rank: Map<String, Int>? = null): List<CatalogTour> {
        val found = tours.filter { search.matches(it) }
        return when (search.sort) {
            CatalogSort.PRICE_ASC -> found.sortedBy { it.price }
            CatalogSort.PRICE_DESC -> found.sortedByDescending { it.price }
            CatalogSort.RATING -> found.sortedWith(
                compareByDescending<CatalogTour> { it.rating }.thenByDescending { it.reviews }
                    .thenByDescending { it.publishedAt.orEmpty() },
            )
            CatalogSort.NEW -> if (rank == null) found else found.sortedBy { rank[it.id] ?: Int.MAX_VALUE }
        }
    }

    /** Newest first; tours without a date of publication go last. */
    fun newestFirst(tours: List<CatalogTour>) = tours.sortedByDescending { it.publishedAt.orEmpty() }
}
