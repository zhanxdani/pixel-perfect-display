package com.tourricon.app.features.tours

import com.tourricon.app.core.backend.BackendJson
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Words after numbers, dates, prices in other currencies, and how the database's answers are read. */
class ToursFormatTest {
    private val ru = ToursFormat("ru")
    private val en = ToursFormat("en")
    private val ky = ToursFormat("ky")

    @Test fun wordsAfterNumbers() {
        assertEquals("тур", ru.word(1, CountUnit.TOUR))
        assertEquals("тура", ru.word(3, CountUnit.TOUR))
        assertEquals("туров", ru.word(11, CountUnit.TOUR))
        assertEquals("туров", ru.word(112, CountUnit.TOUR))
        assertEquals("место", ru.word(21, CountUnit.SEAT))
        assertEquals("day", en.word(1, CountUnit.DAY))
        assertEquals("days", en.word(2, CountUnit.DAY))
        assertEquals("күн", ky.word(5, CountUnit.DAY))
    }

    @Test fun durationsAndNumbers() {
        assertEquals("3\u00A0дня", ru.duration(72))
        assertEquals("9\u00A0часов", ru.duration(9))
        assertEquals("1\u00A0day", en.duration(24))
        assertEquals("30\u00A0hours", en.duration(30))
        assertEquals("18,500", en.number(18500))
        assertEquals("18 500", ru.number(18500.0).replace('\u00A0', ' ').replace('\u202F', ' '))
        assertEquals("4,8", ru.rating(4.8))
        assertEquals("5.0", en.rating(5.0))
    }

    @Test fun dates() {
        // 12 July 2027 is a Monday.
        assertEquals("12-июль, дүйшөмбү", ky.departure("2027-07-12"))
        assertEquals("пн, 12 июля", ru.departure("2027-07-12"))
        assertEquals("Mon, July 12", en.departure("2027-07-12"))
        assertEquals("2026-ж., 16-октябрь", ky.long("2026-10-16"))
        assertEquals("12 октября 2026", ru.long("2026-10-12"))
        assertEquals("October 12, 2026", en.long("2026-10-12"))
        assertEquals("soon", ru.long("soon"))
        assertEquals(LocalDate.of(2027, 7, 12), ToursFormat.day("2027-07-12"))
        assertNull(ToursFormat.day("soon"))
        assertEquals(2026, ToursFormat.day("2026-10-05T08:12:44.123+00:00")?.year)
    }

    @Test fun currencyByCountry() {
        assertEquals(Currency.KGS, Currency.of("kg"))
        assertEquals(Currency.KZT, Currency.of("KZ"))
        assertEquals(Currency.EUR, Currency.of("DE"))
        assertEquals(Currency.USD, Currency.of("US"))
        assertNull(Currency.of("XX"))
        assertEquals(Currency.USD, Currency.shown(null, "en"))
        assertEquals(Currency.KGS, Currency.shown(null, "ru"))
    }

    @Test fun estimatesAreRounded() {
        assertEquals(29.0, Currency.approximate(2500.0, 87.5), 0.0)
        assertEquals(97400.0, Currency.approximate(18500.0, 0.19), 0.0)
        assertEquals(455.0, Currency.approximate(40000.0, 87.5), 0.0)
        assertEquals(1.0, Currency.approximate(10.0, 87.5), 0.0)
        assertEquals("$1,200", Currency.USD.money(1200.0, en))
    }

    @Test fun photoAddresses() {
        assertEquals(
            "https://images.unsplash.com/photo-1?ixid=1&w=800&q=75&auto=format",
            photoUrl("https://images.unsplash.com/photo-1?w=4000&ixid=1", 800),
        )
        assertEquals("https://example.com/a.jpg", photoUrl("https://example.com/a.jpg", 800))
        assertEquals("https://tourricon.com/demo/a.jpg", photoUrl("/demo/a.jpg", 800))
        assertNull(photoUrl("  ", 800))
    }

    @Test fun whatsApp() = assertEquals(
        "https://wa.me/996555123456?text=%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82%20%26",
        whatsAppUrl("+996 555 123-456", "Привет &"),
    )

    @Test fun answersAreReadLeniently() {
        val card = BackendJson.decodeFromString<CatalogTour>(
            """{"id":"1","slug":"s","title":"T","price_kgs":"2500.00","duration_hours":9,"photos":null,"total_reviews":"3","new":1}""",
        )
        assertEquals(2500.0, card.price, 0.0)
        assertEquals(3, card.reviews)
        assertTrue(card.photos.isEmpty())
        assertEquals("group", card.format)
        val dates = BackendJson.decodeFromString<TourDepartures>(
            """{"departures":[{"id":"d","starts_on":"2027-07-12","seats_left":2,"status":"open"}]}""",
        )
        assertTrue(dates.allowsOwnDate && dates.departures.single().isOpen)
    }

    @Test fun namesOfTypes() {
        val type = CatalogRef("1", "s", "Поход", "Hike", mapOf("ky" to " "))
        assertEquals(listOf("Поход", "Hike", "Поход"), listOf("ru", "en", "ky").map(type::name))
    }
}
