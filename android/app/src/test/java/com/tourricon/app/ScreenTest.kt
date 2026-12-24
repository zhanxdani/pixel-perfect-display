package com.tourricon.app

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onLast
import androidx.core.graphics.createBitmap
import androidx.lifecycle.SavedStateHandle
import androidx.work.testing.WorkManagerTestInitHelper
import com.github.takahirom.roborazzi.captureRoboImage
import com.tourricon.app.app.AppGraph
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Navigator
import com.tourricon.app.app.RootView
import com.tourricon.app.core.MemoryVault
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.backend.SessionUser
import com.tourricon.app.core.design.AppTheme
import com.tourricon.app.core.design.Appearance
import com.tourricon.app.core.design.isDark
import java.nio.ByteBuffer
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowNetworkCapabilities

/** The app on a phone without a phone: its screens over a server that answers what the test says. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "ru-w412dp-h892dp-xxhdpi")
abstract class ScreenTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    protected val server = MockWebServer()
    protected val navigator = Navigator(SavedStateHandle())

    protected val address by lazy { server.url("/").toString().trimEnd('/') }

    /** The answers by path; the rest is 204. */
    protected val answers = ConcurrentHashMap<String, MockResponse>()

    /** What was sent, by path: the last body. */
    protected val sent = ConcurrentHashMap<String, String>()

    protected fun answer(path: String, json: String, code: Int = 200) {
        answers[path] = MockResponse(code = code, body = json)
    }

    @Before fun start() {
        // Robolectric's graphics look their classes up on the first use, and fail to on a photo's thread.
        createBitmap(1, 1).copyPixelsToBuffer(ByteBuffer.allocate(4))
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.url.encodedPath
                sent[path] = request.body?.utf8().orEmpty()
                return answers[path] ?: MockResponse(code = 204)
            }
        }
        server.start()
        network(true)
        // The application here is not the app's own: nothing starts the phone's queue of work but this.
        WorkManagerTestInitHelper.initializeTestWorkManager(compose.activity)
        answer(
            "/rest/v1/profiles",
            """[{"id":"u","name":null,"username":"aigerim","first_name":"Айгерим","last_name":"Токтогулова"}]""",
        )
        answer("/rest/v1/rpc/current_organizer_id", "\"org\"")
    }

    /** What the phone says about its network. */
    private fun network(works: Boolean) {
        val manager = compose.activity.getSystemService(ConnectivityManager::class.java)
        val network = checkNotNull(manager.activeNetwork)
        val listeners = shadowOf(manager).networkCallbacks.toList()
        if (listeners.isEmpty()) {
            val abilities = ShadowNetworkCapabilities.newInstance()
            if (works) shadowOf(abilities).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            shadowOf(manager).setNetworkCapabilities(network, abilities)
        }
        for (listener in listeners) if (works) listener.onAvailable(network) else listener.onLost(network)
    }

    /** From now on nothing answers. */
    protected fun goOffline() {
        check(address.isNotEmpty())
        server.close()
        network(false)
    }

    @After fun stop() = server.close()

    protected val person = Session(
        "a.b.c", "r", expiresAt = System.currentTimeMillis() / 1000 + 3600, user = SessionUser("u", "a@b.kg"),
    )

    /** What the app takes for the present moment. */
    protected var now: () -> Instant = Instant::now

    protected fun graph(session: Session? = null, updates: String = "") =
        AppGraph(compose.activity, MemoryVault(session), address, address, updates) { now() }

    protected fun app(session: Session? = null, look: Appearance = Appearance.LIGHT, updates: String = ""): AppGraph {
        val graph = graph(session, updates)
        graph.appearance.choose(look)
        show(graph) { RootView(navigator) }
        return graph
    }

    protected fun await(text: String) = compose.waitUntilAtLeastOneExists(hasText(text, substring = true), 10_000)

    /** Waits for what the app does by itself. */
    protected fun until(done: () -> Boolean) = compose.waitUntil(10_000) {
        compose.waitForIdle()
        done()
    }

    protected fun show(graph: AppGraph?, content: @Composable () -> Unit) = compose.setContent {
        if (graph == null) {
            AppTheme(false, content)
        } else {
            CompositionLocalProvider(LocalGraph provides graph, LocalNavigator provides navigator) {
                AppTheme(graph.appearance.current.isDark(), content)
            }
        }
    }

    protected fun back() {
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    /** Keeps the picture of the screen, or of the sheet over it, in build/screenshots. */
    protected fun shot(name: String) {
        compose.waitForIdle()
        compose.onAllNodes(isRoot()).onLast().captureRoboImage("build/screenshots/$name.png")
    }
}
