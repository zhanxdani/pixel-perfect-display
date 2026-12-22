package com.tourricon.app.features.battle

import android.content.Context
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.tourricon.app.R
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.rememberFormat
import java.time.Instant

/** The words of «Батл» for the codes of the database. A code this version does not know gets null. */
@StringRes
fun regionName(code: String?): Int? = when (code) {
    "batken" -> R.string.battle_region_batken
    "bishkek" -> R.string.battle_region_bishkek
    "chui" -> R.string.battle_region_chui
    "issyk_kul" -> R.string.battle_region_issyk_kul
    "jalal_abad" -> R.string.battle_region_jalal_abad
    "naryn" -> R.string.battle_region_naryn
    "osh" -> R.string.battle_region_osh
    "osh_city" -> R.string.battle_region_osh_city
    "talas" -> R.string.battle_region_talas
    else -> null
}

/** A region where there is little room. */
@StringRes
fun regionShort(code: String?): Int? = when (code) {
    "batken" -> R.string.battle_region_short_batken
    "bishkek" -> R.string.battle_region_short_bishkek
    "chui" -> R.string.battle_region_short_chui
    "issyk_kul" -> R.string.battle_region_short_issyk_kul
    "jalal_abad" -> R.string.battle_region_short_jalal_abad
    "naryn" -> R.string.battle_region_short_naryn
    "osh" -> R.string.battle_region_short_osh
    "osh_city" -> R.string.battle_region_short_osh_city
    "talas" -> R.string.battle_region_short_talas
    else -> null
}

@StringRes
fun ruleText(code: String): Int? = when (code) {
    "claim_3000" -> R.string.battle_xp_rule_claim_3000
    "claim_4000" -> R.string.battle_xp_rule_claim_4000
    "claim_5000" -> R.string.battle_xp_rule_claim_5000
    "claim_base" -> R.string.battle_xp_rule_claim_base
    "claim_multiday" -> R.string.battle_xp_rule_claim_multiday
    "claim_winter" -> R.string.battle_xp_rule_claim_winter
    "contest_entry" -> R.string.battle_xp_rule_contest_entry
    "contest_winner" -> R.string.battle_xp_rule_contest_winner
    "friend_trip" -> R.string.battle_xp_rule_friend_trip
    "group_trip" -> R.string.battle_xp_rule_group_trip
    "new_region" -> R.string.battle_xp_rule_new_region
    "review" -> R.string.battle_xp_rule_review
    "tour_altitude" -> R.string.battle_xp_rule_tour_altitude
    "tour_completed" -> R.string.battle_xp_rule_tour_completed
    "tour_multiday" -> R.string.battle_xp_rule_tour_multiday
    else -> null
}

@StringRes
private fun errorText(code: String?): Int? = when (code) {
    "app_other_account" -> R.string.battle_error_app_other_account
    "app_photo_upload" -> R.string.battle_error_app_photo_upload
    "app_send_failed" -> R.string.battle_error_app_send_failed
    "signedOut" -> R.string.battle_error_signedOut
    "xp_claim_account_unverified" -> R.string.battle_error_xp_claim_account_unverified
    "xp_claim_account_young" -> R.string.battle_error_xp_claim_account_young
    "xp_claim_date_invalid" -> R.string.battle_error_xp_claim_date_invalid
    "xp_claim_info_not_requested" -> R.string.battle_error_xp_claim_info_not_requested
    "xp_claim_not_winter" -> R.string.battle_error_xp_claim_not_winter
    "xp_claim_place_repeat" -> R.string.battle_error_xp_claim_place_repeat
    "xp_claims_banned" -> R.string.battle_error_xp_claims_banned
    "xp_claims_off" -> R.string.battle_error_xp_claims_off
    "xp_claims_pending_limit" -> R.string.battle_error_xp_claims_pending_limit
    "xp_claims_week_limit" -> R.string.battle_error_xp_claims_week_limit
    "xp_photo_duplicate" -> R.string.battle_error_xp_photo_duplicate
    "xp_photo_invalid" -> R.string.battle_error_xp_photo_invalid
    "xp_photos_count" -> R.string.battle_error_xp_photos_count
    else -> null
}

/** The refusals the database itself words well, in Russian: these are for a phone in another language. */
@StringRes
private fun errorTranslation(code: String?): Int? = when (code) {
    "account_blocked" -> R.string.battle_error_account_blocked
    "auth_required" -> R.string.battle_error_auth_required
    "battle_already_joined" -> R.string.battle_error_battle_already_joined
    "battle_banned" -> R.string.battle_error_battle_banned
    "battle_city_too_long" -> R.string.battle_error_battle_city_too_long
    "battle_closed" -> R.string.battle_error_battle_closed
    "battle_nick_required" -> R.string.battle_error_battle_nick_required
    "battle_not_joined" -> R.string.battle_error_battle_not_joined
    "battle_region_change_limit" -> R.string.battle_error_battle_region_change_limit
    "battle_region_invalid" -> R.string.battle_error_battle_region_invalid
    "contest_account_too_new" -> R.string.battle_error_contest_account_too_new
    "contest_adult_required" -> R.string.battle_error_contest_adult_required
    "contest_banned" -> R.string.battle_error_contest_banned
    "contest_comment_edit_too_late" -> R.string.battle_error_contest_comment_edit_too_late
    "contest_comment_not_found" -> R.string.battle_error_contest_comment_not_found
    "contest_comments_disabled" -> R.string.battle_error_contest_comments_disabled
    "contest_consent_required" -> R.string.battle_error_contest_consent_required
    "contest_entry_limit" -> R.string.battle_error_contest_entry_limit
    "contest_entry_not_editable" -> R.string.battle_error_contest_entry_not_editable
    "contest_entry_not_found" -> R.string.battle_error_contest_entry_not_found
    "contest_instagram_required" -> R.string.battle_error_contest_instagram_required
    "contest_invalid_text" -> R.string.battle_error_contest_invalid_text
    "contest_like_limit" -> R.string.battle_error_contest_like_limit
    "contest_location_invalid" -> R.string.battle_error_contest_location_invalid
    "contest_not_accepting" -> R.string.battle_error_contest_not_accepting
    "contest_not_found" -> R.string.battle_error_contest_not_found
    "contest_own_entry" -> R.string.battle_error_contest_own_entry
    "contest_photo_invalid" -> R.string.battle_error_contest_photo_invalid
    "contest_photo_too_small" -> R.string.battle_error_contest_photo_too_small
    "contest_post_invalid" -> R.string.battle_error_contest_post_invalid
    "contest_post_required" -> R.string.battle_error_contest_post_required
    "contest_rate_limited" -> R.string.battle_error_contest_rate_limited
    "contest_report_duplicate" -> R.string.battle_error_contest_report_duplicate
    "contest_report_invalid" -> R.string.battle_error_contest_report_invalid
    "contest_report_not_found" -> R.string.battle_error_contest_report_not_found
    "contest_voting_closed" -> R.string.battle_error_contest_voting_closed
    "email_not_confirmed" -> R.string.battle_error_email_not_confirmed
    "instagram_invalid" -> R.string.battle_error_instagram_invalid
    "instagram_taken" -> R.string.battle_error_instagram_taken
    else -> null
}

@Composable
@ReadOnlyComposable
fun regionTitle(code: String?): String = regionName(code)?.let { stringResource(it) } ?: code.orEmpty()

@Composable
@ReadOnlyComposable
fun regionShortTitle(code: String?): String = regionShort(code)?.let { stringResource(it) } ?: code.orEmpty()

/** The words for a request that failed: the app's own for a code it knows, the server's for the rest. */
fun Context.battleError(error: Throwable): String = when {
    error.isOffline -> getString(R.string.battle_error_offline)
    error is DatabaseError -> battleError(error.message.orEmpty())
    else -> getString(R.string.battle_error_generic)
}

/** The same for what the queue keeps of a refusal: «xp_claims_off: Заявки закрыты». */
fun Context.battleError(message: String): String {
    val code = message.substringBefore(':', "")
    val words = message.substringAfter(':').trim()
    val own = errorText(code) ?: if (AppConfig.language(this) == "ru") null else errorTranslation(code)
    own?.let { return getString(it) }
    // A word without a code is not written for people: «permission denied for …».
    return words.takeIf { CODE.matches(code) && it.isNotEmpty() } ?: getString(R.string.battle_error_generic)
}

@Composable
@ReadOnlyComposable
fun battleErrorText(error: Throwable): String = LocalContext.current.battleError(error)

private val CODE = Regex("[a-z0-9_]+")

/** «1 250 XP» */
@Composable
@ReadOnlyComposable
fun xpText(amount: Int, format: ToursFormat): String = stringResource(R.string.battle_xp_amount, format.number(amount))

// The contests

@Composable
@ReadOnlyComposable
fun contestStatus(code: String): String = stringResource(
    when (code) {
        "accepting" -> R.string.battle_contest_status_accepting
        "voting" -> R.string.battle_contest_status_voting
        "judging" -> R.string.battle_contest_status_judging
        "finished" -> R.string.battle_contest_status_finished
        "cancelled" -> R.string.battle_contest_status_cancelled
        "draft" -> R.string.battle_contest_status_draft
        else -> R.string.battle_contest_status_announced
    },
)

/** «Приём работ до 12 января»: the nearest date of a contest. */
@Composable
fun contestLine(contest: ContestCard): String? {
    val day = contest.nearest ?: return null
    return stringResource(
        when (contest.status) {
            "announced" -> R.string.battle_contest_line_opens
            "accepting" -> R.string.battle_contest_line_acceptingUntil
            "voting" -> R.string.battle_contest_line_votingUntil
            "judging" -> R.string.battle_contest_line_resultsBy
            else -> R.string.battle_contest_line_finished
        },
        rememberFormat().long(day),
    )
}

/** Why a photo cannot be sent; a reason this version does not know is said by its code. */
@StringRes
fun submitReason(code: String): Int? = when (code) {
    "account_blocked" -> R.string.battle_contest_reason_account_blocked
    "auth_required" -> R.string.battle_contest_reason_auth_required
    "contest_banned" -> R.string.battle_contest_reason_contest_banned
    "contest_entry_limit" -> R.string.battle_contest_reason_contest_entry_limit
    "contest_instagram_required" -> R.string.battle_contest_reason_contest_instagram_required
    "contest_not_accepting" -> R.string.battle_contest_reason_contest_not_accepting
    "email_not_confirmed" -> R.string.battle_contest_reason_email_not_confirmed
    else -> null
}

/** «5 мин назад» */
@Composable
@ReadOnlyComposable
fun agoText(at: Instant, now: Instant): String {
    val ago = BattleRules.ago(at, now)
    return when (ago.unit) {
        BattleRules.Ago.Unit.NOW -> stringResource(R.string.battle_live_justNow)
        BattleRules.Ago.Unit.MINUTES -> stringResource(R.string.battle_live_minAgo, ago.count.toString())
        BattleRules.Ago.Unit.HOURS -> stringResource(R.string.battle_live_hourAgo, ago.count.toString())
        BattleRules.Ago.Unit.DAYS -> stringResource(R.string.battle_live_dayAgo, ago.count.toString())
    }
}
