package com.tourricon.app.app

import android.app.Application
import android.content.Context
import androidx.room.Room
import androidx.work.Configuration
import com.tourricon.app.BuildConfig
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.AuthApi
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.GoogleSignIn
import com.tourricon.app.core.backend.KeystoreVault
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.SessionVault
import com.tourricon.app.core.backend.SignInGate
import com.tourricon.app.core.backend.backendHttp
import com.tourricon.app.core.design.AppearanceStore
import com.tourricon.app.core.offline.Outbox
import com.tourricon.app.core.offline.OutboxDatabase
import com.tourricon.app.core.offline.OutboxWorker
import com.tourricon.app.core.offline.Reachability
import com.tourricon.app.features.battle.BattleSection
import com.tourricon.app.features.chats.ChatsSection
import com.tourricon.app.features.chats.GoogleMessages
import com.tourricon.app.features.chats.PhonePush
import com.tourricon.app.features.hike.HikeSection
import com.tourricon.app.features.passport.PassportSection
import com.tourricon.app.features.tours.ToursSection
import com.tourricon.app.features.updates.Updates
import com.tourricon.app.features.widgets.HomeWidgets
import com.tourricon.app.features.widgets.setShortcuts
import java.io.File
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

/**
 * Tourricon for Android (docs/android-native-plan.md): five tabs of the app's
 * own screens. A screen that is not written in Kotlin yet is the site's page
 * inside the app (WebScreen), with the same account signed in.
 */
class TourriconApplication : Application(), Configuration.Provider {
    lateinit var graph: AppGraph
        private set

    /** The phone's queue of work is made when it is first asked for, so the order at the start does not matter. */
    override val workManagerConfiguration = Configuration.Builder().build()

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph(this)
        graph.start()
        setShortcuts(this)
    }
}

/** The app's shared parts, one of each. Made once per process: the queue also runs without a screen. */
class AppGraph(
    context: Context,
    vault: SessionVault = KeystoreVault(context),
    supabaseUrl: String = AppConfig.SUPABASE_URL,
    site: String = AppConfig.SITE,
    updatesAddress: String = BuildConfig.UPDATES,
    now: () -> Instant = Instant::now,
) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val http = backendHttp()

    val sessions = SessionStore(AuthApi(http, supabaseUrl, AppConfig.SUPABASE_KEY), vault, scope)
    val backend = Backend(http, supabaseUrl, AppConfig.SUPABASE_KEY, sessions)
    val google = GoogleSignIn()
    val gate = SignInGate(sessions)
    val appearance = AppearanceStore(context)
    val network = Reachability(context)
    val outbox = Outbox(
        dao = Room.databaseBuilder(context, OutboxDatabase::class.java, "outbox.db").build().outbox(),
        folder = File(context.filesDir, "outbox"),
        scope = scope,
        isOnline = { network.isOnline.value },
        wakeLater = { OutboxWorker.schedule(context) },
    )
    val tours = ToursSection(context, http, site, backend, scope)
    val hike = HikeSection(context, http, site, backend, sessions, tours.api, scope, now)
    val chats = ChatsSection(context, backend, sessions, outbox, scope, now)
    val battle = BattleSection(context, backend, sessions, outbox, scope, now)
    val passport = PassportSection(context, backend, sessions, scope, now)
    val widgets = HomeWidgets(context, sessions, hike, battle, scope, now)
    val updates = Updates(context, http, updatesAddress, scope, now)
    val push = PhonePush(context, chats, sessions, hike, GoogleMessages.start(context))

    /** Sections register their work here, before the queue starts. */
    fun start() {
        chats.start()
        battle.start()
        passport.start()
        outbox.start()
        hike.start()
        push.start()
        widgets.start()
        scope.launch { network.isOnline.drop(1).collect { online -> if (online) outbox.retryNow() } }
    }

    /** The phone began, or stopped, to let the app show notifications. */
    fun notificationsChanged() {
        scope.launch { hike.showDay() }
        scope.launch { push.sync() }
    }
}
