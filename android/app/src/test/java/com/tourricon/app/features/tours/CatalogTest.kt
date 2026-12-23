package com.tourricon.app.features.tours

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The catalogue's filters, order and counts: the same cases as ios/TourriconTests/ToursTests.swift. */
class CatalogTest {
    private val tours = listOf(
        CatalogTour(
            "a", "a", "Ёлки Ала-Арчи", regionName = "Чуй", durationHours = 9, price = 2500.0, rating = 4.8, reviews = 12,
            publishedAt = "2026-10-03", regionIds = listOf("chuy"), locationNames = listOf("Ала-Арча"),
            categoryIds = listOf("hike"),
        ),
        CatalogTour(
            "b", "b", "Сон-Куль верхом", durationHours = 72, format = "individual", price = 18500.0,
            publishedAt = "2026-10-02", regionIds = listOf("naryn"), categoryIds = listOf("horse"),
        ),
        CatalogTour(
            "c", "c", "Каракол", durationHours = 48, price = 2500.0, rating = 4.2, reviews = 3,
            publishedAt = "2026-10-01", regionIds = listOf("issyk", "chuy"), categoryIds = listOf("hike"),
        ),
    )

    private fun ids(search: CatalogSearch) = Catalog.visible(tours, search).map { it.id }

    @Test fun noFiltersKeepsTheOrder() = assertEquals(listOf("a", "b", "c"), ids(CatalogSearch()))

    @Test fun textIgnoresCaseAndYo() {
        assertEquals(listOf("a"), ids(CatalogSearch("  елки ")))
        assertEquals(listOf("a"), ids(CatalogSearch("АЛА-АРЧА")))
        assertTrue(ids(CatalogSearch("нет такого")).isEmpty())
    }

    @Test fun aTripAbroadIsFoundByItsRoute() {
        val abroad = CatalogTour(
            "w", "w", "Осень", world = TourWorld(
                listOf(TourWorld.Stop("GE", "Грузия", "Батуми"), TourWorld.Stop("GE", "Грузия"), TourWorld.Stop("TR", "Турция")),
                listOf(TourWorld.Activity("Дегустация")),
            ),
        )
        assertEquals(listOf("Грузия", "Турция"), abroad.world?.countryNames)
        for (text in listOf("грузия", "батуми", "дегустация")) assertTrue(text, CatalogSearch.mentions(abroad, text))
    }

    @Test fun filters() {
        assertEquals(listOf("b", "c"), ids(CatalogSearch(regions = setOf("naryn", "issyk"))))
        assertEquals(listOf("a", "c"), ids(CatalogSearch(category = "hike", priceMax = 3000)))
        assertEquals(listOf("a"), ids(CatalogSearch(category = "hike", priceMax = 3000, minRating = 4.5)))
        assertEquals(listOf("b"), ids(CatalogSearch(format = "individual")))
        assertEquals(listOf("a", "c"), ids(CatalogSearch(withReviews = true)))
        assertEquals(listOf("a"), ids(CatalogSearch(duration = CatalogDuration.DAY)))
        assertEquals(listOf("b", "c"), ids(CatalogSearch(duration = CatalogDuration.DAYS)))
    }

    @Test fun sorting() {
        // Equal prices keep the order they came in.
        assertEquals(listOf("a", "c", "b"), ids(CatalogSearch(sort = CatalogSort.PRICE_ASC)))
        assertEquals(listOf("b", "a", "c"), ids(CatalogSearch(sort = CatalogSort.PRICE_DESC)))
        assertEquals(listOf("a", "c", "b"), ids(CatalogSearch(sort = CatalogSort.RATING)))
    }

    @Test fun theDatabasesRankOrdersTheDefaultSort() {
        val ranked = Catalog.visible(tours, CatalogSearch(), mapOf("c" to 0, "a" to 1, "b" to 2))
        assertEquals(listOf("c", "a", "b"), ranked.map { it.id })
    }

    @Test fun facetsCountWithoutTheirOwnFilter() {
        val facets = CatalogFacets(tours, CatalogSearch(category = "horse", regions = setOf("chuy")))
        assertEquals(mapOf("hike" to 2), facets.byCategory)
        assertEquals(mapOf("naryn" to 1), facets.byRegion)
    }

    @Test fun activeFiltersAndReset() {
        val search = CatalogSearch("x", regions = setOf("chuy"), priceMin = 100, sort = CatalogSort.RATING)
        assertEquals(listOf(CatalogFilter.TEXT, CatalogFilter.REGION, CatalogFilter.PRICE), search.active)
        assertEquals(2, search.filterCount)
        assertEquals(CatalogSearch("x", sort = CatalogSort.RATING), search.cleared())
        assertFalse(search.without(CatalogFilter.PRICE).uses(CatalogFilter.PRICE))
        assertEquals(setOf("naryn"), search.toggled("chuy").toggled("naryn").regions)
    }

    @Test fun newestFirstPutsUndatedLast() {
        val mixed = listOf(CatalogTour("x", "x"), CatalogTour("y", "y", publishedAt = "2026-01-01"))
        assertEquals(listOf("y", "x"), Catalog.newestFirst(mixed).map { it.id })
    }
}
