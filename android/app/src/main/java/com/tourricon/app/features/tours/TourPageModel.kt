package com.tourricon.app.features.tours

import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableStateSetOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tourricon.app.R
import com.tourricon.app.core.backend.SessionUser
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import java.io.File
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** Who is looking, as far as booking goes (BookingCard on the site). */
sealed interface Booker {
    data object Unknown : Booker
    data object OwnTour : Booker
    data class AlreadySent(val bookingId: String) : Booker
    data object IncompleteProfile : Booker
    data object Allowed : Booker
}

/** An open booking form. */
class Booking(val departureId: String?) {
    /** Null until it is known that the person may book. */
    var form by mutableStateOf<BookingForm?>(null)
    var problems by mutableStateOf<Map<BookingForm.Field, Int>>(emptyMap())
    var failure by mutableStateOf<Int?>(null)
    var isSending by mutableStateOf(false)

    /** The id of the request, once it is sent. */
    var sentId by mutableStateOf<String?>(null)
}

/**
 * A tour's page: its texts, departures, reviews and 👍, and the booking form
 * (src/components/tours/TourPage.tsx, booking/BookingCard.tsx). Without a
 * network it shows the saved copy.
 */
class TourPageModel(private val section: ToursSection, val slug: String, val language: String) : ViewModel() {
    private val api = section.api

    /** What the card the page was opened from already said. */
    val card: CatalogTour? = section.cards[slug]

    var phase by mutableStateOf<Phase>(Phase.Loading)
        private set

    /** Ready without a page: there is no such tour, or it is not visible. */
    var page by mutableStateOf<TourPage?>(null)
        private set
    var departures by mutableStateOf(TourDepartures())
        private set
    var reviews by mutableStateOf<List<TourReview>>(emptyList())
        private set
    var like by mutableStateOf<TourLike?>(null)
        private set
    var isLikeBusy by mutableStateOf(false)
        private set

    /** The files of the saved copy's photos; not null: the saved copy is shown, the page did not load. */
    var savedPhotos by mutableStateOf<List<File>?>(null)
        private set
    val isSavedCopy get() = savedPhotos != null

    /** Departures whose waitlist switch is being sent. */
    val waitlistBusy: MutableSet<String> = mutableStateSetOf()
    var booker by mutableStateOf<Booker>(Booker.Unknown)
        private set
    var booking by mutableStateOf<Booking?>(null)
        private set
    private var user: SessionUser? = null
    private var profile: BookerProfile? = null

    val copy: SavedCopy? get() = page?.let { SavedCopy(it, departures, language) }
    val bookable: BookableTour?
        get() = page?.let { BookableTour(it.tour.id, it.tour.maxParticipants, if (it.isGroup) departures else TourDepartures()) }

    /** Reads the page for this person; called again when they sign in and when the network is back. */
    suspend fun load(person: SessionUser?) {
        user = person
        if (page == null || isSavedCopy) {
            if (page == null) phase = Phase.Loading
            val loaded = quietly { api.page(slug, language) }.getOrElse { return showSaved(it.isOffline) }
            page = loaded
            savedPhotos = null
            phase = Phase.Ready
            // «Топ-выбор» counts the views of a published tour; nobody waits for it.
            if (loaded?.tour?.status == "published") track("view")
        }
        val tour = page?.tour ?: return
        coroutineScope {
            // Dates that did not come leave the saved ones as they were.
            launch { if (reloadDepartures()) copy?.let { section.saved.refresh(it) } }
            launch { quietly { api.reviews(tour.id) }.onSuccess { reviews = it } }
            launch { quietly { api.like(tour.id) }.onSuccess { like = it } }
            launch { meet() }
        }
    }

    private suspend fun showSaved(offline: Boolean) {
        if (page != null) return
        val saved = section.saved.find(slug)
        if (saved == null) {
            phase = Phase.Failed(offline)
            return
        }
        departures = saved.copy.departures
        savedPhotos = saved.photos
        page = saved.copy.page
        phase = Phase.Ready
    }

    /** Whether the departures shown are the ones the server has now. */
    private suspend fun reloadDepartures(): Boolean {
        val shown = page ?: return false
        if (!shown.isGroup) return true
        return quietly { api.departures(shown.tour.id) }.onSuccess { if (it != null) departures = it }.isSuccess
    }

    /** Finds out who is looking. */
    private suspend fun meet() = coroutineScope {
        val person = user
        val shown = page
        if (person == null || shown == null) {
            booker = Booker.Unknown
            return@coroutineScope
        }
        val organizer = async { quietly { api.ownOrganizerId() }.getOrNull() }
        val sent = async { quietly { api.openBooking(shown.tour.id, person.id) }.getOrNull() }
        val row = async { quietly { api.booker(person.id) }.getOrNull() }
        profile = row.await()
        val sentId = sent.await()
        val own = organizer.await()
        booker = when {
            own != null && own == shown.organizer?.id -> Booker.OwnTour
            sentId != null -> Booker.AlreadySent(sentId)
            // An unread profile does not stop anyone: the database checks again.
            profile?.isComplete == false -> Booker.IncompleteProfile
            else -> Booker.Allowed
        }
        fillIn()
    }

    fun track(kind: String) {
        val id = page?.tour?.id ?: return
        viewModelScope.launch { quietly { api.track(id, kind) } }
    }

    /** 👍 and back; [tell] gets the words of a failure. */
    fun toggleLike(tell: (Int) -> Unit) {
        val id = page?.tour?.id ?: return
        val before = like
        if (isLikeBusy) return
        if (before?.own == true) return tell(R.string.likes_own)
        isLikeBusy = true
        viewModelScope.launch {
            quietly { api.setLike(id, on = before?.liked != true) }.onSuccess { like = it }.onFailure { tell(commonError(it)) }
            isLikeBusy = false
        }
    }

    /** «Сообщить, если освободится» and back. */
    fun toggleWaiting(departure: TourDeparture, tell: (Int) -> Unit) {
        if (!waitlistBusy.add(departure.id)) return
        viewModelScope.launch {
            quietly { api.setWaiting(departure.id, !departure.waiting) }.onSuccess { waiting ->
                departures = departures.copy(
                    departures = departures.departures.map { if (it.id == departure.id) it.copy(waiting = waiting) else it },
                )
            }.onFailure {
                tell(bookingError(it))
                reloadDepartures()
            }
            waitlistBusy.remove(departure.id)
        }
    }

    // The booking form

    fun startBooking(departureId: String? = null) {
        booking = Booking(departureId)
        fillIn()
    }

    fun closeBooking() {
        booking = null
    }

    override fun onCleared() = closeBooking()

    /** Fills the form in once the page knows the person may book. */
    private fun fillIn() {
        val open = booking ?: return
        val tour = bookable ?: return
        if (open.form != null || booker != Booker.Allowed) return
        open.form = BookingForm.open(tour, profile?.name.orEmpty(), profile?.phone.orEmpty(), user?.email, open.departureId)
    }

    fun edit(form: BookingForm) {
        val open = booking ?: return
        val tour = bookable ?: return
        open.form = form.fitted(tour)
        // A complaint goes away as soon as it is answered.
        if (open.problems.isNotEmpty()) open.problems = form.problems(tour).filterKeys { it in open.problems }
    }

    /**
     * Sends the request. It goes on when the form or the page is closed:
     * [tell] then gets the words of how it ended.
     */
    fun send(tell: (Int) -> Unit) {
        val open = booking ?: return
        val tour = bookable ?: return
        val form = open.form ?: return
        if (open.isSending) return
        open.problems = form.problems(tour)
        open.failure = null
        val request = form.request(tour) ?: return
        open.isSending = true
        section.scope.launch {
            quietly {
                if (language != "ru") quietly { api.setLanguage(language) }
                api.book(request)
            }.onSuccess { open.sentId = it }.onFailure { open.failure = bookingError(it) }
            if (booking !== open) tell(open.failure ?: R.string.booking_successTitle)
            // The seats have changed, by this request or by somebody else's.
            reloadDepartures()
            open.isSending = false
            open.form?.let { open.form = it.fitted(bookable ?: tour) }
            if (open.sentId != null) meet()
        }
    }
}
