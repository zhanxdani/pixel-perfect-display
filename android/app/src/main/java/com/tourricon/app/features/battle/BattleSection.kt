package com.tourricon.app.features.battle

import android.content.Context
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.snapshots.SnapshotStateMap
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.offline.Kept
import com.tourricon.app.core.offline.KeptDatabase
import com.tourricon.app.core.offline.Outbox
import java.time.Duration
import java.time.Instant
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/** The battle as it was last read: it opens without a network, and the widget draws it. */
@Serializable
data class BattleHome(
    val battle: Battle,
    val xp: MyXp? = null,
    val catalog: XpCatalog = XpCatalog(),
    /** «Отметить поход» is here for this person: also where there is no network to ask. */
    val claimsOpen: Boolean = false,
    /** The photo contest of the moment. */
    val contest: ContestCard? = null,
) {
    /**
     * Experience and leagues are here where the battle is open to this person, as on the site
     * (docs/xp.md, «Что видит путешественник»): until then it is counted and not shown.
     */
    val showsExperience: Boolean get() = battle.open
}

/** The places of the site and the rules of a claim: the form works in the mountains, where there is no network. */
@Serializable
data class ClaimHelp(val places: List<HikePlace> = emptyList(), val rules: List<XpRule> = emptyList())

/** What the screens of «Батл» share. */
class BattleSection(
    private val context: Context,
    backend: Backend,
    private val sessions: SessionStore,
    outbox: Outbox,
    /** The app's own: what is sent in it goes on when a screen is left. */
    val scope: CoroutineScope,
    val now: () -> Instant,
) {
    val api = BattleApi(backend)
    val claimApi = ClaimApi(backend)
    val contestApi = ContestApi(backend)
    val claims = ClaimQueue(outbox, claimApi, sessions, scope)

    /** Tests put a drawn camera here. */
    var camera: (Context) -> HikeCamera = ::PhoneCamera
    private val dao = KeptDatabase.open(context, "battle.db")

    val user: String? get() = sessions.session.value?.user?.id
    val language: String get() = AppConfig.language(context)

    private val changed = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** Something of the battle changed outside the screen that shows it. */
    val changes: SharedFlow<Unit> = changed.asSharedFlow()

    fun start() {
        claims.register { changed.tryEmit(Unit) }
        scope.launch {
            sessions.session.map { it?.user?.id }.distinctUntilChanged().collect {
                likes.clear()
                dao.forgetOthers(it.orEmpty())
                if (it != null) claims.signedIn(it)
            }
        }
    }

    // The battle on the phone

    suspend fun keptHome(owner: String?): BattleHome? = dao.one(HOME, id(owner), owner.orEmpty())?.read<BattleHome>()

    /** The same, each time it is read again or another person signs in. */
    val homes: Flow<BattleHome?> = combine(dao.watch(HOME), sessions.session) { rows, session ->
        rows.firstOrNull { it.owner == session?.user?.id.orEmpty() }?.read<BattleHome>()
    }.distinctUntilChanged()

    suspend fun keepHome(home: BattleHome, owner: String?) = keep(Kept.of(HOME, id(owner), owner.orEmpty(), home))

    /**
     * The league to celebrate, once: higher than the one this phone saw last.
     * The first look only remembers, and so does one at a league the site has
     * already celebrated: its events are seen then (mark_xp_events_seen).
     */
    suspend fun newLeague(xp: MyXp, catalog: XpCatalog, owner: String): League? {
        val seen = seenLeague(owner)
        if (seen == xp.league || catalog.leagues.none { it.code == xp.league }) return null
        keep(Kept.of(LEAGUE, owner, owner, xp.league))
        if (!BattleRules.isPromotion(seen, xp.league, catalog.leagues)) return null
        val events = xp.unseen
        if (events != null) {
            if (events.none { it.kind == LEAGUE_UP }) return null
            // An achievement is not marked: the site says it. Nobody waits for the
            // mark: the league is remembered, and who leaves now is not told again.
            val leagues = events.filter { it.kind == LEAGUE_UP || it.kind == LEAGUE_DOWN }.map { it.id }
            scope.launch { quietly { api.markSeen(leagues) } }
        }
        return catalog.leagues.first { it.code == xp.league }
    }

    suspend fun seenLeague(owner: String): String? = dao.one(LEAGUE, owner, owner)?.read<String>()

    // What the form of a hike needs

    private var helpAt: Instant? = null

    suspend fun keptHelp(): ClaimHelp = dao.one(HELP, HELP, "")?.read<ClaimHelp>() ?: ClaimHelp()

    /** The help as it is on the server now, at most once in ten minutes; what did not come stays as it was. */
    suspend fun freshHelp(): ClaimHelp {
        val kept = keptHelp()
        if (helpAt?.isAfter(now().minus(HELP_FRESH)) == true) return kept
        val fresh = coroutineScope {
            val places = async { quietly { claimApi.places() } }
            val catalog = async { quietly { api.catalog() } }
            val (found, rules) = places.await().getOrNull() to catalog.await().getOrNull()?.rules
            if (found != null && rules != null) helpAt = now()
            ClaimHelp(found?.ifEmpty { null } ?: kept.places, rules?.ifEmpty { null } ?: kept.rules)
        }
        if (fresh != kept) dao.put(Kept.of(HELP, HELP, "", fresh))
        return fresh
    }

    // The contests

    /** Entries the person liked or unliked now: the gallery shows it without asking the server again. */
    val likes: SnapshotStateMap<String, ContestEntry> = mutableStateMapOf()

    private val seeds = mutableMapOf<String, Int>()

    /** One order of the «random» gallery of a contest until the app is closed. */
    fun seed(contest: String): Int = seeds.getOrPut(contest) { Random.nextInt(1, 1_000_000) }

    private fun id(owner: String?) = owner ?: "guest"

    /** Nothing personal is written after the person signed out. */
    private suspend fun keep(row: Kept) {
        if (row.owner == user.orEmpty()) dao.put(row)
    }

    private companion object {
        const val HOME = "home"
        const val LEAGUE = "league"
        const val LEAGUE_UP = "league_up"
        const val LEAGUE_DOWN = "league_down"
        const val HELP = "help"
        val HELP_FRESH: Duration = Duration.ofMinutes(10)
    }
}
