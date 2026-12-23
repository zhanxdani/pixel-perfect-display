package com.tourricon.app.features.hike

import com.tourricon.app.core.backend.Backend
import java.time.LocalDate
import kotlinx.serialization.json.put

/** The database's side of «В походе». */
class HikeApi(private val backend: Backend) {
    /** The person's confirmed bookings from yesterday on. */
    suspend fun tickets(language: String): List<Ticket> = backend.rpc("my_tour_tickets") { put("p_lang", language) }

    /** The person's requests that wait for an answer. */
    suspend fun waiting(userId: String, today: LocalDate): List<WaitingBooking> = backend.select(
        "bookings",
        "select" to "id,desired_date,tours(title,slug)",
        "tourist_id" to "eq.$userId",
        "status" to "eq.new",
        "desired_date" to "gte.$today",
        "order" to "desired_date",
        "limit" to "30",
    )

    /** The published articles changed after [since], for everyone; null: all of them. */
    suspend fun guides(language: String, since: String?): HikeGuides = backend.rpc("get_hike_guides") {
        put("p_lang", language)
        put("p_since", since)
    }
}
