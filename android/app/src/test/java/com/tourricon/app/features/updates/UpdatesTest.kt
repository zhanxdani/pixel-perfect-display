package com.tourricon.app.features.updates

import android.content.Intent
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppGraph
import com.tourricon.app.app.AppTab
import com.tourricon.app.core.backend.backendHttp
import com.tourricon.app.core.design.Appearance
import java.security.MessageDigest
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import okio.Buffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** «Есть новая версия»: when it is said, and what comes to the phone's installer. */
@OptIn(ExperimentalTestApi::class)
class UpdatesTest : ScreenTest() {
    private val apk = ByteArray(300_000) { (it % 251).toByte() }
    private val sum = MessageDigest.getInstance("SHA-256").digest(apk).toHexString()

    private fun site(code: Int = 2, sha: String = sum, minSdk: Int = 26, oldestGood: Int = 0, file: String = "tourricon-1.1.0.apk") {
        answer(
            "/app/android.json",
            """{"versionCode":$code,"versionName":"1.1.0","minSdk":$minSdk,"file":"$file","size":${apk.size},"sha256":"$sha",
               "date":"2027-01-10","oldestGood":$oldestGood,"notes":{"ru":["Билет открывается с экрана блокировки","Чаты стали быстрее"],
               "en":["Chats are faster"],"ky":["Чаттар тезирээк"]}}""",
        )
        answers["/app/$file"] = MockResponse.Builder().code(200).body(Buffer().write(apk)).build()
    }

    /** The app opened again. */
    private fun next() = Updates(compose.activity, backendHttp(), "$address/app/android.json", MainScope(), { now() })

    private fun opened(look: Appearance = Appearance.LIGHT): AppGraph {
        navigator.select(AppTab.PROFILE)
        return app(look = look, updates = "$address/app/android.json")
    }

    @Test fun theNewVersionComesToTheInstaller() {
        site()
        val updates = opened().updates
        await("Есть новая версия")
        compose.onNodeWithText("Билет открывается с экрана блокировки").assertExists()
        shot("update")
        compose.onNodeWithText("Обновить").performClick()
        until { updates.fetching is Fetching.Done }
        val file = (updates.fetching as Fetching.Done).file
        assertArrayEquals(apk, file.readBytes())
        compose.waitForIdle()
        val installer = shadowOf(compose.activity).nextStartedActivity
        assertEquals("application/vnd.android.package-archive", installer.type)
        assertEquals("content", installer.data?.scheme)
        assertTrue(installer.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
        // The person came back without installing: the file waits.
        compose.onNodeWithText("Установить").assertExists()
        shot("update-ready")
    }

    @Test
    @Config(qualifiers = "ky-w360dp-h740dp-xhdpi", fontScale = 1.6f)
    fun largeTextInKyrgyz() {
        site()
        opened(Appearance.DARK)
        await("Жаңы версия бар")
        shot("update-large-text-ky-dark")
    }

    @Test fun laterItWaitsInTheProfile() {
        site()
        opened()
        await("Есть новая версия")
        compose.onNodeWithText("Позже").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Обновить").assertDoesNotExist()
        shot("update-profile")
        compose.onNodeWithText("Есть новая версия").performClick()
        compose.onNodeWithText("Обновить").assertExists()
    }

    @Test fun aFileThatIsNotTheSitesOwnIsThrownAway() {
        site(sha = "00")
        val updates = opened().updates
        await("Есть новая версия")
        compose.onNodeWithText("Обновить").performClick()
        await("Файл пришёл повреждённым")
        assertEquals(Fetching.Failed(broken = true), updates.fetching)
        assertNull(shadowOf(compose.activity).nextStartedActivity)
        assertTrue(compose.activity.cacheDir.resolve("updates").listFiles().orEmpty().isEmpty())
        shot("update-broken")
    }

    @Test fun nothingIsSaidOfWhatThisPhoneCannotTake() {
        for (wrong in listOf({ site(code = 1) }, { site(minSdk = 99) }, { site(file = "../outbox.apk") }, { answer("/app/android.json", "<html>") })) {
            wrong()
            val updates = next()
            var answered = false
            run { answered = updates.check(asked = true) }
            assertTrue(answered)
            assertNull(updates.release)
            assertFalse(updates.isAsking)
        }
    }

    @Test fun theSiteIsAskedOnceADay() {
        site(oldestGood = 0)
        val start = Instant.parse("2027-01-11T06:00:00Z")
        now = { start }
        val updates = next()
        run { updates.check() }
        assertTrue(updates.isAsking)
        updates.later()
        // The app is opened again the same day, then the next one: this version was put off.
        sent.clear()
        next().let { run { it.check() }; assertEquals("1.1.0", it.release?.versionName); assertFalse(it.isAsking) }
        assertFalse(sent.containsKey("/app/android.json"))
        now = { start + Duration.ofHours(25) }
        next().let { run { it.check() }; assertFalse(it.isAsking) }
        assertTrue(sent.containsKey("/app/android.json"))
        // An important one is spoken of every day.
        site(oldestGood = 2)
        now = { start + Duration.ofHours(50) }
        next().let { run { it.check() }; assertTrue(it.isAsking); it.later() }
        now = { start + Duration.ofHours(75) }
        next().let { run { it.check() }; assertTrue(it.isAsking) }
        // Without a network the last answer is still known.
        goOffline()
        now = { start + Duration.ofHours(100) }
        next().let { run { assertFalse(it.check()) }; assertEquals(2, it.release?.versionCode) }
    }

    @Test fun aBuildForTheStoreDoesNotLook() {
        site()
        val graph = app()
        assertFalse(graph.updates.isHere)
        run { assertTrue(graph.updates.check(asked = true)) }
        assertNull(graph.updates.release)
        assertFalse(sent.containsKey("/app/android.json"))
    }

    private fun run(work: suspend () -> Unit) = runBlocking { work() }
}
