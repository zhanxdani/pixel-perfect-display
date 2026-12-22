package com.tourricon.app.features.chats

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import kotlinx.coroutines.launch

/** One open conversation: what the server last answered, or what the phone kept. */
class ConversationModel(val key: ChatKey, private val chats: ChatsSection) : ViewModel() {
    enum class Problem { OFFLINE, NOT_FOUND, GENERIC }

    var thread by mutableStateOf<ChatThread?>(null)
        private set

    /** Set while there is nothing to show at all. */
    var problem by mutableStateOf<Problem?>(null)
        private set

    /** The conversation on the screen is the phone's copy: the server did not answer. */
    var isStale by mutableStateOf(false)
        private set
    var safety by mutableStateOf<SafetyState?>(null)
        private set

    /** Messages that were sent and still stand in the queue for a moment. */
    var delivered by mutableStateOf<Set<String>>(emptySet())
        private set

    private var account: String? = null

    /** The newest message of the other side the server was told is read. */
    private var markedRead: String? = null

    /** What was sent while the server was being asked: its answer may not have it. */
    private val sentMeanwhile = mutableListOf<ChatMessage>()

    init {
        viewModelScope.launch {
            chats.sent.collect { sent ->
                if (sent.chat != key) return@collect
                delivered = delivered + sent.pendingId
                val message = sent.message ?: return@collect
                sentMeanwhile += message
                thread = thread?.with(listOf(message))
            }
        }
    }

    /** The screen opened, or the account changed: the phone's copy comes first, the server right after it. */
    suspend fun open(user: String?) {
        if (user == account) return
        account = user
        thread = null
        problem = null
        isStale = false
        safety = null
        markedRead = null
        if (user == null) return
        val kept = chats.kept(key, user)
        if (account != user || kept == null || thread != null) return
        thread = kept
        isStale = true
    }

    /** Reads the conversation again. True: the server answered, even with a no. */
    suspend fun refresh(): Boolean {
        val owner = account ?: return true
        sentMeanwhile.clear()
        val answer = quietly { chats.api.thread(key) }
        if (account != owner) return true
        val fresh = answer.getOrElse { error ->
            if (error.isOffline) {
                isStale = thread != null
                if (thread == null) problem = Problem.OFFLINE
                return false
            }
            val gone = (error as? DatabaseError)?.word == "chat_not_found"
            if (gone) {
                thread = null
                chats.drop(key)
            }
            if (thread == null) problem = if (gone) Problem.NOT_FOUND else Problem.GENERIC
            return true
        }.with(sentMeanwhile)
        thread = fresh
        isStale = false
        problem = null
        chats.keep(key, fresh, owner)
        markRead(fresh)
        return true
    }

    private fun ChatThread.with(sent: List<ChatMessage>): ChatThread {
        val new = sent.filter { message -> messages.none { it.id == message.id } }
        return if (new.isEmpty()) this else copy(messages = messages + new)
    }

    /** On opening and on every new message of the other side, as the site does. */
    private suspend fun markRead(thread: ChatThread) {
        val newest = thread.lastIncoming ?: return
        if (newest == markedRead) return
        quietly { chats.api.markRead(key) }.onSuccess {
            markedRead = newest
            chats.countSoon()
        }
    }

    /**
     * Whether I may write and report; read again after a refusal, which may
     * have started a pause. A database without this step has no limits, as on
     * the site.
     */
    suspend fun loadSafety() {
        quietly { chats.api.safety() }.onSuccess { safety = it }
    }
}
