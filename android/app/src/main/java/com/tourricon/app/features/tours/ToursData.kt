package com.tourricon.app.features.tours

import com.tourricon.app.core.AppConfig
import java.net.URLEncoder
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// What the database answers about tours: the shapes of src/types/i18n.ts and
// src/types/carousels.ts. Numbers may come as text and lists as null
// (BackendJson reads both).

/** A trip abroad («Вокруг света», docs/world-tours.md): its route and activities. */
@Serializable
data class TourWorld(val stops: List<Stop> = emptyList(), val activities: List<Activity> = emptyList()) {
    @Serializable
    data class Stop(
        val country: String = "",
        @SerialName("country_name") val countryName: String = "",
        @SerialName("city_name") val cityName: String? = null,
    )

    @Serializable
    data class Activity(val name: String = "")

    /** «Турция, Грузия»: the countries of the route, once each, in order. */
    val countryNames: List<String> get() = stops.distinctBy { it.country }.map { it.countryName }.filter { it.isNotEmpty() }
}

/** One tour card of get_tour_cards(): the card and what the catalogue searches by. */
@Serializable
data class CatalogTour(
    val id: String,
    val slug: String,
    val title: String = "",
    @SerialName("short_description") val summary: String? = null,
    /** The region most of the tour's places are in; for a trip abroad — its countries. */
    @SerialName("region_name") val regionName: String? = null,
    @SerialName("duration_hours") val durationHours: Int? = null,
    val format: String = GROUP,
    @SerialName("price_kgs") val price: Double = 0.0,
    @SerialName("average_rating") val rating: Double = 0.0,
    @SerialName("total_reviews") val reviews: Int = 0,
    /** True only while the promotion is active. */
    @SerialName("is_promoted") val isPromoted: Boolean = false,
    /** Cover first; may be empty. */
    val photos: List<String> = emptyList(),
    @SerialName("published_at") val publishedAt: String? = null,
    @SerialName("region_ids") val regionIds: List<String> = emptyList(),
    @SerialName("location_names") val locationNames: List<String> = emptyList(),
    @SerialName("category_ids") val categoryIds: List<String> = emptyList(),
    val world: TourWorld? = null,
) {
    companion object {
        const val GROUP = "group"
        const val INDIVIDUAL = "individual"
    }
}

/** A tour type (the chips) or a region, with its name in three languages. */
@Serializable
data class CatalogRef(
    val id: String,
    val slug: String? = null,
    @SerialName("name_ru") val nameRu: String = "",
    @SerialName("name_en") val nameEn: String? = null,
    val names: Map<String, String?>? = null,
) {
    /** The same rule as refName on the site (i18n_ref_name in the database). */
    fun name(language: String): String = when (language) {
        "en" -> nameEn
        "ky" -> names?.get("ky")
        else -> null
    }?.trim()?.takeIf { it.isNotEmpty() } ?: nameRu
}

/** Everything the tour page shows, in a language (get_tour_page). */
@Serializable
data class TourPage(
    val tour: Tour,
    val days: List<Day> = emptyList(),
    /** Cover first. */
    val photos: List<String> = emptyList(),
    val locations: List<Location> = emptyList(),
    val world: TourWorld? = null,
    val organizer: Organizer? = null,
) {
    @Serializable
    data class Tour(
        val id: String,
        val slug: String,
        val status: String = "published",
        val title: String = "",
        @SerialName("short_description") val summary: String? = null,
        val description: String? = null,
        val included: List<String> = emptyList(),
        @SerialName("not_included") val notIncluded: List<String> = emptyList(),
        @SerialName("what_to_bring") val whatToBring: List<String> = emptyList(),
        val requirements: String? = null,
        @SerialName("price_kgs") val price: Double = 0.0,
        @SerialName("duration_hours") val durationHours: Int? = null,
        @SerialName("min_participants") val minParticipants: Int? = null,
        @SerialName("max_participants") val maxParticipants: Int? = null,
        val format: String = CatalogTour.GROUP,
        val difficulty: String = "easy",
        @SerialName("min_age") val minAge: Int? = null,
        @SerialName("start_point") val startPoint: String? = null,
        @SerialName("end_point") val endPoint: String? = null,
        /** «Написать в WhatsApp»: digits with the country code. */
        val whatsapp: String? = null,
        /** True: the texts are a translation into the language asked for. */
        @SerialName("is_translated") val isTranslated: Boolean = false,
        /** "organizer" or "auto". */
        @SerialName("translation_source") val translationSource: String? = null,
        @SerialName("original_language") val originalLanguage: String = "ru",
    )

    @Serializable
    data class Day(@SerialName("day_number") val number: Int, val title: String? = null, val description: String? = null)

    @Serializable
    data class Location(val name: String = "", @SerialName("region_name") val regionName: String? = null)

    @Serializable
    data class Organizer(
        val id: String,
        val slug: String = "",
        @SerialName("display_name") val name: String = "",
        @SerialName("logo_url") val logo: String? = null,
        @SerialName("average_rating") val rating: Double = 0.0,
        @SerialName("total_reviews") val reviews: Int = 0,
    )

    val isGroup get() = tour.format == CatalogTour.GROUP

    /** The countries of a trip abroad, or the regions of the tour's places. */
    val regionName: String?
        get() = world?.countryNames?.joinToString()?.ifEmpty { null }
            ?: locations.mapNotNull { it.regionName }.distinct().joinToString().ifEmpty { null }
}

/** A published review of a tour: always in its own language. */
@Serializable
data class TourReview(
    val id: String,
    val rating: Int = 0,
    val text: String? = null,
    @SerialName("organizer_reply") val reply: String? = null,
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("author_name") val author: String? = null,
    val language: String? = null,
)

/** 👍 of a tour (docs/top-picks.md): the total, the person's own mark, and whether the tour is their own. */
@Serializable
data class TourLike(val likes: Int = 0, val liked: Boolean = false, val own: Boolean = false)

/** A date of a group tour with its seats (docs/departures.md). */
@Serializable
data class TourDeparture(
    val id: String,
    /** yyyy-MM-dd */
    @SerialName("starts_on") val startsOn: String = "",
    @SerialName("seats_left") val seatsLeft: Int = 0,
    /** open — bookable; full — no seats, the waitlist; closed — the organizer closed it. */
    val status: String = "closed",
    /** The person waits for a seat on it. */
    val waiting: Boolean = false,
) {
    val isOpen get() = status == "open"
    val isFull get() = status == "full"
}

@Serializable
data class TourDepartures(
    /** «Другая дата»: a request for the traveller's own date. */
    @SerialName("allow_custom_date") val allowsOwnDate: Boolean = true,
    val departures: List<TourDeparture> = emptyList(),
)

/** The organizer's contacts of an accepted or completed booking. */
@Serializable
data class BookingContacts(
    @SerialName("booking_id") val bookingId: String,
    @SerialName("organizer_name") val name: String? = null,
    val phone: String? = null,
    val telegram: String? = null,
    val whatsapp: String? = null,
)

/** One of the person's own bookings (MyBooking in src/lib/booking.ts). */
@Serializable
data class TouristBooking(
    val id: String,
    /** new, accepted, rejected, completed, cancelled. */
    val status: String = "new",
    /** yyyy-MM-dd */
    @SerialName("desired_date") val date: String = "",
    @SerialName("participants_count") val people: Int = 1,
    val comment: String? = null,
    @SerialName("cancel_reason") val cancelReason: String? = null,
    /** Null: the tour is gone. */
    @SerialName("tours") val tour: Tour? = null,
) {
    @Serializable
    data class Tour(
        val title: String = "",
        val slug: String = "",
        @SerialName("price_kgs") val price: Double = 0.0,
        @SerialName("tour_media") val media: List<Media> = emptyList(),
    ) {
        /** Cover first, then by its order (sortMedia on the site). */
        val cover: String?
            get() = media.sortedWith(compareByDescending<Media> { it.isCover }.thenBy { it.order }).firstOrNull()?.url
    }

    @Serializable
    data class Media(
        val url: String = "",
        @SerialName("is_cover") val isCover: Boolean = false,
        @SerialName("sort_order") val order: Int = 0,
    )
}

/** What the booking form is filled with and what decides who may book: the person's own row. */
@Serializable
data class BookerProfile(
    val name: String? = null,
    val phone: String? = null,
    @SerialName("first_name") val firstName: String? = null,
    @SerialName("last_name") val lastName: String? = null,
    val username: String? = null,
    @SerialName("avatar_url") val avatar: String? = null,
) {
    /** «Сначала расскажите о себе» (isProfileComplete on the site). */
    val isComplete get() = listOf(firstName, lastName, username, avatar).none { it.isNullOrEmpty() }
}

/**
 * The address of a photo about [width] pixels wide where its host can resize
 * it (Unsplash); the address itself otherwise (src/lib/images.ts).
 */
fun photoUrl(address: String?, width: Int): String? {
    val url = AppConfig.mediaUrl(address) ?: return null
    val host = url.substringAfter("://", "").substringBefore('/').lowercase()
    if (!host.endsWith(".unsplash.com")) return url
    val kept = url.substringAfter('?', "").split('&')
        .filter { it.isNotEmpty() && it.substringBefore('=') !in setOf("w", "q", "auto") }
    return url.substringBefore('?') + (kept + listOf("w=$width", "q=75", "auto=format")).joinToString("&", "?")
}

/** «https://wa.me/996…?text=…» */
fun whatsAppUrl(number: String, text: String? = null): String =
    "https://wa.me/${number.filter { it.isDigit() }}" +
        text?.let { "?text=" + URLEncoder.encode(it, "UTF-8").replace("+", "%20") }.orEmpty()
