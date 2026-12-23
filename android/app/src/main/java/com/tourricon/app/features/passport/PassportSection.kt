package com.tourricon.app.features.passport

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.offline.Kept
import com.tourricon.app.core.offline.KeptDatabase
import com.tourricon.app.features.battle.BattleRules
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.put

/**
 * «Паспорт путешественника»: the database function my_passport — a stamp for
 * each place one has been to (a completed tour, an approved check-in) and the
 * battle regions they are in.
 */
@Serializable
data class Passport(val stamps: List<PassportStamp> = emptyList(), val regions: List<PassportRegion> = emptyList()) {
    /** The stamps of each region in the battle's order; the places outside its regions last. */
    val pages: List<PassportPage>
        get() {
            val groups = stamps.groupBy { stamp -> stamp.region?.takeIf { it in BattleRules.REGIONS } }
            return (BattleRules.REGIONS + null).mapNotNull { region -> groups[region]?.let { PassportPage(region, it) } }
        }

    /** How many stamps a region has: what the map is painted with. */
    fun count(region: String): Int = regions.firstOrNull { it.code == region }?.stamps ?: 0
}

/** A page of the passport: one region's stamps. */
data class PassportPage(val region: String?, val stamps: List<PassportStamp>)

@Serializable
data class PassportStamp(
    val key: String,
    val name: String = "",
    val region: String? = null,
    /** "2026-07-10": the first visit. */
    @SerialName("first_at") val firstAt: String = "",
    val visits: Int = 1,
    /** The kind of the first approved check-in there (peak, lake…); null: tours only. */
    val kind: String? = null,
)

@Serializable
data class PassportRegion(val code: String, val stamps: Int = 0)

/** What the passport screen and the sheet «Новый штамп» share. */
class PassportSection(
    private val context: Context,
    private val backend: Backend,
    private val sessions: SessionStore,
    private val scope: CoroutineScope,
    private val now: () -> Instant,
) {
    private val dao = KeptDatabase.open(context, "passport.db")
    private val lock = Mutex()
    private val user get() = sessions.session.value?.user?.id

    /** The passport of the signed-in person; null: not read yet. */
    var passport by mutableStateOf<Passport?>(null)
        private set

    /** The stamps this phone has not struck yet. */
    var fresh by mutableStateOf<Set<String>>(emptySet())
        private set

    /** New stamps to tell of in a sheet, once. */
    var news by mutableStateOf<List<PassportStamp>>(emptyList())
        private set

    private var askedAt: Instant? = null

    fun start() {
        scope.launch {
            sessions.session.map { it?.user?.id }.distinctUntilChanged().collect { user ->
                passport = null
                fresh = emptySet()
                news = emptyList()
                askedAt = null
                dao.forgetOthers(user.orEmpty())
            }
        }
    }

    /** What the phone kept, at once: the screen opens without a network. */
    suspend fun open() {
        val owner = user ?: return
        if (passport == null) dao.one(PASSPORT, owner, owner)?.read<Passport>()?.let { if (passport == null) show(it, owner) }
    }

    /** The passport as it is now. A failure when there was no answer. */
    suspend fun refresh(): Result<Unit> = quietly {
        val owner = user ?: return@quietly
        val answer = backend.rpc<Passport>("my_passport") { put("p_lang", AppConfig.language(context)) }
        if (show(answer, owner)) dao.put(Kept.of(PASSPORT, owner, owner, answer))
    }

    /**
     * The app came to the front: a trip may have got into the passport. Asked
     * at most once an hour; without a network the next return asks again.
     */
    suspend fun check() {
        val owner = user ?: return
        if (askedAt?.isAfter(now().minus(ASKED_EVERY)) == true) return
        askedAt = now()
        if (refresh().isFailure) {
            askedAt = null
            return
        }
        val told = lock.withLock {
            val before = dao.one(TOLD, owner, owner)?.read<Set<String>>().orEmpty()
            // A stamp struck since needs no memory here.
            keep(TOLD, owner, fresh)
            fresh - before
        }
        news = passport?.stamps.orEmpty().filter { it.key in told }
    }

    fun newsRead() {
        news = emptyList()
    }

    /** The stamp has landed: next time it is simply there. */
    fun struck(key: String) {
        val owner = user ?: return
        fresh -= key
        scope.launch { lock.withLock { keep(SEEN, owner, seen(owner).orEmpty() + key) } }
    }

    /** What is new is known before the stamps are drawn: a new one must not flash on the page before it is struck. */
    private suspend fun show(answer: Passport, owner: String): Boolean = lock.withLock {
        val keys = answer.stamps.mapTo(mutableSetOf()) { it.key }
        // The first look only remembers what is there: those trips are not news.
        val seen = seen(owner) ?: keys.also { keep(SEEN, owner, it) }
        if (user != owner) return false
        fresh = keys - seen
        passport = answer
        true
    }

    private suspend fun seen(owner: String): Set<String>? = dao.one(SEEN, owner, owner)?.read()

    private suspend fun keep(kind: String, owner: String, keys: Set<String>) {
        if (user == owner) dao.put(Kept.of(kind, owner, owner, keys))
    }

    private companion object {
        const val PASSPORT = "passport"
        const val SEEN = "seen"
        const val TOLD = "told"
        val ASKED_EVERY: Duration = Duration.ofHours(1)
    }
}
