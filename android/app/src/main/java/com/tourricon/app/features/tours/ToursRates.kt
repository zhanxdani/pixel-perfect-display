package com.tourricon.app.features.tours

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.ServerDown
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.backend.send
import kotlin.math.max
import kotlin.math.round
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.Request

/** The currencies the National Bank's rates come in (src/lib/currency.ts). */
enum class Currency(val sign: String) {
    KGS("сом"), USD("$"), EUR("€"), KZT("₸"), RUB("₽"), CNY("¥");

    /** «97 000 ₸», "$29": the sign where the language puts it. */
    fun money(amount: Double, format: ToursFormat): String =
        if (format.language == "en") sign + format.number(amount) else "${format.number(amount)}\u00A0$sign"

    companion object {
        private val EURO = (
            "AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK AD MC ME SM VA XK"
            ).split(' ').toSet()

        /** A country's ISO code → its currency; null — unknown. */
        fun of(country: String?): Currency? {
            val code = country.orEmpty().trim().uppercase()
            if (!Regex("[A-Z]{2}").matches(code) || code == "XX") return null
            return when (code) {
                "KG" -> KGS
                "KZ" -> KZT
                "RU" -> RUB
                "CN" -> CNY
                in EURO -> EUR
                else -> USD
            }
        }

        /** The country's currency, else by the language: dollars in English, som alone otherwise. */
        fun shown(country: String?, language: String): Currency = of(country) ?: if (language == "en") USD else KGS

        /** Rounded so that it does not pretend to be exact. */
        fun approximate(som: Double, somPerUnit: Double): Double {
            val value = som / somPerUnit
            val step = when {
                value < 100 -> 1.0
                value < 1_000 -> 5.0
                value < 10_000 -> 10.0
                value < 100_000 -> 100.0
                else -> 1_000.0
            }
            return max(1.0, round(value / step) * step)
        }
    }
}

/**
 * «≈ 97 000 ₸» beside a price in som, in the currency of the phone's country,
 * by the National Bank's rate of the day (GET /api/rates of the site). Only an
 * estimate: tours are paid in som.
 */
class ToursRates(private val http: OkHttpClient, private val site: String, private val country: () -> String?) {
    @Serializable
    private data class Rates(
        val usd: Double? = null,
        val eur: Double? = null,
        val kzt: Double? = null,
        val rub: Double? = null,
        val cny: Double? = null,
    )

    private var rates by mutableStateOf<Rates?>(null)

    /** Reads the rates once, and only when a currency other than som is shown. */
    suspend fun load(language: String) {
        if (rates != null || Currency.shown(country(), language) == Currency.KGS) return
        quietly {
            val answer = http.send(Request.Builder().url("$site/api/rates").build())
            if (answer.status != 200) throw ServerDown("rates: ${answer.status}")
            runCatching { BackendJson.decodeFromString<Rates>(answer.body) }.getOrNull()
        }.onSuccess { rates = it }
    }

    /** The estimate, or null: som is shown, the rate has not come, or there is no price. */
    fun approximate(som: Double, format: ToursFormat): String? {
        val currency = Currency.shown(country(), format.language)
        val perUnit = when (currency) {
            Currency.KGS -> null
            Currency.USD -> rates?.usd
            Currency.EUR -> rates?.eur
            Currency.KZT -> rates?.kzt
            Currency.RUB -> rates?.rub
            Currency.CNY -> rates?.cny
        }
        if (som <= 0 || perUnit == null || perUnit <= 0) return null
        return "≈ " + currency.money(Currency.approximate(som, perUnit), format)
    }
}
