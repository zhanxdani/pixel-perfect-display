package com.tourricon.app.core

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.tourricon.app.core.offline.Outbox
import com.tourricon.app.core.offline.OutboxDatabase
import com.tourricon.app.core.offline.OutboxFile
import com.tourricon.app.core.offline.OutboxOperation
import com.tourricon.app.core.offline.OutboxRejected
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The queue of work to send later: the cases of ios/TourriconTests/OutboxTests.swift. Every test calls flush() itself. */
@RunWith(RobolectricTestRunner::class)
class OutboxTest {
    @Serializable
    data class Note(val text: String)

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val files = File(context.filesDir, "outbox")
    private var database = open()
    private var clock = 1_800_000_000_000
    private var online = true

    private fun open() = Room.databaseBuilder(context, OutboxDatabase::class.java, "outbox-test.db").build()

    /** A queue on the same files; a second one is what the app has after a restart. */
    private fun outbox() = Outbox(
        database.outbox(), files, scope = CoroutineScope(Dispatchers.IO),
        isOnline = { online }, now = { clock }, sendsByItself = false,
    )

    @After fun close() = database.close()

    @Test fun workIsSentInOrderAndLeavesTheQueue() = runBlocking {
        val outbox = outbox()
        val sent = mutableListOf<String>()
        outbox.register("note") { sent += it.decode<Note>().text }
        outbox.enqueue("note", Note("one"))
        outbox.enqueue("note", Note("two"))
        assertEquals(mapOf("note" to 2), outbox.pending.value)
        outbox.flush()
        assertEquals(listOf("one", "two"), sent)
        assertTrue(outbox.pending.value.isEmpty())
        assertTrue(outbox.operations("note").isEmpty())
    }

    /** Refused for now (a limit): the person asks again later, and the files are still there. */
    @Test fun aRefusedOperationIsSentAgainWhenAsked() = runBlocking {
        val outbox = outbox()
        var tries = 0
        outbox.register("note") {
            assertEquals(1, it.attempt)
            assertArrayEquals(byteArrayOf(1, 2, 3), it.files.single().readBytes())
            if (++tries == 1) throw OutboxRejected("limit")
        }
        val id = outbox.enqueue("note", Note("x"), listOf(OutboxFile("a.bin", byteArrayOf(1, 2, 3))))
        outbox.flush()
        assertEquals(mapOf("note" to 1), outbox.rejected.value)

        outbox.tryAgain(id)
        assertTrue(outbox.rejected.value.isEmpty())
        assertEquals(mapOf("note" to 1), outbox.pending.value)
        assertNull(outbox.operations("note").single().lastError)
        outbox.flush()
        assertEquals(2, tries)
        assertTrue(outbox.operations("note").isEmpty())
        // Nothing to try: no harm.
        outbox.tryAgain(id)
    }

    @Test fun aFailureIsRetriedWithAGrowingPause() = runBlocking {
        val outbox = outbox()
        var tries = 0
        outbox.register("note") {
            tries++
            assertEquals(tries, it.attempt)
            if (tries < 3) throw IOException()
        }
        outbox.enqueue("note", Note("x"))
        outbox.flush()
        assertEquals(1, tries)
        assertNotNull(outbox.operations("note").single().lastError)
        // Not before the pause is over: 5 seconds after the first failure, 10 after the second.
        for ((pause, expected) in listOf(4_999L to 1, 1L to 2, 9_999L to 2, 1L to 3)) {
            clock += pause
            outbox.flush()
            assertEquals(expected, tries)
        }
        assertTrue(outbox.pending.value.isEmpty())
    }

    @Test fun thePauseGrowsUpToFifteenMinutes() {
        val pauses = listOf(1, 2, 3, 8, 9, 40).map { Outbox.pauseAfter(it) / 1000 }
        assertEquals(listOf<Long>(5, 10, 20, 640, 900, 900), pauses)
    }

    @Test fun nothingIsSentWithoutANetwork() = runBlocking {
        val outbox = outbox()
        var sent = 0
        outbox.register("note") { sent++ }
        online = false
        outbox.enqueue("note", Note("x"))
        outbox.flush()
        assertEquals(0, sent)
        online = true
        outbox.flush()
        assertEquals(1, sent)
    }

    @Test fun retryNowDoesNotWaitForThePause() = runBlocking {
        val outbox = outbox()
        var tries = 0
        outbox.register("note") { if (++tries == 1) throw IOException() }
        outbox.enqueue("note", Note("x"))
        outbox.flush()
        outbox.retryNow()
        outbox.flush()
        assertEquals(2, tries)
    }

    @Test fun aWaitingOperationHoldsBackItsKindOnly() = runBlocking {
        val outbox = outbox()
        val notes = mutableListOf<String>()
        var photos = 0
        outbox.register("note") {
            val text = it.decode<Note>().text
            if (text == "first" && it.attempt == 1) throw IOException()
            notes += text
        }
        outbox.register("photo") { photos++ }
        outbox.enqueue("note", Note("first"))
        outbox.enqueue("note", Note("second"))
        outbox.enqueue("photo", Note("p"))
        outbox.flush()
        assertTrue(notes.isEmpty())
        assertEquals(1, photos)
        clock += 5_000
        outbox.flush()
        assertEquals(listOf("first", "second"), notes)
    }

    @Test fun theQueueSurvivesARestartWithItsFiles() = runBlocking {
        val photo = byteArrayOf(1, 2, 3, 4)
        val id = outbox().enqueue("photo", Note("summit"), listOf(OutboxFile("photo.jpg", photo)))
        database.close()
        database = open()

        val after = outbox()
        var seen: OutboxOperation? = null
        var read: ByteArray? = null
        after.register("photo") {
            seen = it
            read = it.files.single().readBytes()
        }
        assertTrue(after.hasWork())
        after.flush()
        assertEquals(id, seen?.id)
        assertEquals(Note("summit"), seen?.decode<Note>())
        assertArrayEquals(photo, read)
        assertFalse(File(files, id).exists())
        assertFalse(after.hasWork())
    }

    @Test fun aRefusedOperationIsKeptButNotSentAgain() = runBlocking {
        val outbox = outbox()
        var tries = 0
        outbox.register("note") {
            tries++
            throw OutboxRejected("tour is closed")
        }
        val id = outbox.enqueue("note", Note("x"))
        outbox.flush()
        clock += 3_600_000
        outbox.flush()
        assertEquals(1, tries)
        assertTrue(outbox.pending.value.isEmpty())
        assertEquals(mapOf("note" to 1), outbox.rejected.value)
        assertEquals("tour is closed", outbox.operations("note").single().lastError)
        outbox.remove(id)
        assertTrue(outbox.rejected.value.isEmpty())
    }

    @Test fun workWithoutAHandlerWaits() = runBlocking {
        val outbox = outbox()
        outbox.enqueue("later", Note("x"))
        outbox.flush()
        assertEquals(mapOf("later" to 1), outbox.pending.value)
        assertFalse(outbox.hasWork())
        var sent = 0
        outbox.register("later") { sent++ }
        outbox.flush()
        assertEquals(1, sent)
    }

    @Test fun workCutOffByTheSystemIsNotAFailure() = runBlocking {
        val outbox = outbox()
        val started = CompletableDeferred<Unit>()
        outbox.register("note") {
            started.complete(Unit)
            CompletableDeferred<Unit>().await()
        }
        outbox.enqueue("note", Note("x"))
        val run = async { outbox.flush() }
        started.await()
        run.cancelAndJoin()
        assertEquals(0, outbox.operations("note").single().attempts)
        var sent = 0
        outbox.register("note") { sent++ }
        outbox.flush()
        assertEquals(1, sent)
    }

    @Test fun aFileNameIsNotAPath() = runBlocking {
        val outbox = outbox()
        val refused = runCatching { outbox.enqueue("photo", Note("x"), listOf(OutboxFile("../x", byteArrayOf(1)))) }
        assertTrue(refused.isFailure)
        assertTrue(outbox.operations("photo").isEmpty())
    }
}
