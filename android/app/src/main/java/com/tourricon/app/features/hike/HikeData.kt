package com.tourricon.app.features.hike

import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.features.tours.TourPage
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.decodeFromJsonElement

// What «В походе» keeps on the phone. Every kind is kept as JSON of these
// classes (HikeStore), and most of it comes from the database in this shape.

/** The clock of the tours: a person abroad sees the hour of the place where they start. */
val BISHKEK: ZoneId = ZoneId.of("Asia/Bishkek")

/** A moment as the database writes it: «2027-07-12T01:30:00+00:00». */
object MomentSerializer : KSerializer<Instant> {
    override val descriptor = PrimitiveSerialDescriptor("Moment", PrimitiveKind.STRING)
    override fun deserialize(decoder: Decoder): Instant = OffsetDateTime.parse(decoder.decodeString()).toInstant()
    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())
}

typealias Moment = @Serializable(MomentSerializer::class) Instant

// The trips

/** A confirmed booking as a ticket: what my_tour_tickets gives (supabase/migrations/20261218150000_cc_wallet_tickets.sql). */
@Serializable
data class Ticket(
    @SerialName("booking_id") val bookingId: String,
    /** The first characters of the booking's id: what is said on the phone. */
    val reference: String = "",
    val date: String,
    val people: Int = 1,
    val tour: Tour = Tour(),
    @SerialName("duration_hours") val hours: Double? = null,
    val meeting: Meeting,
    @SerialName("ends_at") val endsAt: Moment? = null,
    val organizer: Organizer = Organizer(),
) {
    @Serializable
    data class Tour(val slug: String = "", val title: String = "")

    @Serializable
    data class Meeting(
        val place: String? = null,
        @SerialName("time_zone") val zone: String = BISHKEK.id,
        /** Midnight of the trip's date at the meeting point. */
        @SerialName("day_starts_at") val dayStartsAt: Moment,
        /** Null: the organizer gave no hour. */
        @SerialName("starts_at") val startsAt: Moment? = null,
        val lat: Double? = null,
        val lng: Double? = null,
    )

    @Serializable
    data class Organizer(val name: String? = null, val phone: String? = null)
}

/** A booking of the person that is still ahead, with everything the trip needs without a network. */
@Serializable
data class HikeTrip(
    val bookingId: String,
    val date: String,
    val title: String = "",
    val slug: String? = null,
    /** Null: the organizer has not answered yet. */
    val ticket: Ticket? = null,
    /** «Программа и что взять», once the tour's page was read. */
    val days: List<TourPage.Day> = emptyList(),
    val bring: List<String> = emptyList(),
)

/** What the person added to a trip on this phone. It is never sent anywhere. */
@Serializable
data class HikeNote(
    /** The ticked lines: `day:<number>` and `bring:<item>`. */
    val ticks: Set<String> = emptySet(),
    /** The meeting time the guide named, in minutes from midnight in Bishkek. */
    val meeting: Int? = null,
)

/** A request that waits for the organizer's answer: a row of the person's own bookings. */
@Serializable
data class WaitingBooking(
    val id: String,
    @SerialName("desired_date") val date: String,
    @SerialName("tours") val tour: Ticket.Tour? = null,
)

// The articles (docs/hike-guides.md)

/** A block of an article: `{"type": "steps", "items": […]}`. */
@Serializable
data class HikeBlock(val type: String, val text: String = "", val items: List<String> = emptyList()) {
    val isKnown get() = type in TEXT || type in ITEMS

    /** Everything a person can read in it, for the search. */
    val plainText get() = if (type in ITEMS) items.joinToString("\n") else text
}

private val TEXT = setOf("heading", "paragraph", "warning")
private val ITEMS = setOf("steps", "list")

/** A published article, as get_hike_guides gives it. */
@Serializable
data class HikeGuide(
    val id: String,
    /** clothing, gear, safety, health or tips; the site may add more. */
    val category: String = "tips",
    @SerialName("sort_order") val order: Int = 0,
    @SerialName("cover_url") val cover: String? = null,
    val title: String = "",
    val summary: String? = null,
    private val body: List<JsonElement> = emptyList(),
    /** The language of the texts: "ru" when there is no translation. */
    val lang: String = "ru",
    @SerialName("reviewed_by") val reviewedBy: String? = null,
) {
    /** A block of a kind this version does not know is left out, not an error. */
    val blocks: List<HikeBlock> by lazy {
        body.mapNotNull { runCatching { BackendJson.decodeFromJsonElement<HikeBlock>(it) }.getOrNull() }
            .filter { it.isKnown }
    }
}

@Serializable
data class HikeGuides(
    /** Passed back as `p_since` next time, exactly as it came. */
    val version: String,
    /** What changed after `p_since`; everything when it was null. */
    val guides: List<HikeGuide>,
    /** The ids of every article published now. */
    val ids: List<String>,
)

/** What the phone remembers about its copy of the articles. */
@Serializable
data class GuidesState(
    /** The language the kept articles were asked in. */
    val language: String? = null,
    val version: String? = null,
    /** The last answer of any kind, and the last answer to a request for everything. */
    val syncedAt: Moment? = null,
    val fullAt: Moment? = null,
    /** The server has no such function yet: the list says «скоро». */
    val missing: Boolean = false,
)

/** Today's weather in Bishkek from the site (docs/weather.md). */
@Serializable
data class HikeWeather(
    val temp: Double,
    val min: Double,
    val max: Double,
    val kind: String = "",
    /** When the phone heard it. */
    val at: Moment? = null,
)

fun day(iso: String): LocalDate = LocalDate.parse(iso.take(10))
