package com.tourricon.app.features.battle

import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.offline.Outbox
import com.tourricon.app.core.offline.OutboxFile
import com.tourricon.app.core.offline.OutboxItem
import com.tourricon.app.core.offline.OutboxOperation
import com.tourricon.app.core.offline.OutboxRejected
import java.io.IOException
import java.time.Instant
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** What can be done with a refused hike. */
enum class Refusal {
    /** The hike itself does not fit the rules: sent again, it gets the same answer. */
    FINAL,

    /**
     * A limit, a pause of the check-ins, a break on the server: later the same hike may be taken. So is a place that
     * is counted already: the hike that took it may only wait for its check, and be refused there.
     */
    FOR_NOW,

    /** It was made in another account: it goes by itself when that person signs in. */
    OTHER_ACCOUNT;

    companion object {
        /** The twin of ClaimRefusal on the iPhone (ClaimQueue.swift). */
        private val FINAL_CODES = setOf(
            "invalid_data", "xp_claim_date_invalid", "xp_claim_not_winter",
            "xp_photos_count", "xp_photo_duplicate", "xp_photo_invalid", "app_unreadable",
        )

        /** [message]: «code: text», as the queue keeps it. */
        fun of(message: String): Refusal = when (message.substringBefore(':').trim()) {
            "app_other_account" -> OTHER_ACCOUNT
            in FINAL_CODES -> FINAL
            else -> FOR_NOW
        }
    }
}

/** A hike that waits in the phone, or was refused. */
data class PendingClaim(
    val id: String,
    /** Null: another version of the app wrote it. */
    val draft: ClaimDraft?,
    val at: Instant,
    /** The server refused it: its message, «code: text». */
    val refusal: String?,
) {
    /** What can be done with the refusal; null: it waits. */
    val afterRefusal: Refusal? get() = refusal?.let(Refusal::of)

    companion object {
        fun of(item: OutboxItem) = PendingClaim(
            item.id,
            runCatching { BackendJson.decodeFromString<ClaimDraft>(item.payload) }.getOrNull(),
            Instant.ofEpochMilli(item.createdAt),
            item.lastError.orEmpty().takeIf { item.failedAt != null },
        )
    }
}

/** The database's side of the claims. */
class ClaimApi(private val backend: Backend) {
    suspend fun places(): List<HikePlace> =
        backend.select("locations", "select" to "id,name_ru,name_en,names", "order" to "name_ru")

    suspend fun mine(): List<MyClaim> = backend.rpc<List<MyClaim>?>("my_xp_claims").orEmpty()

    /** The answer to the moderator's question: text only, photos are added on the site. */
    suspend fun answer(claim: String, text: String) = backend.rpc<Unit>("add_xp_claim_info") {
        put("p_claim", claim)
        put("p_text", text)
        putJsonArray("p_photos") {}
    }

    suspend fun upload(path: String, jpeg: ByteArray) = backend.upload(BUCKET, path, jpeg)
    suspend fun remove(path: String) = backend.removeFiles(BUCKET, listOf(path))
    suspend fun photoUrl(path: String) = backend.signedUrl(BUCKET, path)

    /** Every argument is sent, null included: the function has no defaults. */
    suspend fun submit(draft: ClaimDraft, photo: String) = backend.rpc<Unit>("submit_xp_claim") {
        val form = draft.form
        put("p_kind", form.kind.code)
        put("p_location_id", form.placeId)
        put("p_place_text", form.place.trim().takeIf { form.placeId == null })
        put("p_region_code", form.region.takeIf { form.placeId == null })
        put("p_hike_date", form.date)
        put("p_altitude", form.altitude.toIntOrNull())
        put("p_days", form.days.toIntOrNull())
        put("p_description", form.text.trim())
        putJsonArray("p_photos") {
            addJsonObject {
                put("path", photo)
                put("sha256", draft.sha256)
                put("exif", BackendJson.encodeToJsonElement(draft.exif))
            }
        }
    }

    private companion object {
        const val BUCKET = "xp-claim-photos"
    }
}

/**
 * Sending a hike: the photo goes to the closed bucket the site uses, then
 * submit_xp_claim. It always goes through the app's queue: with a network it
 * leaves at once, without one it lies in the phone and leaves by itself, even
 * with the app closed (OutboxWorker).
 */
class ClaimQueue(private val outbox: Outbox, private val api: ClaimApi, private val sessions: SessionStore, scope: CoroutineScope) {
    private val user get() = sessions.session.value?.user?.id

    /**
     * The person's hikes that are still in the phone, newest first. One made in
     * another account waits for its person ([signedIn]) and is not shown: the
     * place and the day are theirs.
     */
    val pending: StateFlow<List<PendingClaim>> = combine(outbox.watch(KIND), sessions.session) { items, session ->
        val user = session?.user?.id ?: return@combine emptyList()
        items.map(PendingClaim::of).filter { it.draft == null || it.draft.author == user }.sortedByDescending { it.at }
    }.stateIn(scope, SharingStarted.Eagerly, emptyList())

    /** Called once, when the app starts; [onSent] comes when the server has taken a hike. */
    fun register(onSent: () -> Unit) = outbox.register(KIND) { operation ->
        send(operation)
        onSent()
    }

    /** Keeps a hike in the phone, with its photo; answers its place in the queue. */
    suspend fun add(draft: ClaimDraft, jpeg: ByteArray): String = outbox.enqueue(KIND, draft, listOf(OutboxFile(PHOTO, jpeg)))

    /** Whether the server has not taken it yet. */
    suspend fun has(id: String): Boolean = outbox.operations(KIND).any { it.id == id }

    suspend fun remove(claim: PendingClaim) = outbox.remove(claim.id)

    suspend fun sendNow() = outbox.retryNow()

    /** The reason of the refusal may have passed: the same hike goes once more. */
    suspend fun sendAgain(claim: PendingClaim) = outbox.tryAgain(claim.id)

    /** Somebody signed in: the hikes they made on this phone before another person did go now. */
    suspend fun signedIn(user: String) {
        val claims = outbox.operations(KIND).map(PendingClaim::of)
        for (claim in claims) {
            if (claim.afterRefusal == Refusal.OTHER_ACCOUNT && claim.draft?.author == user) sendAgain(claim)
        }
        // What was tried with nobody signed in waits for its next try.
        if (claims.any { it.refusal == null }) sendNow()
    }

    private suspend fun send(operation: OutboxOperation) {
        val draft = try {
            operation.decode<ClaimDraft>()
        } catch (_: IllegalArgumentException) {
            throw OutboxRejected("app_unreadable:")
        }
        val user = user ?: throw IOException("nobody is signed in")
        // Another person signed in on this phone: their account must not get this hike.
        if (user != draft.author) throw OutboxRejected("app_other_account:")
        val file = operation.files.firstOrNull { it.name == PHOTO } ?: throw OutboxRejected("xp_photo_invalid:")
        val jpeg = withContext(Dispatchers.IO) { file.takeIf { it.exists() }?.readBytes() } ?: throw OutboxRejected("xp_photo_invalid:")
        // The same path on every try: a repeat finds its own photo instead of making another.
        val path = "$user/${operation.id}-1.jpg"
        trying(operation, "app_photo_upload:") { api.upload(path, jpeg) }
        trying(operation, "app_send_failed:") {
            try {
                api.submit(draft, path)
            } catch (e: DatabaseError) {
                if (e.word == null) throw e
                // The server may have taken this very hike on an earlier try, and
                // the answer was lost: then the repeat is refused whatever for (the
                // place is taken, the limit is reached). Until that is known the
                // refusal is not believed, and the photo is not removed.
                val mine = quietly { api.mine() }.getOrElse {
                    if (it.isOffline || operation.attempt < MAX_ATTEMPTS) throw it
                    throw OutboxRejected(e.message.orEmpty())
                }
                if (mine.any { claim -> claim.photos.any { it.path == path } }) return@trying
                quietly { api.remove(path) }
                throw OutboxRejected(e.message.orEmpty())
            }
        }
    }

    /**
     * A failure that is neither «no network» nor a rule of the database (the
     * storage refused, the server broke) is tried [MAX_ATTEMPTS] times.
     */
    private suspend fun trying(operation: OutboxOperation, giveUp: String, work: suspend () -> Unit) {
        try {
            work()
        } catch (e: CancellationException) {
            throw e
        } catch (e: OutboxRejected) {
            throw e
        } catch (e: Exception) {
            if (e.isOffline || operation.attempt < MAX_ATTEMPTS) throw e
            throw OutboxRejected(giveUp)
        }
    }

    companion object {
        const val KIND = "xp.claim"
        const val MAX_ATTEMPTS = 8
        private const val PHOTO = "photo-1.jpg"
    }
}
