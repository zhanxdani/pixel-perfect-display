package com.tourricon.app.features.chats

import com.tourricon.app.R
import com.tourricon.app.core.PollPlan
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.features.tours.ToursFormat
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.time.Duration.Companion.seconds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What «Чаты» decide by themselves: the cases of ios/TourriconTests for the same rules. */
class ChatsRulesTest {
    private val noon = Instant.parse("2027-07-10T06:00:00Z")

    private fun refusal(message: String, attempt: Int = 1) = ChatRules.refusal(DatabaseError(400, "P0001", message, null, null), attempt)
    private fun message(id: String, at: String, mine: Boolean = false) = ChatMessage(id, mine, id, Instant.parse(at))

    @Test fun aMessageIsMeasuredAsTheDatabaseMeasuresIt() {
        assertNull(ChatRules.cleaned("  \n "))
        assertEquals("да", ChatRules.cleaned("  да\n"))
        // An emoji is one character of the 2000.
        assertEquals("🏔".repeat(2000), ChatRules.cleaned("🏔".repeat(2000)))
        assertNull(ChatRules.cleaned("🏔".repeat(2001)))
        assertTrue(ChatRules.isTooLong("a".repeat(2001)))
    }

    @Test fun onlyARuleOfTheDatabaseEndsAMessage() {
        assertEquals("chat_closed", refusal("chat_closed: Заявка закрыта"))
        // The limit passes, and so does a lost network.
        assertNull(refusal("chat_rate_limited: Слишком много", attempt = 9))
        assertNull(ChatRules.refusal(IOException(), attempt = 9))
        // An answer without a word is tried five times.
        assertNull(refusal("", attempt = 4))
        assertEquals("generic", refusal("", attempt = 5))
    }

    @Test fun theTeamComesFirstThenTheNewest() {
        fun row(name: String, at: String?) = ChatRow(ChatKey.with(name), name, lastAt = at?.let(Instant::parse))
        val rows = ChatRules.ordered(
            ChatRow(ChatKey.TEAM),
            listOf(row("empty", null), row("older", "2027-07-01T00:00:00Z"), row("newer", "2027-07-02T00:00:00Z")),
        )
        assertEquals(listOf("team", "newer", "older", "empty"), rows.map { it.key.ref })
    }

    @Test fun aRiskyMessageGetsTwoWarningsAtMost() {
        assertEquals(
            listOf(R.string.chats_safety_warn_code, R.string.chats_safety_warn_payBooking),
            SafetyRules.warnings(listOf("away", "money", "card", "code"), ChatKey.Kind.BOOKING),
        )
        assertEquals(listOf(R.string.chats_safety_warn_payFriend), SafetyRules.warnings(listOf("money"), ChatKey.Kind.FRIEND))
        assertTrue(SafetyRules.warnings(listOf("money", "code"), ChatKey.Kind.TEAM).isEmpty())
        assertTrue(SafetyRules.warnings(listOf("something-new"), ChatKey.Kind.FRIEND).isEmpty())
    }

    @Test fun aRefusalIsSaidInWords() {
        assertEquals(
            listOf(R.string.chats_safety_blocked_fraud, R.string.chats_safety_blockedNote),
            SafetyRules.sendError("blocked:fraud", ChatKey.Kind.FRIEND),
        )
        assertEquals(listOf(R.string.chats_safety_blocked_mass), SafetyRules.sendError("blocked:mass", ChatKey.Kind.FRIEND))
        assertEquals(listOf(R.string.chats_error_notFound_booking), SafetyRules.sendError("chat_not_found", ChatKey.Kind.BOOKING))
        assertEquals(listOf(R.string.chats_error_generic), SafetyRules.sendError("a_new_word", ChatKey.Kind.TEAM))
    }

    @Test fun aPauseOfTheAccountStopsWriting() {
        assertNull(SafetyRules.notice(null, noon))
        assertNull(SafetyRules.notice(SafetyState(mutedUntil = noon), noon))
        val muted = SafetyRules.notice(SafetyState(mutedUntil = noon.plusSeconds(60)), noon)
        assertEquals(R.string.chats_safety_muted to true, muted?.text to muted?.stopsSending)
        val warned = SafetyRules.notice(SafetyState(warnedAt = noon), noon)
        assertEquals(R.string.chats_safety_warned to false, warned?.text to warned?.stopsSending)
    }

    @Test fun aConversationIsReadFromTheBottom() {
        val thread = ChatThread(
            otherReadAt = Instant.parse("2027-07-10T05:00:00Z"),
            messages = listOf(
                // Past midnight in Bishkek: another day than in London.
                message("a", "2027-07-09T17:00:00Z"),
                message("b", "2027-07-09T19:00:00Z", mine = true),
                message("c", "2027-07-10T03:00:00Z"),
            ),
        )
        val waiting = PendingMessage("p", ChatDraft(ChatKey.TEAM, "d", "u"), noon, null)
        assertEquals(
            listOf("pending:p", "c", "read", "b", "day:2027-07-10", "a", "day:2027-07-09"),
            ThreadLine.of(thread, listOf(waiting), ZoneId.of("Asia/Bishkek")).map { it.id },
        )
        // Not read yet: nothing is said about it.
        val unread = thread.copy(otherReadAt = Instant.parse("2027-07-09T18:00:00Z"))
        assertFalse(ThreadLine.of(unread, emptyList()).contains(ThreadLine.Read))
    }

    @Test fun theListSaysWhenInAWord() {
        val format = ToursFormat("ru")
        val zone = ZoneId.systemDefault()
        fun at(day: String, hour: Int) = LocalDate.parse(day).atTime(hour, 5).atZone(zone).toInstant()
        val now = at("2027-07-10", 12)
        fun time(day: String) = format.rowTime(at(day, 9), now, "вчера")
        assertEquals("09:05", time("2027-07-10"))
        assertEquals("вчера", time("2027-07-09"))
        assertEquals("вс", time("2027-07-04"))
        assertEquals("3 июл", time("2027-07-03").removeSuffix("я").removeSuffix("."))
        assertEquals("31.12.2026", time("2026-12-31"))
    }

    @Test fun aQuestionWithoutAnAnswerIsAskedLessOften() {
        assertEquals(5.seconds, PollPlan.CONVERSATION.pause(0))
        assertEquals(20.seconds, PollPlan.CONVERSATION.pause(2))
        assertEquals(60.seconds, PollPlan.CONVERSATION.pause(40))
        assertEquals(60.seconds, PollPlan.COUNTERS.pause(0))
    }

    @Test fun theFirstLookAtTheNewsIsSilent() {
        val items = listOf(noon, noon.plusSeconds(5))
        assertTrue(NewsMarks.fresh(items, null) { it }.isEmpty())
        assertEquals(listOf(noon.plusSeconds(5)), NewsMarks.fresh(items, noon) { it })
        assertEquals(noon.plusSeconds(5), NewsMarks.next(items, noon) { it })
        // An empty answer is a beginning too: the first message after it is news.
        assertEquals(Instant.EPOCH, NewsMarks.next(emptyList<Instant>(), null) { it })
        assertEquals(noon, NewsMarks.next(emptyList<Instant>(), noon) { it })
    }

    @Test fun theDatabasesAnswersAreRead() {
        val chat = BackendJson.decodeFromString<BookingChat>(
            """{"role":"tourist","open":false,"blocked":true,"other":{"name":"Ала-Тоо Трек","avatar":null},"other_read_at":null,
              "messages":[{"id":"1","mine":false,"body":"Да","created_at":"2027-07-10T06:00:00.123456+00:00","flags":["link"],"new":1}]}""",
        )
        val thread = ChatThread.of(chat)
        assertEquals(ChatClosed.BLOCKED, thread.closed)
        assertEquals("1", thread.lastIncoming)
        assertEquals(SendAnswer.Blocked("fraud"), SendAnswer.of(BackendJson.parseToJsonElement("""{"blocked":"fraud"}""")))
        // Someone without a nickname has no conversation to open.
        assertNull(ChatRow.of(FriendChatItem(ChatPerson(name = "Азамат"))))
    }
}
