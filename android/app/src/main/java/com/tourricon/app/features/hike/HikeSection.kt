package com.tourricon.app.features.hike

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import androidx.room.Room
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.backend.send
import com.tourricon.app.core.offline.KEPT_PHOTO
import com.tourricon.app.core.offline.Kept
import com.tourricon.app.core.offline.keepPhoto
import com.tourricon.app.features.tours.ToursApi
import com.tourricon.app.features.tours.photoUrl
import java.io.File
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * «В походе»: the trips, the notes, the articles and the weather kept on this
 * phone. The screens show only this copy, so they open without a network; it
 * is brought up to date behind them.
 *
 * The trips and the notes belong to an account: they are wiped when the
 * person signs out. The articles are everyone's and stay.
 */
class HikeSection(
    private val context: Context,
    private val http: OkHttpClient,
    private val site: String,
    backend: Backend,
    private val sessions: SessionStore,
    private val tours: ToursApi,
    val scope: CoroutineScope,
    val now: () -> Instant,
) {
    private val api = HikeApi(backend)
    private val dao = Room.databaseBuilder(context, HikeDatabase::class.java, "hike.db").build().hike()
    private val prefs = context.getSharedPreferences("hike", Context.MODE_PRIVATE)
    private val folder = File(context.filesDir, "hike")
    private val user get() = sessions.session.value?.user?.id

    /** The live card and the reminders. */
    val day = TourDay(context, prefs, now)

    // What the screens show. Null: the phone has not read it yet.

    val guides: StateFlow<List<HikeGuide>?> = dao.watch(Kind.GUIDE)
        .map { rows -> GuideRules.sorted(rows.mapNotNull { it.read<HikeGuide>() }) }
        .stateIn(scope, SharingStarted.Eagerly, null)
    val trips: StateFlow<List<HikeTrip>?> = own(Kind.TRIP) { rows -> rows.mapNotNull { it.read<HikeTrip>() } }
        .stateIn(scope, SharingStarted.Eagerly, null)
    val notes: StateFlow<Map<String, HikeNote>> = own(Kind.NOTE, ::notes)
        .stateIn(scope, SharingStarted.Eagerly, emptyMap())

    /** The files of the kept covers by the article's id. */
    var covers by mutableStateOf<Map<String, File>>(emptyMap())
        private set
    var guidesState by mutableStateOf(prefs.read<GuidesState>("guides") ?: GuidesState())
        private set
    private var forecast by mutableStateOf(prefs.read<HikeWeather>("weather"))

    /** Yesterday's weather is not today's. */
    fun weather(at: Instant): HikeWeather? =
        forecast?.takeIf { it.at != null && at < it.at.plus(Duration.ofHours(12)) }

    private fun <T> own(kind: String, read: (List<Kept>) -> T) =
        combine(dao.watch(kind), sessions.session) { rows, session -> read(rows.filter { it.owner == session?.user?.id }) }

    private fun notes(rows: List<Kept>): Map<String, HikeNote> =
        rows.mapNotNull { row -> row.read<HikeNote>()?.let { row.id to it } }.toMap()

    // When it is brought up to date

    /** From now on the phone forgets the trips of whoever signs out. */
    fun start() {
        scope.launch {
            sessions.session.map { it?.user?.id }.distinctUntilChanged().collect { user ->
                dao.forgetOthers(user.orEmpty())
                refreshTrips()
            }
        }
    }

    /** The app came to the front: the tickets are on the phone even if «В походе» was never opened. */
    fun opened() {
        scope.launch { refreshTrips() }
    }

    /** Everything on the tab. [pull]: the person asked, nothing counts as fresh. Goes on when the tab is left. */
    suspend fun refresh(pull: Boolean) = scope.launch {
        launch { refreshTrips(pull) }
        launch { refreshGuides(pull) }
        launch { refreshWeather(pull) }
    }.join()

    /** The alarm rang, or the phone was switched on: maybe without a network, maybe with the app closed. */
    suspend fun wake() {
        withTimeoutOrNull(6_000) { refreshTrips(force = true) }
        showDay(remind = true)
    }

    /** The live card, the reminders and the next alarm follow what the phone knows now. */
    suspend fun showDay(remind: Boolean = false) {
        val (trips, notes) = kept()
        day.show(trips, notes, remind)
    }

    /** The person's trips and notes on this phone, asked for without a screen. */
    suspend fun kept(): Pair<List<HikeTrip>, Map<String, HikeNote>> {
        val owner = user ?: return emptyList<HikeTrip>() to emptyMap()
        return keptTrips(owner) to notes(dao.all(Kind.NOTE, owner))
    }

    // The trips

    private val tripsLock = Mutex()
    private var tripsAt: Instant? = null
    private var tripsOf: String? = null

    /** Asks for the trips, at most every five minutes unless [force]. False: there was no answer. */
    suspend fun refreshTrips(force: Boolean = false): Boolean = tripsLock.withLock {
        val answered = user?.let { askTrips(it, force) } ?: false
        showDay()
        answered
    }

    private suspend fun askTrips(owner: String, force: Boolean): Boolean {
        val at = now()
        if (!force && tripsOf == owner && isFresh(tripsAt, at, Duration.ofMinutes(5))) return true
        val language = AppConfig.language(context)
        val (tickets, waiting) = coroutineScope {
            val tickets = async { quietly { api.tickets(language) } }
            val waiting = async { quietly { api.waiting(owner, TripRules.today(at)) } }
            tickets.await() to waiting.await()
        }
        val merged = TripRules.merge(tickets.getOrElse { return false }, waiting.getOrNull(), keptTrips(owner), at)
        if (!keepTrips(owner, merged)) return false
        // «Программа и что взять» of the nearest trips.
        val near = merged.filter { it.ticket != null && it.slug != null }.take(TripRules.DETAILED)
        val read = near.mapNotNull { trip ->
            quietly { tours.page(trip.slug.orEmpty(), language) }.getOrNull()?.let { page ->
                trip.bookingId to trip.copy(days = page.days.sortedBy { it.number }, bring = page.tour.whatToBring.distinct())
            }
        }.toMap()
        if (!keepTrips(owner, merged.map { read[it.bookingId] ?: it })) return false
        tripsAt = at
        tripsOf = owner
        return true
    }

    private suspend fun keptTrips(owner: String): List<HikeTrip> =
        TripRules.upcoming(dao.all(Kind.TRIP, owner).mapNotNull { it.read<HikeTrip>() }, now())

    /** False: the person signed out meanwhile. */
    private suspend fun keepTrips(owner: String, trips: List<HikeTrip>): Boolean {
        if (user != owner) return false
        dao.replaceTrips(trips.map { Kept.of(Kind.TRIP, it.bookingId, owner, it) })
        return true
    }

    /** Changes the person's own marks on a trip: a tick, the meeting time. */
    suspend fun note(bookingId: String, change: (HikeNote) -> HikeNote) {
        val owner = user ?: return
        val old = notes(dao.all(Kind.NOTE, owner))[bookingId] ?: HikeNote()
        dao.put(listOf(Kept.of(Kind.NOTE, bookingId, owner, change(old))))
        showDay()
    }

    // The articles

    private val guidesLock = Mutex()

    private suspend fun refreshGuides(pull: Boolean) = guidesLock.withLock {
        val language = AppConfig.language(context)
        val at = now()
        if (GuideRules.isDue(guidesState, language, pull, at)) askGuides(language, pull, at)
        keepCovers()
    }

    private suspend fun askGuides(language: String, pull: Boolean, at: Instant) {
        val since = GuideRules.since(guidesState, language, pull, at)
        val answer = quietly { api.guides(language, since) }.getOrElse { failure ->
            if (failure is DatabaseError && failure.isMissingFunction) keep(guidesState.copy(missing = true))
            return
        }
        val published = answer.ids.toSet()
        dao.update(
            Kind.GUIDE,
            // One that came and is not in `ids` was hidden in the same moment.
            answer.guides.filter { it.id in published }.map { Kept.of(Kind.GUIDE, it.id, "", it) },
            answer.ids,
        )
        keep(GuidesState(language, answer.version, at, if (since == null) at else guidesState.fullAt))
    }

    private fun keep(state: GuidesState) {
        guidesState = state
        prefs.write("guides", state)
    }

    /** The covers as files, until the room for them is used up; a new picture has a new name. */
    private suspend fun keepCovers() {
        val wanted = dao.all(Kind.GUIDE, "").mapNotNull { it.read<HikeGuide>() }.mapNotNull { guide ->
            val address = photoUrl(guide.cover, KEPT_PHOTO) ?: return@mapNotNull null
            Triple(guide.id, address, File(folder, "${guide.id}-${Integer.toHexString(address.hashCode())}.jpg"))
        }
        suspend fun kept() = withContext(Dispatchers.IO) { wanted.filter { it.third.exists() } }
        withContext(Dispatchers.IO) {
            val files = wanted.mapTo(mutableSetOf()) { it.third }
            folder.listFiles()?.filter { it !in files }?.forEach { it.delete() }
        }
        val before = kept()
        covers = before.associate { it.first to it.third }
        for ((_, address, file) in wanted - before.toSet()) {
            val size = withContext(Dispatchers.IO) { folder.listFiles()?.sumOf { it.length() } ?: 0 }
            if (size > COVERS_ROOM) break
            if (keepPhoto(context, address, file)) covers = kept().associate { it.first to it.third }
        }
    }

    // The weather

    private suspend fun refreshWeather(pull: Boolean) {
        val at = now()
        if (!pull && isFresh(forecast?.at, at, Duration.ofMinutes(30))) return
        val answer = quietly { http.send(Request.Builder().url("$site/api/weather/bishkek").build()) }.getOrNull()
        if (answer?.status != 200) return
        val weather = runCatching { BackendJson.decodeFromString<HikeWeather>(answer.body) }.getOrNull() ?: return
        forecast = weather.copy(at = at).also { prefs.write("weather", it) }
    }

    private companion object {
        const val COVERS_ROOM = 40L * 1024 * 1024
    }
}

/** A clock that was set back makes nothing fresh for ever. */
private fun isFresh(last: Instant?, now: Instant, time: Duration) = last != null && now >= last && now < last.plus(time)

private inline fun <reified T> SharedPreferences.read(key: String): T? =
    getString(key, null)?.let { runCatching { BackendJson.decodeFromString<T>(it) }.getOrNull() }

private inline fun <reified T> SharedPreferences.write(key: String, value: T) =
    edit { putString(key, BackendJson.encodeToString(value)) }
