package com.tourricon.app.features.battle

import com.tourricon.app.core.BISHKEK
import java.time.Duration
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/** What the app decides about the battle by itself; everything else is the database's answer. */
object BattleRules {
    /** The regions in the order the site shows them (BATTLE_REGIONS in src/lib/battle.ts). */
    val REGIONS = listOf("bishkek", "osh_city", "chui", "issyk_kul", "naryn", "talas", "jalal_abad", "osh", "batken")

    /** The longest name of a town in «Выход на батл». */
    const val CITY_MAX = 60

    /**
     * Whole days to the end of a season, 0 on its last one; null: it is over.
     * The same count as on the site (timeLeft in src/lib/battle.ts) and in the
     * iPhone app (BattleDates.daysLeft).
     */
    fun daysLeft(end: Instant, now: Instant): Int? =
        if (end.isAfter(now)) ChronoUnit.DAYS.between(now, end).toInt() else null

    /**
     * Whether hikes are taken from this person: the flag `xp_claims`
     * (src/lib/siteFlags.ts) is on, off, or only for the staff. No answer: closed.
     */
    fun claims(flags: JsonObject?): Audience = when (val flag: JsonElement? = flags?.get("xp_claims")) {
        is JsonPrimitive -> if (flag.booleanOrNull == true) Audience.ALL else Audience.NOBODY
        is JsonObject -> when ((flag["audience"] as? JsonPrimitive)?.contentOrNull) {
            // The database itself counts the share of «percent».
            "all", "percent" -> Audience.ALL
            "staff" -> Audience.STAFF
            else -> Audience.NOBODY
        }
        else -> Audience.NOBODY
    }

    enum class Audience { ALL, STAFF, NOBODY }

    /** Is [current] higher than the league this phone saw last. */
    fun isPromotion(seen: String?, current: String, leagues: List<League>): Boolean {
        fun start(code: String?) = leagues.firstOrNull { it.code == code }?.threshold
        val before = start(seen) ?: return false
        val after = start(current) ?: return false
        return after > before
    }

    /** The earned ones first; inside each half the order is the catalogue's. */
    fun sorted(all: List<Achievement>, earned: Set<String>): List<Achievement> = all.sortedBy { it.code !in earned }

    /** How long ago something was, for the live feed. */
    fun ago(at: Instant, now: Instant): Ago {
        val passed = Duration.between(at, now)
        return when {
            passed.toMinutes() < 1 -> Ago(Ago.Unit.NOW, 0)
            passed.toHours() < 1 -> Ago(Ago.Unit.MINUTES, passed.toMinutes().toInt())
            passed.toDays() < 1 -> Ago(Ago.Unit.HOURS, passed.toHours().toInt())
            else -> Ago(Ago.Unit.DAYS, passed.toDays().toInt())
        }
    }

    data class Ago(val unit: Unit, val count: Int) {
        enum class Unit { NOW, MINUTES, HOURS, DAYS }
    }
}
