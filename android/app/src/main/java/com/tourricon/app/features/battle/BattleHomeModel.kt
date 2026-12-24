package com.tourricon.app.features.battle

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.tourricon.app.core.backend.quietly
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

/** The first screen of «Батл»: the season and the race, the live feed, one's experience. */
class BattleHomeModel(
    private val section: BattleSection,
    /** Only one screen celebrates a new league. */
    private val celebrates: Boolean = true,
) : ViewModel() {
    var home by mutableStateOf<BattleHome?>(null)
        private set
    var feed by mutableStateOf(BattleFeed())
        private set
    /** The battle was asked and did not come; [home] is what was read before, if anything was. */
    var problem by mutableStateOf<Throwable?>(null)
        private set

    /** A league reached since the last look, and the count of such moments: each one is celebrated once. */
    var newLeague by mutableStateOf<League?>(null)
    var celebrations by mutableIntStateOf(0)
        private set

    private var user: String? = null
    private var isOpened = false
    private var readAt: Instant? = null

    /** The phone's copy first. */
    suspend fun open(user: String?) {
        if (isOpened && user == this.user) return
        isOpened = true
        this.user = user
        readAt = null
        problem = null
        home = null
        val kept = section.keptHome(user)
        // The server may have been quicker.
        if (this.user == user && readAt == null) home = kept
    }

    /**
     * The round of the screen: the feed every time, the battle when it is older
     * than a minute, as on the site. False: the server did not answer.
     */
    suspend fun ask(force: Boolean = false): Boolean = coroutineScope {
        val feed = async { quietly { section.api.feed() } }
        val isOld = readAt?.isAfter(section.now().minus(FRESH)) != true
        val answered = if (force || isOld) read() else true
        feed.await().getOrNull()?.let { this@BattleHomeModel.feed = it }
        answered
    }

    private suspend fun read(): Boolean = coroutineScope {
        val owner = section.user
        val battle = async { quietly { section.api.battle() } }
        val xp = async { if (owner == null) null else quietly { section.api.myXp() }.getOrNull() }
        val catalog = async { quietly { section.api.catalog() }.getOrNull() }
        val contest = async { quietly { section.contestApi.banner(section.language) } }
        val claims = async { section.api.claimsOpen(owner != null) }
        val found = battle.await()
        // Someone else signed in while the answer was on its way.
        if (section.user != owner || user != owner) return@coroutineScope true
        problem = found.exceptionOrNull()
        found.onSuccess {
            val before = home
            val fresh = BattleHome(
                battle = it,
                xp = xp.await() ?: before?.xp,
                catalog = catalog.await() ?: before?.catalog ?: XpCatalog(),
                claimsOpen = claims.await() ?: before?.claimsOpen ?: false,
                contest = contest.await().getOrElse { before?.contest },
            )
            home = fresh
            readAt = section.now()
            section.keepHome(fresh, owner)
            if (celebrates && fresh.showsExperience && owner != null && fresh.xp != null) {
                section.newLeague(fresh.xp, fresh.catalog, owner)?.let { league ->
                    newLeague = league
                    celebrations++
                }
            }
        }
        found.isSuccess
    }

    private companion object {
        val FRESH: Duration = Duration.ofSeconds(60)
    }
}
