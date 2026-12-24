package com.tourricon.app.features.battle

import com.tourricon.app.core.Moment
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonTransformingSerializer
import kotlinx.serialization.json.contentOrNull

/** A name in the site's three languages. */
@Serializable
data class Names(val ru: String? = null, val en: String? = null, val ky: String? = null) {
    /** Without a translation it is said in Russian. */
    fun text(language: String): String {
        val own = when (language) {
            "en" -> en
            "ky" -> ky
            else -> ru
        }
        return own?.ifBlank { null } ?: ru?.ifBlank { null } ?: en.orEmpty()
    }
}

// The battle (get_battle)

@Serializable
data class BattleSeason(
    val names: Names = Names(),
    @SerialName("starts_at") val startsAt: Moment,
    @SerialName("ends_at") val endsAt: Moment,
    /** upcoming, active, finished; [Battle.next] has none. */
    val status: String? = null,
)

@Serializable
data class RegionScore(
    val code: String,
    val names: Names = Names(),
    val points: Int = 0,
    val place: Int = 0,
)

@Serializable
data class TopRow(
    val place: Int,
    val points: Int = 0,
    val region: String = "",
    val me: Boolean = false,
    /** The person does not want to be seen: the row has no nick. */
    val hidden: Boolean = false,
    val nick: String? = null,
    val league: String? = null,
    val city: String? = null,
)

/** The person's side of the battle. */
@Serializable
data class BattleMe(
    val joined: Boolean = false,
    val region: String? = null,
    @SerialName("banned_until") val bannedUntil: Moment? = null,
    val points: Int = 0,
    @SerialName("region_place") val regionPlace: Int? = null,
    @SerialName("has_nick") val hasNick: Boolean = true,
)

@Serializable
data class Battle(
    val open: Boolean = false,
    val season: BattleSeason? = null,
    val next: BattleSeason? = null,
    val regions: List<RegionScore> = emptyList(),
    val top: List<TopRow> = emptyList(),
    val me: BattleMe? = null,
) {
    /** The season that goes on now. [season] is also the last one, or the first one to come, when none does. */
    val running: BattleSeason? get() = season?.takeIf { open && it.status == "active" }

    /** The person in the season that goes on: between the seasons [me] keeps the points and the place of the last one. */
    val standing: BattleMe? get() = me?.takeIf { running != null && it.joined }

    /** The places of the regions mean something: before the first season they come in their order, all at zero. */
    val hasPlaces: Boolean get() = open && season != null && season.status != "upcoming"
}

// The live feed (get_battle_feed)

@Serializable
data class FeedEvent(
    val nick: String = "",
    val region: String = "",
    val points: Int = 0,
    val at: Moment,
)

/** A region went past another one. */
@Serializable
data class Overtake(val region: String, val passed: String, val place: Int, val at: Moment)

@Serializable
data class BattleFeed(
    val open: Boolean = false,
    val events: List<FeedEvent> = emptyList(),
    val overtakes: List<Overtake> = emptyList(),
)

// Experience (get_my_xp, get_xp_catalog)

@Serializable
data class UnlockedAchievement(val code: String, @SerialName("unlocked_at") val at: Moment)

@Serializable
data class MyXp(
    val total: Int = 0,
    val league: String = "",
    /** Where the person's league begins. */
    val threshold: Int = 0,
    @SerialName("next_league") val nextLeague: String? = null,
    @SerialName("next_threshold") val nextThreshold: Int? = null,
    val achievements: List<UnlockedAchievement> = emptyList(),
    /** What nobody has congratulated the person on yet, on the site or here; null: an answer without them. */
    @SerialName("unseen_events") val unseen: List<XpEvent>? = null,
) {
    /** The way to the next league, 0…1; whole in the highest one. */
    val progress: Float
        get() {
            val next = nextThreshold ?: return 1f
            if (next <= threshold) return 1f
            return ((total - threshold).toFloat() / (next - threshold)).coerceIn(0f, 1f)
        }

    /** What is left to the next league. */
    val left: Int? get() = nextThreshold?.let { maxOf(0, it - total) }
}

@Serializable
data class XpEvent(
    val id: Long,
    /** league_up, league_down, achievement_unlocked and others (XpEventKind in src/lib/xp.ts). */
    val kind: String = "",
)

@Serializable
data class League(val code: String, val threshold: Int = 0, val names: Names = Names())

@Serializable
data class Achievement(
    val code: String,
    val rarity: String = "common",
    val names: Names = Names(),
    val descriptions: Names = Names(),
    @SerialName("share_texts") val shareTexts: Names? = null,
)

/** What gives experience. [kind]: "earn" is counted by itself, "claim" after a moderator. */
@Serializable
data class XpRule(
    val code: String,
    val amount: Int = 0,
    val kind: String = "",
    @Serializable(RuleParams::class) val params: Map<String, String> = emptyMap(),
) {
    fun number(name: String): Int? = params[name]?.toDoubleOrNull()?.toInt()

    fun numbers(name: String): List<Int> = params[name]?.split(" / ")?.mapNotNull { it.toDoubleOrNull()?.toInt() }.orEmpty()
}

/** The numbers of a rule as words for its text; a list becomes «3 / 5 / 7». */
object RuleParams : JsonTransformingSerializer<Map<String, String>>(MapOfTexts) {
    override fun transformDeserialize(element: JsonElement): JsonElement = when (element) {
        is JsonObject -> JsonObject(element.mapNotNull { (name, value) -> word(value)?.let { name to JsonPrimitive(it) } }.toMap())
        else -> JsonObject(emptyMap())
    }

    private fun word(value: JsonElement): String? = when (value) {
        is JsonPrimitive -> value.contentOrNull
        is JsonArray -> value.mapNotNull(::word).joinToString(" / ")
        else -> null
    }
}

private val MapOfTexts: KSerializer<Map<String, String>> =
    MapSerializer(String.serializer(), String.serializer())

@Serializable
data class XpCatalog(
    val leagues: List<League> = emptyList(),
    val achievements: List<Achievement> = emptyList(),
    val rules: List<XpRule> = emptyList(),
) {
    fun leagueName(code: String?, language: String): String =
        leagues.firstOrNull { it.code == code }?.names?.text(language)?.ifEmpty { null } ?: code.orEmpty()
}
