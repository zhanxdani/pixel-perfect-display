package com.tourricon.app.features.battle

import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.quietly
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** The database's side of the battle and of experience: the functions the site calls (src/lib/battle.ts, src/lib/xp.ts). */
class BattleApi(private val backend: Backend) {
    suspend fun battle(): Battle = backend.rpc<Battle?>("get_battle") ?: Battle()

    /** The leagues, the achievements and what gives experience. */
    suspend fun catalog(): XpCatalog = backend.rpc<XpCatalog?>("get_xp_catalog") ?: XpCatalog()

    suspend fun feed(): BattleFeed = backend.rpc<BattleFeed?>("get_battle_feed") ?: BattleFeed()

    suspend fun myXp(): MyXp? = backend.rpc("get_my_xp")

    /** The congratulation was shown: the site does not show it again. */
    suspend fun markSeen(events: List<Long>) = backend.rpc<Unit>("mark_xp_events_seen") {
        putJsonArray("p_ids") { events.forEach { add(it) } }
    }

    /** The person's nick, for the link that invites a friend; null: not chosen yet. */
    suspend fun nick(user: String): String? =
        backend.select<List<Nick>>("profiles", "select" to "username", "id" to "eq.$user").firstOrNull()?.username?.ifBlank { null }

    @Serializable
    private data class Nick(val username: String? = null)

    /** The database has no defaults here: an empty value is sent as null. */
    suspend fun join(region: String, city: String?, showCity: Boolean, showInRanking: Boolean) = backend.rpc<Unit>("battle_join") {
        put("p_region", region)
        put("p_city", city)
        put("p_show_city", showCity)
        put("p_show_in_ranking", showInRanking)
    }

    /** Whether hikes are taken from this person; null: there was no answer. */
    suspend fun claimsOpen(signedIn: Boolean): Boolean? {
        val flags = quietly { backend.rpc<JsonObject?>("get_site_flags") }.getOrElse { return null }
        return when (BattleRules.claims(flags)) {
            BattleRules.Audience.ALL -> true
            BattleRules.Audience.STAFF -> signedIn && quietly { backend.rpc<Boolean?>("is_moderator") }.getOrNull() == true
            BattleRules.Audience.NOBODY -> false
        }
    }
}
