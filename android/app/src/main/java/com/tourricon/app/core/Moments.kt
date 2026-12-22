package com.tourricon.app.core

import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

/** The clock of the tours: a person abroad sees the hour of the place where they start. */
val BISHKEK: ZoneId = ZoneId.of("Asia/Bishkek")

/** A moment as the database writes it: «2027-07-12T01:30:00+00:00». */
object MomentSerializer : KSerializer<Instant> {
    override val descriptor = PrimitiveSerialDescriptor("Moment", PrimitiveKind.STRING)
    override fun deserialize(decoder: Decoder): Instant = OffsetDateTime.parse(decoder.decodeString()).toInstant()
    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())
}

typealias Moment = @Serializable(MomentSerializer::class) Instant
