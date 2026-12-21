package com.tourricon.app

import androidx.activity.ComponentActivity
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.SavedStateHandle
import com.github.takahirom.roborazzi.captureRoboImage
import com.tourricon.app.app.AppGraph
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Navigator
import com.tourricon.app.app.RootView
import com.tourricon.app.core.MemoryVault
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.backend.SessionUser
import com.tourricon.app.core.design.AppTheme
import com.tourricon.app.core.design.Appearance
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.isDark
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The app's own screens as they look (build/screenshots, kept by CI with the
 * run), and that they answer to a touch. The pages of the site need a real
 * web view: here their place says that the phone's one is too old.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "ru-w412dp-h892dp-xxhdpi")
class ScreenshotTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private val server = MockWebServer()
    private val navigator = Navigator(SavedStateHandle())

    @Before fun start() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when (request.url.encodedPath) {
                "/rest/v1/profiles" -> MockResponse(
                    body = """[{"id":"u","name":null,"username":"aigerim","first_name":"Айгерим","last_name":"Токтогулова"}]""",
                )
                "/rest/v1/rpc/current_organizer_id" -> MockResponse(body = "\"org\"")
                else -> MockResponse(code = 204)
            }
        }
        server.start()
    }

    @After fun stop() = server.close()

    private val person = Session(
        "a.b.c", "r", expiresAt = System.currentTimeMillis() / 1000 + 3600, user = SessionUser("u", "a@b.kg"),
    )

    private fun app(session: Session? = null, look: Appearance = Appearance.LIGHT): AppGraph {
        val graph = AppGraph(compose.activity, MemoryVault(session), server.url("/").toString().trimEnd('/'))
        graph.appearance.choose(look)
        show(graph) { RootView() }
        return graph
    }

    private fun show(graph: AppGraph?, content: @Composable () -> Unit) = compose.setContent {
        if (graph == null) {
            AppTheme(false, content)
        } else {
            CompositionLocalProvider(LocalGraph provides graph, LocalNavigator provides navigator) {
                AppTheme(graph.appearance.current.isDark(), content)
            }
        }
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        compose.onAllNodes(isRoot())[0].captureRoboImage("build/screenshots/$name.png")
    }

    private fun profile(name: String, session: Session?, look: Appearance = Appearance.LIGHT) {
        navigator.select(AppTab.PROFILE)
        app(session, look)
        if (session != null) compose.waitUntilAtLeastOneExists(hasText("Айгерим Токтогулова"), 10_000)
        shot(name)
    }

    @Test fun guest() = profile("profile-guest", null)

    @Test fun guestDark() = profile("profile-guest-dark", null, Appearance.DARK)

    @Test fun person() = profile("profile", person)

    @Test fun personDark() = profile("profile-dark", person, Appearance.DARK)

    @Test
    @Config(qualifiers = "ky-w360dp-h740dp-xhdpi", fontScale = 1.6f)
    fun personLargeTextInKyrgyz() = profile("profile-large-text-ky", person)

    @Test
    @Config(qualifiers = "en-w1000dp-h700dp-land-xhdpi")
    fun personTablet() = profile("profile-tablet-en", person)

    @Test fun signIn() {
        navigator.select(AppTab.HIKE)
        val graph = app()
        shot("hike-guest")
        compose.onNodeWithText("Войти").performClick()
        shot("sign-in")
        // «Назад» closes the screen, not the app.
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertNull(graph.gate.request)
        assertEquals(AppTab.HIKE, navigator.selectedTab)
    }

    @Test fun signInDark() {
        app(look = Appearance.DARK).gate.signIn(R.string.auth_reason_booking)
        shot("sign-in-dark")
    }

    @Test fun signingOutAsksFirst() {
        navigator.select(AppTab.PROFILE)
        val graph = app(person)
        // The rows do not move under the finger any more.
        compose.waitUntilAtLeastOneExists(hasText("Кабинет организатора"), 10_000)
        compose.onNodeWithText("Выйти").performScrollTo().performClick()
        shot("sign-out")
        assertEquals("u", graph.sessions.session.value?.user?.id)
        compose.onNodeWithText("Отмена").performClick()
        compose.onNodeWithText("Выйти").performClick()
        compose.onAllNodesWithText("Выйти").onLast().performClick()
        compose.waitUntilAtLeastOneExists(hasText("Войдите в Tourricon"), 10_000)
        assertNull(graph.sessions.session.value)
    }

    @Test fun aRowOpensItsScreenAndBackReturns() {
        navigator.select(AppTab.PROFILE)
        app(person)
        compose.onNodeWithText("Мои отзывы").performClick()
        compose.waitForIdle()
        assertEquals("/account/reviews", navigator.routes(AppTab.PROFILE).single().webPath)
        shot("web-outdated")
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertEquals(0, navigator.routes(AppTab.PROFILE).size)
        // From the start of a tab «Назад» leads to the first tab.
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertEquals(AppTab.TOURS, navigator.selectedTab)
    }

    @Test fun offline() {
        show(null) {
            ErrorState(
                Icons.Rounded.WifiOff, stringResource(R.string.offline_title), stringResource(R.string.offline_text),
                action = stringResource(R.string.offline_retry),
            )
        }
        shot("offline")
    }
}
