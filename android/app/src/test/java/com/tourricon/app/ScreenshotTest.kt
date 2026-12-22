package com.tourricon.app

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.tourricon.app.app.AppTab
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.design.Appearance
import com.tourricon.app.core.design.ErrorState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The app's own screens as they look (build/screenshots, kept by CI with the
 * run), and that they answer to a touch. The pages of the site need a real
 * web view: here their place says that the phone's one is too old.
 */
@OptIn(ExperimentalTestApi::class)
class ScreenshotTest : ScreenTest() {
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
        back()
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
        back()
        assertEquals(0, navigator.routes(AppTab.PROFILE).size)
        // From the start of a tab «Назад» leads to the first tab.
        back()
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
