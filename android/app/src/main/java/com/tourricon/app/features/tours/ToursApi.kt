package com.tourricon.app.features.tours

import com.tourricon.app.core.backend.Backend
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.put

/**
 * The database's side of the «Туры» section: the same functions the site
 * calls (src/lib/tours.ts, booking.ts, departures.ts, reviews.ts, likes.ts).
 */
class ToursApi(private val backend: Backend) {
    @Serializable
    private data class Id(val id: String)

    suspend fun cards(language: String): List<CatalogTour> = backend.rpc("get_tour_cards") { put("p_lang", language) }

    /** Ids of the tours matching a text, best first. */
    suspend fun search(query: String, language: String): List<String> =
        backend.rpc<List<Id>>("search_tours") {
            put("p_query", query)
            put("p_lang", language)
            put("p_limit", 200)
        }.map { it.id }

    /**
     * The tour types shown as chips. «Снаряжение» is the shop's link among them (src/lib/shopCategory.ts)
     * and «Отели» a section to come (src/lib/hotelsCategory.ts): the app has neither.
     */
    suspend fun categories(): List<CatalogRef> = backend.select<List<CatalogRef>>(
        "categories", REF_COLUMNS, "is_active" to "eq.true", "order" to "sort_order,name_ru",
    ).filter { it.slug != "type-gear" && it.slug != "type-hotels" }

    suspend fun regions(): List<CatalogRef> = backend.select("regions", REF_COLUMNS, "order" to "name_ru")

    /** Null: there is no such tour, or it is not visible. */
    suspend fun page(slug: String, language: String): TourPage? = backend.rpc("get_tour_page") {
        put("p_slug", slug)
        put("p_lang", language)
    }

    /** The upcoming departures of a published group tour. */
    suspend fun departures(tourId: String): TourDepartures? =
        backend.rpc("get_tour_departures") { put("p_tour_id", tourId) }

    suspend fun reviews(tourId: String): List<TourReview> = backend.rpc("tour_reviews") {
        put("_tour_id", tourId)
        put("_limit", 100)
    }

    /** The counters of «Топ-выбор»: "view" when a page opens, "whatsapp" when the organizer is written to. */
    suspend fun track(tourId: String, kind: String) = backend.rpc<Unit>("track_tour") {
        put("p_tour_id", tourId)
        put("p_kind", kind)
    }

    suspend fun like(tourId: String): TourLike = backend.rpc("tour_like_state") { put("p_tour_id", tourId) }

    suspend fun setLike(tourId: String, on: Boolean): TourLike = backend.rpc("set_tour_like") {
        put("p_tour_id", tourId)
        put("p_on", on)
    }

    /** «Сообщить, если освободится» and back; answers whether the person waits now. */
    suspend fun setWaiting(departureId: String, on: Boolean): Boolean = backend.rpc("set_departure_waitlist") {
        put("p_departure_id", departureId)
        put("p_on", on)
    }

    // Booking

    /** Sends a request; answers its id. The database has no defaults here: an empty value is sent as null. */
    suspend fun book(request: BookingRequest): String {
        val departure = request.departureId
        return backend.rpc(if (departure != null) "book_departure" else "create_booking") {
            if (departure != null) {
                put("p_departure_id", departure)
            } else {
                put("tour_id", request.tourId)
                put("desired_date", request.date.toString())
            }
            put("contact_name", request.name)
            put("contact_phone", request.phone)
            put("contact_email", request.email)
            put("participants_count", request.people)
            put("comment", request.comment)
        }
    }

    /** The booking keeps the traveller's language: a request from a screen in another one saves it first. */
    suspend fun setLanguage(language: String) =
        backend.rpc<Unit>("set_preferred_language") { put("p_lang", language) }

    /** The id of the person's organizer profile: nobody books their own tour. */
    suspend fun ownOrganizerId(): String? = backend.rpc("current_organizer_id")

    /** The person's pending request for a tour. */
    suspend fun openBooking(tourId: String, userId: String): String? = backend.select<List<Id>>(
        "bookings", "select" to "id", "tour_id" to "eq.$tourId", "tourist_id" to "eq.$userId",
        "status" to "eq.new", "limit" to "1",
    ).firstOrNull()?.id

    suspend fun booker(userId: String): BookerProfile? = backend.select<List<BookerProfile>>(
        "profiles", "select" to "name,phone,first_name,last_name,username,avatar_url", "id" to "eq.$userId",
    ).firstOrNull()

    /** The person's own bookings, newest first. */
    suspend fun bookings(userId: String): List<TouristBooking> = backend.select(
        "bookings",
        "select" to "id,status,desired_date,participants_count,comment,cancel_reason," +
            "tours(title,slug,price_kgs,tour_media(url,is_cover,sort_order))",
        "tourist_id" to "eq.$userId",
        "order" to "created_at.desc",
    )

    suspend fun contacts(): List<BookingContacts> = backend.rpc("my_booking_organizer_contacts")

    /** The only way a booking's status changes. */
    suspend fun changeStatus(bookingId: String, status: String, reason: String?) =
        backend.rpc<Unit>("change_booking_status") {
            put("booking_id", bookingId)
            put("new_status", status)
            put("reason", reason)
        }

    private companion object {
        val REF_COLUMNS = "select" to "id,slug,name_ru,name_en,names"
    }
}
