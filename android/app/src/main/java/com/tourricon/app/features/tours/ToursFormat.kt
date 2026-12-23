package com.tourricon.app.features.tours

import java.text.NumberFormat
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale
import kotlin.math.abs

/** A counted thing: three Russian forms, two English ones and the Kyrgyz one, which does not change (UNITS on the site). */
enum class CountUnit(val ru: List<String>, val en: List<String>, val ky: String) {
    TOUR(listOf("тур", "тура", "туров"), listOf("tour", "tours"), "тур"),
    DAY(listOf("день", "дня", "дней"), listOf("day", "days"), "күн"),
    HOUR(listOf("час", "часа", "часов"), listOf("hour", "hours"), "саат"),
    SEAT(listOf("место", "места", "мест"), listOf("seat", "seats"), "орун"),
}

/** Numbers, durations and dates the way the site writes them in its three languages (src/i18n/index.ts). */
class ToursFormat(val language: String) {
    /** Kyrgyz writes numbers the Russian way. */
    private val locale = if (language == "en") Locale.US else Locale.forLanguageTag("ru-RU")

    /** 18500 → «18 500» / "18,500". */
    fun number(value: Number): String =
        NumberFormat.getNumberInstance(locale).apply { maximumFractionDigits = 0 }.format(value)

    /** 4.5 → «4,5» / "4.5". */
    fun rating(value: Double): String = NumberFormat.getNumberInstance(locale).apply {
        minimumFractionDigits = 1
        maximumFractionDigits = 2
    }.format(value)

    fun word(n: Int, unit: CountUnit): String = when (language) {
        "ky" -> unit.ky
        "en" -> unit.en[form(n).coerceAtMost(1)]
        else -> unit.ru[form(n)]
    }

    /** Which form of a word stands with the number: 0 — один тур, 1 — два тура, 2 — пять туров and every other number's. */
    fun form(n: Int): Int {
        if (language != "ru") return if (n == 1) 0 else 2
        val tens = abs(n) % 100
        return when (abs(n) % 10) {
            1 if tens != 11 -> 0
            in 2..4 if tens !in 12..14 -> 1
            else -> 2
        }
    }

    /** «3 тура» / "3 tours". The space does not break. */
    fun count(n: Int, unit: CountUnit): String = "${number(n)}\u00A0${word(n, unit)}"

    /** 72 → «3 дня», 9 → «9 часов». */
    fun duration(hours: Int): String =
        if (hours >= 24 && hours % 24 == 0) count(hours / 24, CountUnit.DAY) else count(hours, CountUnit.HOUR)

    /** «сб, 12 июля» / "Sat, July 12" / «12-июль, ишемби». */
    fun departure(iso: String): String {
        val date = day(iso) ?: return iso
        return when (language) {
            "ky" -> "${date.dayOfMonth}-${KY_MONTHS[date.monthValue - 1]}, ${KY_DAYS.getValue(date.dayOfWeek)}"
            "en" -> pattern("EEE, MMMM d").format(date)
            else -> pattern("EEE, d MMMM").format(date)
        }
    }

    /** «понедельник, 12 июля 2027» / "Monday, July 12, 2027" / «2027-ж., 12-июль, дүйшөмбү». */
    fun full(date: LocalDate): String = when (language) {
        "ky" -> "${long(date)}, ${KY_DAYS.getValue(date.dayOfWeek)}"
        else -> "${pattern("EEEE").format(date)}, ${long(date)}"
    }

    /** «18 декабря, 14:05» by the phone's clock. */
    fun moment(moment: Instant): String {
        val at = moment.atZone(ZoneId.systemDefault())
        return "${dayAndMonth(at.toLocalDate())}, ${pattern("HH:mm").format(at)}"
    }

    /** «14:05» by the phone's clock. */
    fun clock(moment: Instant): String = pattern("HH:mm").format(moment.atZone(ZoneId.systemDefault()))

    /** «12.10.2025» / "Oct 12, 2025": a day of another year in a narrow place. */
    fun numbers(date: LocalDate): String = pattern(if (language == "en") "MMM d, yyyy" else "dd.MM.yyyy").format(date)

    /** «18 декабря» / "December 18" / «18-декабрь». */
    fun dayAndMonth(date: LocalDate): String = when (language) {
        "ky" -> "${date.dayOfMonth}-${KY_MONTHS[date.monthValue - 1]}"
        "en" -> pattern("MMMM d").format(date)
        else -> pattern("d MMMM").format(date)
    }

    /** «18 дек» / "Dec 18" / «18-дек». */
    fun shortDay(date: LocalDate): String = when (language) {
        "ky" -> "${date.dayOfMonth}-${KY_MONTHS[date.monthValue - 1].take(3)}"
        "en" -> pattern("MMM d").format(date)
        else -> pattern("d MMM").format(date).removeSuffix(".")
    }

    /** «пт» / "Fri" / «жума». */
    fun weekday(date: LocalDate): String =
        if (language == "ky") KY_SHORT_DAYS.getValue(date.dayOfWeek) else pattern("EEE").format(date)

    /** «12 октября 2026» / "October 12, 2026" / «2026-ж., 12-октябрь». */
    fun long(date: LocalDate): String = when (language) {
        "ky" -> "${date.year}-ж., ${date.dayOfMonth}-${KY_MONTHS[date.monthValue - 1]}"
        "en" -> pattern("MMMM d, yyyy").format(date)
        else -> pattern("d MMMM yyyy").format(date)
    }

    /** The same for «2026-10-12» and for a moment, «2026-10-05T08:12:44+00:00». */
    fun long(iso: String): String = day(iso)?.let(::long) ?: iso

    private fun pattern(text: String) = DateTimeFormatter.ofPattern(text, locale)

    companion object {
        /** The day of «2026-07-12» wherever the phone is, or of a moment by the phone's clock. */
        fun day(iso: String): LocalDate? = try {
            if (iso.length > 10) {
                OffsetDateTime.parse(iso.replace(' ', 'T')).atZoneSameInstant(ZoneId.systemDefault()).toLocalDate()
            } else {
                LocalDate.parse(iso)
            }
        } catch (_: DateTimeParseException) {
            null
        }

        private val KY_MONTHS = listOf(
            "январь", "февраль", "март", "апрель", "май", "июнь",
            "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь",
        )
        private val KY_DAYS = DayOfWeek.entries.zip(
            listOf("дүйшөмбү", "шейшемби", "шаршемби", "бейшемби", "жума", "ишемби", "жекшемби"),
        ).toMap()
        private val KY_SHORT_DAYS = DayOfWeek.entries.zip(
            listOf("дүй", "шейш", "шарш", "бейш", "жума", "ишм", "жек"),
        ).toMap()
    }
}
