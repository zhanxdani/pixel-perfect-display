package com.tourricon.app.features.chats

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

/**
 * The conversations: the team, the chats of bookings, the messages with
 * friends. Each part comes from its own function and fails softly, as on the
 * site: a database without one of the chats simply has no such rows.
 */
class ChatListModel(private val chats: ChatsSection) : ViewModel() {
    /** Null until the server or the phone's copy gave a list. */
    var rows by mutableStateOf<List<ChatRow>?>(null)
        private set
    var isOffline by mutableStateOf(false)
        private set
    private var account: String? = null

    suspend fun open(user: String?) {
        if (user == account) return
        account = user
        rows = null
        isOffline = false
        if (user == null) return
        val kept = chats.keptRows(user)
        if (account == user && rows == null) rows = kept
    }

    /** True: the server answered. */
    suspend fun refresh(): Boolean {
        val owner = account ?: return true
        val language = chats.language
        val (team, friends, bookings) = coroutineScope {
            val team = async { quietly { chats.api.team() } }
            val friends = async { quietly { chats.api.friendChats().mapNotNull(ChatRow::of) } }
            val bookings = async { quietly { chats.api.bookingChats(language).map(ChatRow::of) } }
            Triple(team.await(), friends.await(), bookings.await())
        }
        if (account != owner) return true
        // Without a network the phone's copy stays as it is.
        isOffline = listOf(team, friends, bookings).any { it.exceptionOrNull()?.isOffline == true }
        if (isOffline) return false
        val fresh = ChatRules.ordered(
            // The team's chat is always there for a person who is signed in.
            ChatRow.of(team.getOrDefault(TeamUnread())),
            bookings.getOrDefault(emptyList()) + friends.getOrDefault(emptyList()),
        )
        rows = fresh
        chats.keepRows(fresh, owner)
        return true
    }
}
