package com.tourricon.app.core.offline

import com.tourricon.app.core.backend.BackendJson
import java.io.File
import java.util.UUID
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** A file that goes with an operation. */
class OutboxFile(val name: String, val data: ByteArray)

/** What a handler gets: the payload it enqueued and where its files are. */
class OutboxOperation(
    val id: String,
    val kind: String,
    val payload: String,
    val files: List<File>,
    val createdAt: Long,
    /** 1 on the first try. */
    val attempt: Int,
) {
    inline fun <reified P> decode(): P = BackendJson.decodeFromString(payload)
}

/**
 * The server refused the operation: it is not retried by itself. The text is
 * kept for the section to show, and the operation with its files stays in the
 * phone until the person removes it or sends it again ([Outbox.tryAgain]).
 */
class OutboxRejected(val reason: String) : Exception(reason)

/**
 * The app's one queue of work to send later: the twin of
 * ios/Tourricon/Core/Offline/Outbox.swift.
 *
 * A section registers how its kind of work is sent, once, when the app starts,
 * and enqueues work whenever the person does something, with or without a
 * network:
 *
 *     outbox.register("xp.claim") { operation ->
 *         val claim = operation.decode<ClaimDraft>()
 *         backend.rpc<Unit>("submit_claim") { … }        // throws → retried later
 *     }
 *     outbox.enqueue("xp.claim", draft, listOf(OutboxFile("photo.jpg", jpeg)))
 *
 * The work is kept on the phone, so it survives a restart. It is sent one
 * operation at a time, oldest first, and work of one kind keeps its order:
 * while an operation waits for its next try, later ones of the same kind wait
 * behind it. A failure is retried with a growing pause (5 s, 10 s, 20 s … up
 * to 15 min) and at once when the network comes back; a handler that throws
 * [OutboxRejected] ends the operation instead. When the app is closed, the
 * system runs the queue as soon as there is a network ([OutboxWorker]).
 *
 * A handler must be safe to run twice: the app can be killed after the server
 * took the work and before the queue heard of it. Send the operation's `id`
 * for the database to tell a repeat.
 */
class Outbox(
    private val dao: OutboxDao,
    private val folder: File,
    private val scope: CoroutineScope,
    private val isOnline: () -> Boolean = { true },
    private val now: () -> Long = System::currentTimeMillis,
    /** False in tests: nothing is sent until [flush] is called. */
    private val sendsByItself: Boolean = true,
    /** Asks the system to run the queue when the app is closed. */
    private val wakeLater: () -> Unit = {},
) {
    private val handlers = mutableMapOf<String, suspend (OutboxOperation) -> Unit>()
    private val sending = Mutex()
    private var timer: Job? = null

    private val pendingCounts = MutableStateFlow<Map<String, Int>>(emptyMap())
    private val rejectedCounts = MutableStateFlow<Map<String, Int>>(emptyMap())

    /** How many operations of each kind wait to be sent. */
    val pending: StateFlow<Map<String, Int>> = pendingCounts.asStateFlow()

    /** How many of each kind the server refused for good. */
    val rejected: StateFlow<Map<String, Int>> = rejectedCounts.asStateFlow()

    // For sections

    /** How work of this kind is sent. Registering starts sending what waits. */
    fun register(kind: String, handler: suspend (OutboxOperation) -> Unit) {
        synchronized(handlers) { handlers[kind] = handler }
        schedule()
    }

    /** Puts work in the queue and tries to send it at once. Returns the operation's id. */
    suspend inline fun <reified P> enqueue(kind: String, payload: P, files: List<OutboxFile> = emptyList()): String =
        put(kind, BackendJson.encodeToString(payload), files)

    @PublishedApi
    internal suspend fun put(kind: String, payload: String, files: List<OutboxFile>): String {
        val id = UUID.randomUUID().toString()
        val place = File(folder, id)
        try {
            withContext(Dispatchers.IO) {
                for (file in files) {
                    require(file.name == File(file.name).name) { "a file name, not a path" }
                    place.mkdirs()
                    File(place, file.name).writeBytes(file.data)
                }
            }
            dao.insert(
                OutboxItem(
                    id = id,
                    kind = kind,
                    payload = payload,
                    fileNames = BackendJson.encodeToString(files.map { it.name }),
                    createdAt = now(),
                    nextAttemptAt = now(),
                ),
            )
        } catch (e: Throwable) {
            place.deleteRecursively()
            throw e
        }
        recount()
        wakeLater()
        schedule()
        return id
    }

    /** The operations of a kind that wait or were refused, oldest first. */
    suspend fun operations(kind: String): List<OutboxItem> = dao.all().filter { it.kind == kind }

    /** The same, told again whenever one of them changes. */
    fun watch(kind: String): Flow<List<OutboxItem>> = dao.watch(kind)

    /** Takes an operation out of the queue: the person cancelled it, or has seen that it was refused. */
    suspend fun remove(id: String) {
        delete(id)
        recount()
    }

    /** What was refused is sent again: the reason has passed, or the person asked. */
    suspend fun tryAgain(id: String) {
        dao.revive(id, now())
        recount()
        wakeLater()
        schedule()
    }

    // Sending

    /** Counts what is left from the last launch and starts sending it. Called once, when the app starts. */
    fun start() {
        scope.launch { recount() }
        schedule()
    }

    /** The network is back, or the person asked: what waits is tried now. */
    suspend fun retryNow() {
        dao.makeDue(now())
        schedule()
    }

    /**
     * Sends everything that is due, in order, and returns when nothing more can
     * be sent now. Safe to call at any time: a second call waits for the first.
     */
    suspend fun flush() {
        sending.withLock {
            while (isOnline()) send(nextDue() ?: break)
        }
        recount()
    }

    /** Whether something is left that this app knows how to send. */
    suspend fun hasWork(): Boolean = dao.waiting().any { handler(it.kind) != null }

    private suspend fun send(item: OutboxItem) {
        val handler = handler(item.kind) ?: return
        val names = BackendJson.decodeFromString<List<String>>(item.fileNames)
        val operation = OutboxOperation(
            id = item.id,
            kind = item.kind,
            payload = item.payload,
            files = names.map { File(File(folder, item.id), it) },
            createdAt = item.createdAt,
            attempt = item.attempts + 1,
        )
        val attempts = item.attempts + 1
        try {
            handler(operation)
            delete(item.id)
        } catch (e: CancellationException) {
            // The system stopped the app's work: not a failure of this one.
            throw e
        } catch (e: OutboxRejected) {
            dao.update(item.copy(attempts = attempts, lastError = e.reason, failedAt = now()))
        } catch (e: Exception) {
            dao.update(
                item.copy(attempts = attempts, lastError = e.toString(), nextAttemptAt = now() + pauseAfter(attempts)),
            )
        }
        recount()
    }

    /** The oldest operation that may be tried now. One that waits for its next try holds back the later ones of its kind. */
    private suspend fun nextDue(): OutboxItem? {
        val moment = now()
        val held = mutableSetOf<String>()
        for (item in dao.waiting()) {
            if (handler(item.kind) == null || item.kind in held) continue
            if (item.nextAttemptAt <= moment) return item
            held += item.kind
        }
        return null
    }

    private fun handler(kind: String) = synchronized(handlers) { handlers[kind] }

    private suspend fun delete(id: String) {
        dao.delete(id)
        withContext(Dispatchers.IO) { File(folder, id).deleteRecursively() }
    }

    private suspend fun recount() {
        val (refused, waiting) = dao.all().partition { it.failedAt != null }
        pendingCounts.value = waiting.groupingBy { it.kind }.eachCount()
        rejectedCounts.value = refused.groupingBy { it.kind }.eachCount()
    }

    /** Sends what is due now and wakes up again when the next pause ends. */
    private fun schedule() {
        if (!sendsByItself) return
        scope.launch {
            flush()
            arm()
        }
    }

    /** The timer is apart from the sending: cancelling it never cancels a request on its way. */
    private suspend fun arm() {
        val next = if (isOnline()) {
            dao.waiting().filter { handler(it.kind) != null }.minOfOrNull { it.nextAttemptAt }
        } else {
            // Without a network the queue waits for Reachability.
            null
        }
        synchronized(this) {
            timer?.cancel()
            timer = next?.let {
                scope.launch {
                    delay(maxOf(1000, it - now()))
                    schedule()
                }
            }
        }
    }

    companion object {
        /** The pause after the try number [attempts], in milliseconds: 5 s, 10 s, 20 s … 15 min. */
        fun pauseAfter(attempts: Int): Long = minOf(900_000L, 5_000L shl minOf(maxOf(0, attempts - 1), 20))
    }
}
