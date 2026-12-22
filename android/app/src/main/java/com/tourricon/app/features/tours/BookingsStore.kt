package com.tourricon.app.features.tours

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableStateSetOf
import androidx.compose.runtime.setValue
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly

/** What a list that comes from the server is doing. */
sealed interface Phase {
    data object Loading : Phase
    data object Ready : Phase
    data class Failed(val offline: Boolean) : Phase
}

/** The person's own bookings: one list for «Мои заявки» and for the screen of a booking. */
class BookingsStore(private val api: ToursApi) {
    var phase by mutableStateOf<Phase>(Phase.Loading)
        private set
    var bookings by mutableStateOf<List<TouristBooking>>(emptyList())
        private set
    var contacts by mutableStateOf<Map<String, BookingContacts>>(emptyMap())
        private set

    /** Bookings whose status is being changed. */
    val busy: MutableSet<String> = mutableStateSetOf()
    private var userId: String? = null

    fun find(id: String): TouristBooking? = bookings.firstOrNull { it.id == id }

    /** Reads the bookings again; what was read before stays on the screen meanwhile. */
    suspend fun load(user: String?) {
        if (user != userId) {
            userId = user
            bookings = emptyList()
            contacts = emptyMap()
            phase = Phase.Loading
        }
        if (user == null) return
        if (phase is Phase.Failed) phase = Phase.Loading
        val rows = quietly { api.bookings(user) }
        if (userId != user) return
        rows.onSuccess {
            bookings = it
            phase = Phase.Ready
        }.onFailure {
            if (phase != Phase.Ready) phase = Phase.Failed(it.isOffline)
            return
        }
        // They come only for accepted and completed bookings.
        val people = quietly { api.contacts() }
        if (userId == user) people.onSuccess { list -> contacts = list.associateBy { it.bookingId } }
    }

    /** Changes a booking's status; answers the text (R.string) of a failure. */
    suspend fun change(booking: TouristBooking, status: String, reason: String? = null): Int? {
        if (!busy.add(booking.id)) return null
        try {
            quietly { api.changeStatus(booking.id, status, reason) }.onFailure { return statusError(it) }
            load(userId)
            return null
        } finally {
            busy.remove(booking.id)
        }
    }
}
