package com.tourricon.app.features.battle

import androidx.annotation.StringRes
import com.tourricon.app.R
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.Moment
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.roundToInt
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// A hike claim for experience (docs/xp-claims.md, src/lib/xpClaims.ts): the
// form with the site's fields and rules. Nothing here touches the network, so
// the rules are tested as they are (ClaimRulesTest).

@Serializable
enum class HikeKind(@param:StringRes val title: Int) {
    @SerialName("peak") PEAK(R.string.battle_claim_kind_peak),
    @SerialName("pass") PASS(R.string.battle_claim_kind_pass),
    @SerialName("lake") LAKE(R.string.battle_claim_kind_lake),
    @SerialName("multiday") MULTIDAY(R.string.battle_claim_kind_multiday),
    @SerialName("tent") TENT(R.string.battle_claim_kind_tent),
    @SerialName("winter") WINTER(R.string.battle_claim_kind_winter);

    val code get() = name.lowercase()

    companion object {
        fun of(code: String) = entries.firstOrNull { it.code == code }
    }
}

object ClaimLimits {
    const val PLACE_MAX = 200
    const val TEXT_MAX = 1000
    val ALTITUDE = 0..8000
    val DAYS = 1..60

    /** The earliest date of a hike: two years back, as on the site. */
    const val MAX_AGE_DAYS = 730L

    /** The longest name of the phone the server keeps. */
    const val CAMERA_MAX = 80
}

/** What the camera screen attached to the photo. */
@Serializable
data class HikeStamp(
    val at: Moment,
    val lat: Double? = null,
    val lng: Double? = null,
    /** The radius of the position, metres. */
    val accuracy: Int? = null,
    /** Metres above sea level. */
    val altitude: Int? = null,
) {
    /** «42.5621, 74.4819» */
    val place: String? get() = if (lat != null && lng != null) "%.4f, %.4f".format(Locale.ROOT, lat, lng) else null
}

/** A place of the site's catalogue (the table `locations`). */
@Serializable
data class HikePlace(
    val id: String,
    @SerialName("name_ru") val nameRu: String,
    @SerialName("name_en") val nameEn: String? = null,
    val names: Names? = null,
) {
    fun name(language: String): String {
        val own = when (language) {
            "en" -> names?.en?.ifBlank { null } ?: nameEn
            "ky" -> names?.ky
            else -> nameRu
        }
        return own?.ifBlank { null } ?: nameRu
    }

    /** A typed name is this place: in the person's language or in Russian. */
    fun isCalled(typed: String, language: String): Boolean {
        val key = key(typed)
        return key.isNotEmpty() && (key(name(language)) == key || key(nameRu) == key)
    }

    companion object {
        private fun key(text: String) = text.trim().lowercase()

        /** What is offered under the field, from the second letter on: the names that begin with it first. */
        fun suggest(places: List<HikePlace>, typed: String, language: String): List<HikePlace> {
            val key = key(typed)
            if (key.length < 2) return emptyList()
            fun has(place: HikePlace) = key in key(place.name(language)) || key in key(place.nameRu)
            fun begins(place: HikePlace) = key(place.name(language)).startsWith(key) || key(place.nameRu).startsWith(key)
            return places.filter(::has).sortedBy { !begins(it) }.take(5)
        }
    }
}

/** How a claim is counted (get_xp_catalog, the rules of the kind "claim"): the estimate works without a network. */
class ClaimXp(rules: List<XpRule>) {
    private val byCode = rules.associateBy { it.code }
    private val tiers = listOf("claim_3000", "claim_4000", "claim_5000").mapNotNull { byCode[it] }
        .mapNotNull { rule -> rule.number("min_altitude")?.let { it to rule.amount } }.sortedByDescending { it.first }

    val winterMonths: Set<Int> = byCode["claim_winter"]?.numbers("months")?.toSet()?.ifEmpty { null } ?: setOf(12, 1, 2)

    /**
     * What a claim earns by default: the same sum as the database's
     * _xp_claim_default_xp and the site's claimDefaultXp. Only an estimate:
     * the moderator decides.
     */
    fun estimate(altitude: Int?, days: Int?, date: LocalDate?): Int {
        var xp = tiers.firstOrNull { (altitude ?: 0) >= it.first }?.second ?: byCode["claim_base"]?.amount ?: 0
        byCode["claim_multiday"]?.let { if ((days ?: 0) >= (it.number("min_days") ?: 3)) xp += it.amount }
        byCode["claim_winter"]?.let { if (date?.monthValue in winterMonths) xp += it.amount }
        return xp
    }
}

/** The form of a claim: the fields of the site's /account/xp/claim. */
@Serializable
data class ClaimForm(
    val kind: HikeKind = HikeKind.PEAK,
    val place: String = "",
    /** Set while the typed place is a place of the catalogue. */
    val placeId: String? = null,
    /** A region of the battle; asked only for a place that is not in the catalogue. */
    val region: String? = null,
    /** «2026-12-17», a day in Bishkek. */
    val date: String = "",
    val altitude: String = "",
    val days: String = "",
    val text: String = "",
    /** «Это правда: маршрут пройден мной…» */
    val truth: Boolean = false,
) {
    enum class Problem(@param:StringRes val text: Int) {
        PLACE(R.string.battle_claim_problem_place),
        PLACE_TOO_LONG(R.string.battle_claim_problem_placeTooLong),
        REGION(R.string.battle_claim_problem_region),
        DATE(R.string.battle_claim_problem_date),
        DATE_RANGE(R.string.battle_claim_problem_dateRange),
        NOT_WINTER(R.string.battle_claim_problem_notWinter),
        ALTITUDE(R.string.battle_claim_problem_altitude),
        DAYS(R.string.battle_claim_problem_days),
        TEXT_TOO_LONG(R.string.battle_claim_problem_textTooLong),
        TRUTH(R.string.battle_claim_problem_truth),
    }

    val day: LocalDate?
        get() = try {
            LocalDate.parse(date)
        } catch (_: DateTimeParseException) {
            null
        }

    /**
     * What is wrong, in the order of the fields; empty: it can be sent. The
     * checks are the ones of submit_xp_claim, so that a claim kept without a
     * network is not refused later for what could be seen now. The limits per
     * week and per place are the server's alone.
     */
    fun problems(now: Instant, winterMonths: Set<Int>): List<Problem> = buildList {
        val typed = place.trim()
        if (typed.isEmpty()) add(Problem.PLACE) else if (typed.length > ClaimLimits.PLACE_MAX) add(Problem.PLACE_TOO_LONG)
        if (placeId == null && region == null) add(Problem.REGION)
        val day = day
        when {
            day == null -> add(Problem.DATE)
            day !in range(now) -> add(Problem.DATE_RANGE)
            kind == HikeKind.WINTER && day.monthValue !in winterMonths -> add(Problem.NOT_WINTER)
        }
        if (altitude.isNotEmpty() && altitude.toIntOrNull() !in ClaimLimits.ALTITUDE) add(Problem.ALTITUDE)
        if (days.isNotEmpty() && days.toIntOrNull() !in ClaimLimits.DAYS) add(Problem.DAYS)
        if (text.trim().length > ClaimLimits.TEXT_MAX) add(Problem.TEXT_TOO_LONG)
        if (!truth) add(Problem.TRUTH)
    }

    companion object {
        /** The days a hike may have. */
        fun range(now: Instant): ClosedRange<LocalDate> {
            val today = now.atZone(BISHKEK).toLocalDate()
            return now.minus(ClaimLimits.MAX_AGE_DAYS, ChronoUnit.DAYS).atZone(BISHKEK).toLocalDate()..today
        }

        /** The day of the photo and the altitude come from the camera; the place stays the person's. */
        fun of(stamp: HikeStamp) = ClaimForm(
            date = stamp.at.atZone(BISHKEK).toLocalDate().toString(),
            altitude = stamp.altitude?.takeIf { it in ClaimLimits.ALTITUDE }?.toString().orEmpty(),
        )

        /** What a field of a number keeps of what was typed. */
        fun digits(text: String, max: Int) = text.filter { it in '0'..'9' }.take(max)
    }
}

/** What the server keeps of a photo for the moderator (_xp_claim_clean_exif). */
@Serializable
data class PhotoExif(val date: String, val lat: Double? = null, val lng: Double? = null, val camera: String) {
    companion object {
        private val TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss", Locale.ROOT)

        /**
         * The server has four fields, so the mark «taken in the app», the
         * accuracy and the altitude go into `camera`, as on the iPhone.
         */
        fun of(stamp: HikeStamp, phone: String) = PhotoExif(
            date = TIME.format(stamp.at.atZone(BISHKEK)),
            lat = stamp.lat,
            lng = stamp.lng,
            camera = buildString {
                append("Tourricon Android, ").append(phone)
                if (stamp.accuracy != null) append(", ±${stamp.accuracy} m")
                if (stamp.altitude != null) append(", alt ${stamp.altitude} m")
            }.take(ClaimLimits.CAMERA_MAX),
        )
    }
}

/** A claim as it waits in the app's queue: what submit_xp_claim takes, and what the screen shows meanwhile. */
@Serializable
data class ClaimDraft(
    /** It is sent only while this person is signed in. */
    val author: String,
    val form: ClaimForm,
    val stamp: HikeStamp,
    /** The fingerprint of the shot as the camera made it. */
    val sha256: String,
    val exif: PhotoExif,
    /** The estimate when it was made; never shown as granted. */
    val estimate: Int = 0,
)

/** One's own claim (my_xp_claims), without the moderator's inner comment. */
@Serializable
data class MyClaim(
    val id: String,
    val kind: String = "",
    @SerialName("location_name") val locationName: String? = null,
    @SerialName("place_text") val placeText: String? = null,
    @SerialName("hike_date") val date: String,
    val altitude: Int? = null,
    /** pending, info_requested, approved, rejected. */
    val status: String = "",
    @SerialName("reason_code") val reason: String? = null,
    @SerialName("xp_awarded") val awarded: Int? = null,
    /** What the moderator asks, and what was answered. */
    @SerialName("info_request") val question: String? = null,
    @SerialName("info_text") val answer: String? = null,
    val photos: List<Photo> = emptyList(),
) {
    @Serializable
    data class Photo(val path: String)

    val place: String get() = locationName ?: placeText.orEmpty()
}

/** Whole metres of what the phone measured. */
fun Double.metres(): Int? = if (isFinite()) roundToInt() else null
