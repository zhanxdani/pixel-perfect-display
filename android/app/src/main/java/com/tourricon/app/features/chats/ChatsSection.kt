package com.tourricon.app.features.chats

import android.content.Context
import androidx.room.Room
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.offline.Kept
import com.tourricon.app.core.offline.Outbox
import java.time.Instant
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/** What the screens of «Чаты» share: the conversations kept on the phone, the messages on their way, the unread. */
class ChatsSection(
    private val context: Context,
    backend: Backend,
    private val sessions: SessionStore,
    outbox: Outbox,
    val scope: CoroutineScope,
    val now: () -> Instant,
) {
    val api = ChatsApi(backend)
    val messages = ChatOutbox(outbox, api, sessions, scope)
    private val dao = Room.databaseBuilder(context, ChatsDatabase::class.java, "chats.db").build().chats()

    val user: String? get() = sessions.session.value?.user?.id
    val language: String get() = AppConfig.language(context)

    private val sentMessages = MutableSharedFlow<SentMessage>(extraBufferCapacity = 16)
    val sent: SharedFlow<SentMessage> = sentMessages.asSharedFlow()

    private val changed = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** Something of the chats changed outside the screen that shows it: it asks the server again. */
    val changes: SharedFlow<Unit> = changed.asSharedFlow()

    private val counted = MutableStateFlow(Unread())
    val unread: StateFlow<Unread> = counted.asStateFlow()

    /** The conversation the person looks at now. */
    @Volatile var onScreen: ChatKey? = null

    fun start() {
        messages.register { message ->
            sentMessages.emit(message)
            changed.tryEmit(Unit)
            startSenders()
        }
        scope.launch {
            sessions.session.map { it?.user?.id }.distinctUntilChanged().collect { user ->
                counted.value = Unread()
                dao.forgetOthers(user.orEmpty())
                messages.forgetOthers(user)
            }
        }
    }

    /** A notification came: the screens and the counters look again. */
    fun arrived() {
        changed.tryEmit(Unit)
        countSoon()
    }

    /** The other side hears of it at once and not at the next round of the scheduler; the Telegram one runs at most once in ten seconds for everybody. */
    fun startSenders() {
        scope.launch {
            quietly { api.startSender(TELEGRAM) }
            quietly { api.startSender("push-notify") }
            delay(12.seconds)
            quietly { api.startSender(TELEGRAM) }
        }
    }

    // The unread

    private var soon: Job? = null

    /** A moment later, so that several changes in a row ask once. */
    fun countSoon() {
        soon?.cancel()
        soon = scope.launch {
            delay(600.milliseconds)
            count()
        }
    }

    /** The bell was read on this phone: its part of the number goes at once. */
    fun bellRead() {
        counted.value = counted.value.copy(bell = 0)
    }

    /** Asks how much is unread. Each count fails softly, as on the site. False: there was no answer at all. */
    suspend fun count(): Boolean {
        val owner = user ?: return true
        val answers = coroutineScope {
            listOf(
                async { quietly { api.bellUnread() } },
                async { quietly { api.bookingUnread() } },
                async { quietly { api.friendUnread() } },
                async { quietly { api.team().unread } },
            ).awaitAll()
        }
        if (answers.all { it.isFailure }) return false
        val counts = answers.map { it.getOrDefault(0) }
        if (user == owner) counted.value = Unread(messages = counts.drop(1).sum(), bell = counts.first())
        return true
    }

    // The phone's copy

    suspend fun kept(key: ChatKey, owner: String): ChatThread? = dao.one(THREAD, key.id, owner)?.read<ChatThread>()

    suspend fun keep(key: ChatKey, thread: ChatThread, owner: String) = keep(Kept.of(THREAD, key.id, owner, thread))

    /** There is no such conversation any more. */
    suspend fun drop(key: ChatKey) = dao.drop(THREAD, key.id)

    suspend fun keptRows(owner: String): List<ChatRow>? = dao.one(LIST, LIST, owner)?.read<List<ChatRow>>()

    suspend fun keepRows(rows: List<ChatRow>, owner: String) = keep(Kept.of(LIST, LIST, owner, rows))

    /** Nothing is written after the person signed out. */
    private suspend fun keep(row: Kept) {
        if (row.owner == user) dao.put(row)
    }

    private companion object {
        const val THREAD = "thread"
        const val LIST = "list"
        const val TELEGRAM = "telegram-notify"
    }
}
