package com.tourricon.app.features.tours

import android.content.Context
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.ui.res.stringResource
import com.tourricon.app.R
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.design.Tone

/** A text of the site with its {placeholders} filled in: `words(R.string.catalog_found, "count" to 3)`. */
@Composable
@ReadOnlyComposable
fun words(@StringRes id: Int, vararg values: Pair<String, Any>): String = filled(stringResource(id), values)

/** The same outside a screen: a notification. */
fun Context.words(@StringRes id: Int, vararg values: Pair<String, Any>): String = filled(getString(id), values)

private fun filled(text: String, values: Array<out Pair<String, Any>>) =
    values.fold(text) { filled, (name, value) -> filled.replace("{$name}", value.toString()) }

@Composable
fun rememberFormat(): ToursFormat {
    val language = stringResource(R.string.language)
    return remember(language) { ToursFormat(language) }
}

/** «2 500 сом», or «Бесплатно» for a tour without a price. */
@Composable
fun priceText(som: Double, format: ToursFormat): String =
    if (som <= 0) stringResource(R.string.catalog_free) else words(R.string.catalog_from, "price" to format.number(som))

@StringRes
fun formatName(format: String): Int =
    if (format == CatalogTour.INDIVIDUAL) R.string.catalog_individual else R.string.catalog_group

@StringRes
fun difficultyName(difficulty: String): Int = when (difficulty) {
    "hard" -> R.string.tourPage_difficulty_hard
    "medium" -> R.string.tourPage_difficulty_medium
    else -> R.string.tourPage_difficulty_easy
}

/** The name of a language, or null for one the site does not know. */
@StringRes
fun languageName(language: String?): Int? = when (language) {
    "ru" -> R.string.langNames_ru
    "en" -> R.string.langNames_en
    "ky" -> R.string.langNames_ky
    else -> null
}

/** The statuses of a booking, in the order the filter shows them. */
val BookingStatuses = listOf("new", "accepted", "completed", "rejected", "cancelled")

@StringRes
fun statusName(status: String): Int = when (status) {
    "accepted" -> R.string.booking_status_accepted
    "completed" -> R.string.booking_status_completed
    "rejected" -> R.string.booking_status_rejected
    "cancelled" -> R.string.booking_status_cancelled
    else -> R.string.booking_status_new
}

fun statusTone(status: String): Tone = when (status) {
    "new" -> Tone.WARNING
    "accepted" -> Tone.GOOD
    "completed" -> Tone.ACCENT
    "rejected" -> Tone.BAD
    else -> Tone.NEUTRAL
}

/** The words for a request that got no answer, or one the texts do not know. */
@StringRes
fun commonError(error: Throwable): Int = if (error.isOffline) R.string.error_offline else R.string.error_generic

/** The words for a refused booking request (bookingErrorMessage on the site). */
@StringRes
fun bookingError(error: Throwable): Int = (error as? DatabaseError)?.codes?.firstNotNullOfOrNull {
    when (it) {
        "blocked" -> R.string.booking_errors_blocked
        "custom_date_off" -> R.string.booking_errors_custom_date_off
        "departure_closed" -> R.string.booking_errors_departure_closed
        "departure_full" -> R.string.booking_errors_departure_full
        "departure_not_enough_seats" -> R.string.booking_errors_departure_not_enough_seats
        "departure_unavailable" -> R.string.booking_errors_departure_unavailable
        "duplicate" -> R.string.booking_errors_duplicate
        "email_not_confirmed" -> R.string.booking_errors_email_not_confirmed
        "invalid_date" -> R.string.booking_errors_invalid_date
        "invalid_email" -> R.string.booking_errors_invalid_email
        "invalid_name" -> R.string.booking_errors_invalid_name
        "invalid_participants" -> R.string.booking_errors_invalid_participants
        "invalid_phone" -> R.string.booking_errors_invalid_phone
        "own_tour" -> R.string.booking_errors_own_tour
        "tour_unavailable" -> R.string.booking_errors_tour_unavailable
        else -> null
    }
} ?: commonError(error)

/** The words for a refused change of a booking's status. */
@StringRes
fun statusError(error: Throwable): Int = (error as? DatabaseError)?.codes?.firstNotNullOfOrNull {
    when (it) {
        "reason_required" -> R.string.booking_statusErrors_reason_required
        "reason_too_long" -> R.string.booking_statusErrors_reason_too_long
        "too_early" -> R.string.booking_statusErrors_too_early
        "transition_not_allowed" -> R.string.booking_statusErrors_transition_not_allowed
        else -> null
    }
} ?: commonError(error)
