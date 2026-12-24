package com.tourricon.app.features.chats

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import com.tourricon.app.BuildConfig
import com.tourricon.app.core.Moment
import com.tourricon.app.core.Notifier
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.features.hike.HikeSection
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable

/** Up to where this phone has looked, by the server's clock. Null: it has not looked yet. */
@Serializable
data class NewsMarks(
    val owner: String,
    val chats: Moment? = null,
    val bookings: Moment? = null,
    val bell: Moment? = null,
    val stays: Moment? = null,
) {
    companion object {
        /** What is newer than the mark. The first look is silent: it only finds out where «new» begins. */
        fun <T> fresh(items: List<T>, mark: Instant?, at: (T) -> Instant?): List<T> =
            if (mark == null) emptyList() else items.filter { item -> at(item)?.let { it > mark } == true }

        /** The mark after these items; one that found nothing is still a mark. */
        fun <T> next(items: List<T>, mark: Instant?, at: (T) -> Instant?): Instant =
            (items.mapNotNull(at) + (mark ?: Instant.EPOCH)).max()
    }
}

/**
 * The notifications of the account on this phone (docs/android-app.md,
 * «Уведомления»). They come one of two ways: at once through Google's
 * services, when the phone has them and the server can send; otherwise the
 * phone asks the server by itself every quarter of an hour (NewsWorker).
 */
class PhonePush(
    private val context: Context,
    private val chats: ChatsSection,
    private val sessions: SessionStore,
    private val hike: HikeSection,
    /** Asks Google for the name of this phone; [named] gets it. Null: the build has no key for it. */
    private val askGoogle: (() -> Unit)?,
) {
    private val api = chats.api
    private val prefs = context.getSharedPreferences("push", Context.MODE_PRIVATE)
    private val notifier = Notifier(context)
    private val lock = Mutex()

    /** Switched off for this phone in the app's settings; the account's switches are the same for all its phones. */
    var isOffHere by mutableStateOf(prefs.getBoolean(OFF, false))
        private set

    /** «Сообщить, когда организатор ответит?» was shown: the app asks once. */
    var wasOffered by mutableStateOf(prefs.getBoolean(OFFERED, false))
        private set

    /** The account's switches as the server last gave them. */
    var status by mutableStateOf<PushStatus?>(null)
        private set

    /** Google's services bring the notifications; otherwise they are up to a quarter of an hour late or more. */
    var isInstant by mutableStateOf(prefs.getBoolean(INSTANT, false))
        private set

    private data class Registration(val phone: String, val owner: String, val language: String)

    private var registered: Registration? = null
    private var asked = false
    private var syncedAt: Instant? = null

    private val isWanted get() = notifier.isAllowed && !isOffHere

    fun start() {
        // The one who signs out hears nothing more on this phone.
        sessions.onSignOut(::forget)
        chats.scope.launch {
            sessions.session.map { it?.user?.id }.distinctUntilChanged().collect { user ->
                // Not only while the app is open: it may have been closed right after the sign-out.
                if (user != prefs.getString(OWNER, null)) {
                    notifier.cancelAll(NewsKind.entries.mapTo(mutableSetOf(), ::channel))
                    hike.day.forget()
                    prefs.edit {
                        remove(MARKS)
                        putString(OWNER, user)
                    }
                }
                status = null
                sync()
            }
        }
    }

    /** The app came to the front. */
    fun opened() {
        val last = syncedAt
        if (last != null && Duration.between(last, chats.now()) < Duration.ofMinutes(10)) return
        chats.scope.launch { sync() }
    }

    /**
     * Brings the phone and the server to agree: the phone's permission, its
     * name at Google, the account it belongs to now, the switches. Safe at any
     * time. The failure is why the switches could not be read.
     */
    suspend fun sync(): Throwable? = lock.withLock {
        val owner = chats.user
        if (owner == null) {
            NewsWorker.stop(context)
            return null
        }
        if (isWanted && askGoogle != null && (!asked || phone == null)) {
            asked = true
            askGoogle()
        }
        val name = phone?.takeIf { isWanted && askGoogle != null }
        if (name != null) register(Registration(name, owner, chats.language))
        val failure = quietly { api.pushStatus(name) }.onSuccess {
            if (it != null) take(it)
            instant(name != null && it?.thisDevice == true && it.androidReady)
            syncedAt = chats.now()
        }.onFailure {
            // Without a network nothing is known anew; a refusal means the server cannot send.
            if (!it.isOffline) instant(false)
        }.exceptionOrNull()
        if (isWanted && !isInstant) NewsWorker.schedule(context) else NewsWorker.stop(context)
        return failure
    }

    private suspend fun register(phone: Registration) {
        if (registered == phone) return
        quietly { api.registerPhone(phone.phone, BuildConfig.VERSION_NAME, phone.language) }.onSuccess { registered = phone }
    }

    private fun take(fresh: PushStatus) {
        status = fresh
        // The evening before a trip is the phone's own to say.
        hike.day.remindsEve = NewsKind.TRIPS.isOn(fresh)
    }

    private fun instant(works: Boolean) {
        isInstant = works
        prefs.edit {
            putBoolean(INSTANT, works)
            // What Google brings is not said again if the phone has to ask by itself later.
            if (works) remove(MARKS)
        }
    }

    // The phone's name at Google (a Firebase installation ID)

    private val phone: String? get() = prefs.getString(PHONE, null)

    /** Google gave the name, or a new one: the server gets it. */
    fun named(phone: String) {
        chats.scope.launch {
            prefs.edit { putString(PHONE, phone) }
            sync()
        }
    }

    private suspend fun forget() {
        registered = null
        instant(false)
        phone?.let { name -> quietly { api.forgetPhone(name) } }
    }

    // The person's choices

    fun offered() {
        wasOffered = true
        prefs.edit { putBoolean(OFFERED, true) }
    }

    /** On or off for this phone only. */
    suspend fun turn(on: Boolean): Throwable? {
        isOffHere = !on
        prefs.edit { putBoolean(OFF, !on) }
        if (!on) {
            forget()
            notifier.cancelAll(NewsKind.entries.mapTo(mutableSetOf(), ::channel))
        }
        return sync()
    }

    /** One of the account's switches. */
    suspend fun switch(kind: NewsKind, on: Boolean): Throwable? =
        quietly { api.switchPush(kind.key, on) }.onSuccess { if (it != null) take(it) }.exceptionOrNull()

    /** «Проверить»: the way the real ones come. */
    suspend fun test(): Throwable? {
        if (!isInstant) {
            show(context.testNotice())
            return null
        }
        return quietly { api.testPush() }.onSuccess { chats.startSenders() }.exceptionOrNull()
    }

    // The news

    /** Google's services brought a message; called outside the main thread, maybe with the app closed. */
    fun received(data: Map<String, String>) {
        val notice = Notice.of(data) ?: return
        if (chats.user != null && !isOffHere) show(notice)
        chats.scope.launch {
            chats.arrived()
            if (notice.kind == NewsKind.BOOKINGS) hike.refreshTrips(force = true)
        }
    }

    /**
     * The phone asks by itself. The same things as the server sends to the
     * phones: the messages of bookings' chats, the answers to bookings and to
     * requests for a stay, and of the bell a free seat and the experience. Only the server's clock is
     * compared, so a wrong one on the phone loses nothing.
     */
    suspend fun lookForNews() {
        sync()
        val owner = chats.user ?: return
        if (!isWanted || isInstant) return
        val before = marks()?.takeIf { it.owner == owner } ?: NewsMarks(owner)
        val language = chats.language
        val conversations = quietly { api.bookingChats(language) }.getOrNull()
        val bookings = quietly { api.bookingNews(owner, before.bookings) }.getOrNull()
        val stays = quietly { api.stayNews(language) }.getOrNull()
        val bell = quietly { api.feed(null, language).items }.getOrNull()
        if (chats.user != owner) return
        // What gave no answer keeps its mark: it is said the next time.
        keep(
            NewsMarks(
                owner,
                conversations?.let { rows -> NewsMarks.next(rows, before.chats) { it.lastAt } } ?: before.chats,
                bookings?.let { rows -> NewsMarks.next(rows, before.bookings) { it.at } } ?: before.bookings,
                bell?.let { rows -> NewsMarks.next(rows, before.bell) { it.at } } ?: before.bell,
                stays?.let { rows -> NewsMarks.next(rows, before.stays) { it.at } } ?: before.stays,
            ),
        )
        val answered = NewsMarks.fresh(bookings.orEmpty(), before.bookings) { it.at }
        val notices = answered.map { context.notice(it) } +
            NewsMarks.fresh(stays.orEmpty(), before.stays) { it.at }
                .sortedByDescending { it.at }.filter { it.isAnswer }.map { context.notice(it) } +
            NewsMarks.fresh(conversations.orEmpty(), before.chats) { it.lastAt }
                .filter { it.unread > 0 && it.last?.mine != true }.map { context.notice(it) } +
            NewsMarks.fresh(bell.orEmpty(), before.bell) { it.at }
                .filter { it.readAt == null }.mapNotNull { context.notice(it) }
        // Newest first: of two about one thing only the newer is said.
        notices.distinctBy { it.tag }.filter { isOn(it.kind) }.take(MANY).forEach(::show)
        if (notices.isNotEmpty()) chats.arrived()
        if (answered.isNotEmpty()) hike.refreshTrips(force = true)
    }

    private fun isOn(kind: NewsKind): Boolean {
        val ofExperience = kind == NewsKind.XP || kind == NewsKind.BATTLE
        return kind.isOn(status) && (!ofExperience || status?.xpMaster != false)
    }

    private fun marks(): NewsMarks? =
        prefs.getString(MARKS, null)?.let { runCatching { BackendJson.decodeFromString<NewsMarks>(it) }.getOrNull() }

    private fun keep(marks: NewsMarks) =
        prefs.edit { putString(MARKS, BackendJson.encodeToString(NewsMarks.serializer(), marks)) }

    // On the screen

    private fun channel(kind: NewsKind) = "news.${kind.key}"

    private fun show(notice: Notice) {
        // The conversation the person looks at says it by itself.
        if (notice.chat != null && notice.chat == chats.onScreen) return
        val channel = channel(notice.kind)
        val urgent = notice.kind.isUrgent
        notifier.channel(
            channel, notice.kind.title, notice.kind.text,
            if (urgent) NotificationManagerCompat.IMPORTANCE_HIGH else NotificationManagerCompat.IMPORTANCE_DEFAULT,
        )
        notifier.post(
            notice.tag,
            notifier.notice(channel, notice.title, notice.text, notice.path)
                .setAutoCancel(true)
                .setCategory(if (notice.kind == NewsKind.CHAT) NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_STATUS)
                .setPriority(if (urgent) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT),
        )
    }

    /** The conversation is open: its notice has done its work. */
    fun seen(chat: ChatKey) {
        if (chat.kind == ChatKey.Kind.BOOKING) notifier.cancel(Notice.chatTag(chat.ref))
    }

    private companion object {
        const val OFF = "off"
        const val OFFERED = "offered"
        const val PHONE = "phone"
        const val INSTANT = "instant"
        const val MARKS = "marks"
        const val OWNER = "owner"

        /** After a week without a network the phone does not ring for a minute. */
        const val MANY = 6
    }
}
