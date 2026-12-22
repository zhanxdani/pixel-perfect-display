package com.tourricon.app.features.chats

import androidx.annotation.StringRes
import com.tourricon.app.R
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.isOffline
import java.time.Instant

/** How messages are sent and conversations are listed. */
object ChatRules {
    /** The longest message the database takes (CHAT_MAX on the site). */
    const val LONGEST = 2000
    private const val TRIES = 5

    /** What is kept in the queue about a refusal of the filter: «blocked:fraud». */
    const val BLOCKED = "blocked:"
    const val OTHER_ACCOUNT = "other_account"
    private const val GENERIC = "generic"

    /** The text as the database would keep it; null: it cannot be sent. */
    fun cleaned(text: String): String? = text.trim().takeIf { it.isNotEmpty() && !isTooLong(it) }

    /** The database counts whole characters: an emoji is one. */
    fun isTooLong(text: String): Boolean = text.trim().let { it.codePointCount(0, it.length) > LONGEST }

    /**
     * Why a message will never be sent, or null when it is tried again. A
     * refusal with a word is a rule of the database and will repeat, except
     * the rate limit, which passes. An answer without a word (a server error,
     * a session that ended) is tried a few times and then given up on, so that
     * it does not hold the messages behind it for ever.
     */
    fun refusal(error: Throwable, attempt: Int): String? {
        val word = (error as? DatabaseError)?.word
        return when {
            error.isOffline || word == "chat_rate_limited" -> null
            word != null -> word
            else -> GENERIC.takeIf { attempt >= TRIES }
        }
    }

    /** The team first, as on the site, then the newest; a conversation without messages comes last. */
    fun ordered(team: ChatRow, others: List<ChatRow>): List<ChatRow> =
        listOf(team) + others.sortedWith(compareByDescending<ChatRow, Instant?>(nullsFirst()) { it.lastAt }.thenBy { it.key.id })
}

/** What limits my writing now. [until]: the last day of the pause, when it has one. */
data class SafetyNotice(@param:StringRes val text: Int, val until: Instant? = null, val stopsSending: Boolean = true)

/**
 * The safety of the chats (docs/chat-safety.md) as the site has it
 * (src/lib/chatSafety.ts, src/lib/chatReports.ts). The rules live in the
 * database; this only chooses the words.
 */
object SafetyRules {
    val REASONS = listOf(
        "fraud" to R.string.chats_report_reason_fraud,
        "drugs" to R.string.chats_report_reason_drugs,
        "harassment" to R.string.chats_report_reason_harassment,
        "spam" to R.string.chats_report_reason_spam,
        "offensive" to R.string.chats_report_reason_offensive,
        "other" to R.string.chats_report_reason_other,
    )

    /**
     * The warnings under a risky message of the other side: two at most, the
     * gravest first. A booking's organizer is paid directly, while between
     * friends a request for money is how a stolen account works. The team's
     * chat gets none.
     */
    fun warnings(flags: List<String>, kind: ChatKey.Kind): List<Int> {
        if (kind == ChatKey.Kind.TEAM) return emptyList()
        val pay = if (kind == ChatKey.Kind.BOOKING) R.string.chats_safety_warn_payBooking else R.string.chats_safety_warn_payFriend
        return listOf(
            "code" to R.string.chats_safety_warn_code,
            "staff" to R.string.chats_safety_warn_staff,
            "crypto" to R.string.chats_safety_warn_crypto,
            "card" to pay,
            "money" to pay,
            "link" to R.string.chats_safety_warn_link,
            "away" to R.string.chats_safety_warn_away,
        ).filter { it.first in flags }.map { it.second }.distinct().take(2)
    }

    /** The line over a conversation. */
    @StringRes
    fun line(kind: ChatKey.Kind): Int = when (kind) {
        ChatKey.Kind.BOOKING -> R.string.chats_safety_line_booking
        ChatKey.Kind.FRIEND -> R.string.chats_safety_line_friend
        ChatKey.Kind.TEAM -> R.string.chats_team_line
    }

    @StringRes
    fun closed(reason: ChatClosed): Int = when (reason) {
        ChatClosed.BOOKING -> R.string.chats_closed_booking
        ChatClosed.BLOCKED -> R.string.chats_closed_blocked
        ChatClosed.NOT_FRIENDS -> R.string.chats_closed_notFriends
    }

    /** Why a message was not sent, one sentence after another. [code]: what the queue kept about it. */
    fun sendError(code: String, kind: ChatKey.Kind): List<Int> {
        if (code.startsWith(ChatRules.BLOCKED)) {
            val reason = when (code.removePrefix(ChatRules.BLOCKED)) {
                "mass" -> return listOf(R.string.chats_safety_blocked_mass)
                "drugs" -> R.string.chats_safety_blocked_drugs
                "sex" -> R.string.chats_safety_blocked_sex
                "weapons" -> R.string.chats_safety_blocked_weapons
                "fraud" -> R.string.chats_safety_blocked_fraud
                else -> R.string.chats_safety_blocked_other
            }
            return listOf(reason, R.string.chats_safety_blockedNote)
        }
        return listOf(
            when (code) {
                "chat_restricted" -> R.string.chats_safety_restrictedError
                "chat_new_account_limit" -> R.string.chats_safety_newAccount
                "chat_closed" -> R.string.chats_closed_booking
                "chat_user_blocked" -> R.string.chats_closed_blocked
                "chat_not_friends" -> R.string.chats_error_notFriends
                "chat_invalid_text" -> R.string.chats_error_invalidText
                "chat_rate_limited" -> R.string.chats_error_rateLimited
                "chat_not_found" -> notFound(kind)
                ChatRules.OTHER_ACCOUNT -> R.string.chats_error_otherAccount
                else -> R.string.chats_error_generic
            },
        )
    }

    @StringRes
    fun notFound(kind: ChatKey.Kind): Int =
        if (kind == ChatKey.Kind.BOOKING) R.string.chats_error_notFound_booking else R.string.chats_error_notFound

    /** The words for a refused report (chatReportErrorMessage on the site); «notYet» names a date. */
    @StringRes
    fun reportError(error: Throwable): Int = when ((error as? DatabaseError)?.word) {
        "chat_reports_not_yet" -> R.string.chats_report_error_notYet
        "chat_report_duplicate", "duplicate" -> R.string.chats_report_error_duplicate
        "chat_report_empty" -> R.string.chats_report_error_empty
        "chat_report_limit" -> R.string.chats_report_error_limit
        "report_comment_required", "comment_required" -> R.string.chats_report_error_commentRequired
        "chat_not_found" -> R.string.chats_report_error_notFound
        else -> if (error.isOffline) R.string.chats_error_offline else R.string.chats_report_error_generic
    }

    fun notice(state: SafetyState?, now: Instant): SafetyNotice? = when {
        state == null -> null
        state.mutedUntil != null && state.mutedUntil > now ->
            if (state.mutedAuto) SafetyNotice(R.string.chats_safety_mutedAuto) else SafetyNotice(R.string.chats_safety_muted, state.mutedUntil)
        state.warnedAt != null -> SafetyNotice(R.string.chats_safety_warned, stopsSending = false)
        else -> null
    }
}
