package com.tourricon.app.features.battle

import android.app.Activity
import android.content.Intent
import android.graphics.BitmapFactory
import android.location.Location
import android.location.LocationManager
import android.os.SystemClock
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.lifecycle.LifecycleOwner
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppGraph
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.RootView
import com.tourricon.app.app.Route
import com.tourricon.app.core.Photos
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.backend.SessionUser
import java.io.File
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** «Отметить поход» from the camera to the moderator, and «Мои отметки». */
class CheckinTest : ScreenTest() {
    private val picture = File("../../public/demo/homes/son-kul-1.jpg").readBytes()

    private inner class DrawnCamera(private val works: Boolean = true) : HikeCamera {
        override suspend fun open(owner: LifecycleOwner) = works
        override fun close() = Unit
        override suspend fun shoot() = picture

        @Composable
        override fun Finder(modifier: Modifier) =
            Image(BitmapFactory.decodeByteArray(picture, 0, picture.size).asImageBitmap(), null, modifier.fillMaxSize(), contentScale = ContentScale.Crop)
    }

    @Before fun server() {
        now = { Instant.parse("2026-12-20T09:20:00Z") }
        answer(
            "/rest/v1/locations",
            """[{"id":"l1","name_ru":"Озеро Ала-Куль","name_en":"Ala-Kul lake"},{"id":"l2","name_ru":"Ала-Арча"}]""",
        )
        answer(
            "/rest/v1/rpc/get_xp_catalog",
            """{"rules":[{"code":"claim_base","amount":40,"kind":"claim"},
                {"code":"claim_3000","amount":80,"kind":"claim","params":{"min_altitude":3000}},
                {"code":"claim_winter","amount":30,"kind":"claim","params":{"months":[12,1,2]}}]}""",
        )
        answer("/rest/v1/rpc/my_xp_claims", "[]")
        answer("/rest/v1/rpc/submit_xp_claim", "\"c1\"")
    }

    private fun allow(vararg permissions: String) =
        shadowOf(compose.activity.application).grantPermissions(*permissions.map { "android.permission.$it" }.toTypedArray())

    private fun open(session: Session? = person, camera: HikeCamera = DrawnCamera()): AppGraph {
        val graph = graph(session)
        graph.battle.camera = { camera }
        navigator.show(AppTab.BATTLE)
        navigator.push(Route.Checkin)
        compose.runOnUiThread { graph.start() }
        show(graph) { RootView(navigator) }
        return graph
    }

    private fun stand(accuracy: Float = 8f) {
        val manager = compose.activity.getSystemService(LocationManager::class.java)
        shadowOf(manager).setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        compose.waitForIdle()
        shadowOf(manager).simulateLocation(
            Location(LocationManager.GPS_PROVIDER).apply {
                latitude = 42.30912
                longitude = 78.51104
                altitude = 3_532.0
                this.accuracy = accuracy
                time = System.currentTimeMillis()
                elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
            },
        )
    }

    /** The person said no to what the phone asked. */
    private fun refuse() {
        compose.waitForIdle()
        val asked = shadowOf(compose.activity).nextStartedActivityForResult
        compose.runOnUiThread { compose.activity.activityResultRegistry.dispatchResult(asked.requestCode, Activity.RESULT_OK, Intent()) }
    }

    private fun shoot() {
        compose.onNodeWithContentDescription("Сделать снимок").performClick()
        await("Заявка на поход")
    }

    @Test fun aHikeIsSent() {
        allow("CAMERA", "ACCESS_FINE_LOCATION")
        shadowOf(compose.activity.getSystemService(LocationManager::class.java)).setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        open()
        await("Снимите вид с точки")
        stand()
        await("42.3091, 78.5110")
        shot("checkin-camera")
        shoot()
        compose.onNodeWithText("Горное озеро").performScrollTo().performClick()
        compose.onNodeWithText("Отправить заявку").performScrollTo().assertIsNotEnabled()
        compose.onAllNodesWithText("Место").onLast().performScrollTo().performTextInput("ала")
        await("Озеро Ала-Куль")
        shot("checkin-form")
        compose.onNodeWithText("Озеро Ала-Куль").performClick()
        until { compose.onAllNodesWithText("Область").fetchSemanticsNodes().isEmpty() }
        compose.onNodeWithText("Это правда", substring = true).performScrollTo().performClick()
        shot("checkin-form-end")
        compose.onNodeWithText("Отправить заявку").performScrollTo().performClick()
        await("Отметка отправлена")
        shot("checkin-sent")

        val body = checkNotNull(sent["/rest/v1/rpc/submit_xp_claim"])
        for (part in listOf(
            "\"p_kind\":\"lake\"", "\"p_location_id\":\"l1\"", "\"p_place_text\":null", "\"p_region_code\":null",
            "\"p_hike_date\":\"2026-12-20\"", "\"p_days\":null", "\"sha256\":\"${runBlocking { Photos.sha256(picture) }}\"",
            "\"lat\":42.30912", "Tourricon Android",
        )) assertTrue("$part in $body", part in body)
        val path = sent.keys.single { it.startsWith("/storage/v1/object/xp-claim-photos/u/") }
        assertTrue(path, path.endsWith("-1.jpg"))
        assertTrue(path.removePrefix("/storage/v1/object/xp-claim-photos/") in body)
    }

    @Test fun withoutANetworkItWaitsInThePhone() {
        allow("CAMERA")
        val graph = open()
        refuse()
        // The names of the places came while there was a network.
        until { runBlocking { graph.battle.keptHelp() }.places.isNotEmpty() }
        goOffline()
        await("Нет сети — сохраним в телефоне")
        await("Доступ к геопозиции выключен")
        shot("checkin-offline")
        shoot()
        compose.onAllNodesWithText("Место").onLast().performScrollTo().performTextInput("Перевал Арашан")
        compose.onNodeWithText("Область").performScrollTo().performClick()
        compose.onAllNodesWithText("Иссык-Кульская область").onFirst().performClick()
        compose.onNodeWithText("Это правда", substring = true).performScrollTo().performClick()
        compose.onNodeWithText("Отправить заявку").performScrollTo().performClick()
        await("Ждёт сети")
        shot("checkin-waits")
        compose.onNodeWithText("Готово").performScrollTo().performClick()
        compose.runOnUiThread { navigator.push(Route.MyClaims) }
        await("В телефоне")
        await("Перевал Арашан")
        await("Отметки не загрузились")
        shot("claims-offline")
        compose.onNodeWithText("Удалить отметку").performClick()
        compose.onAllNodesWithText("Удалить отметку").onLast().performClick()
        until { graph.battle.claims.pending.value.isEmpty() }
    }

    @Test fun theServerRefuses() {
        allow("CAMERA", "ACCESS_FINE_LOCATION")
        answer("/rest/v1/rpc/submit_xp_claim", """{"code":"P0001","message":"xp_claims_week_limit: too many"}""", 400)
        val graph = open()
        await("Снимите вид с точки")
        shoot()
        compose.onAllNodesWithText("Место").onLast().performScrollTo().performTextInput("ала")
        // The whole name says which place it is once the catalogue has come.
        await("Озеро Ала-Куль")
        compose.onAllNodesWithText("Место").onLast().performTextReplacement("Ала-Арча")
        compose.onNodeWithText("Это правда", substring = true).performScrollTo().performClick()
        compose.onNodeWithText("Отправить заявку").performScrollTo().performClick()
        await("Отметка не принята")
        shot("checkin-refused")
        // The photo of a refused hike does not stay on the server.
        assertTrue("-1.jpg" in checkNotNull(sent["/storage/v1/object/xp-claim-photos"]))
        // It stays in the phone, and the person is told so.
        await("остались в телефоне")
        compose.onNodeWithText("Готово").performScrollTo().performClick()

        // The limit has passed: the same hike goes with the same photo.
        answer("/rest/v1/rpc/submit_xp_claim", "\"c1\"")
        sent.clear()
        compose.runOnUiThread { navigator.push(Route.MyClaims) }
        await("В телефоне")
        // It is not thrown away by one tap.
        compose.onNodeWithText("Удалить отметку").performClick()
        compose.onNodeWithText("Отмена").performClick()
        shot("claims-refused")
        compose.onNodeWithText("Отправить ещё раз").performClick()
        until { graph.battle.claims.pending.value.isEmpty() }
        assertTrue(sent.keys.any { it.endsWith("-1.jpg") })
        assertTrue(sent.containsKey("/rest/v1/rpc/submit_xp_claim"))
    }

    private val draft = ClaimDraft(
        author = "u",
        form = ClaimForm(HikeKind.LAKE, place = "Ала-Арча", placeId = "l2", date = "2026-12-20", truth = true),
        stamp = HikeStamp(Instant.parse("2026-12-20T09:20:00Z")),
        sha256 = "0",
        exif = PhotoExif("2026-12-20T15:20:00", camera = "Tourricon Android"),
    )

    /** The server took the hike and its answer was lost: the repeat is refused for the place the hike has itself taken. */
    @Test fun whatTheServerAlreadyTookIsNotRefused() {
        answer("/rest/v1/rpc/submit_xp_claim", "gateway", 502)
        val graph = open()
        val claims = graph.battle.claims
        val id = runBlocking { claims.add(draft, picture) }
        fun tried(times: Int) = until { runBlocking { graph.outbox.operations(ClaimQueue.KIND) }.single().attempts == times }
        tried(1)

        // Whether it is there cannot be asked now: nothing is decided, and the photo stays.
        answer("/rest/v1/rpc/submit_xp_claim", """{"code":"P0001","message":"xp_claim_place_repeat: already"}""", 400)
        answer("/rest/v1/rpc/my_xp_claims", "gateway", 502)
        runBlocking { claims.sendNow() }
        tried(2)
        assertNull(claims.pending.value.single().refusal)
        assertFalse(sent.containsKey("/storage/v1/object/xp-claim-photos"))

        answer(
            "/rest/v1/rpc/my_xp_claims",
            """[{"id":"c1","kind":"lake","hike_date":"2026-12-20","status":"pending","photos":[{"path":"u/$id-1.jpg"}]}]""",
        )
        runBlocking { claims.sendNow() }
        until { claims.pending.value.isEmpty() }
        assertFalse(sent.containsKey("/storage/v1/object/xp-claim-photos"))
    }

    @Test fun aHikeOfAnotherAccountGoesWhenItsPersonIsBack() {
        val graph = open(person.copy(user = SessionUser("other", "o@b.kg")))
        fun inPhone() = runBlocking { graph.outbox.operations(ClaimQueue.KIND) }
        runBlocking { graph.battle.claims.add(draft, picture) }
        until { inPhone().single().failedAt != null }
        compose.waitForIdle()
        assertFalse(sent.containsKey("/rest/v1/rpc/submit_xp_claim"))
        // Where and when somebody hiked is not shown to another person.
        assertEquals(emptyList<PendingClaim>(), graph.battle.claims.pending.value)

        answer(
            "/auth/v1/token",
            """{"access_token":"a.b.c","refresh_token":"r","expires_at":${person.expiresAt},"user":{"id":"u","email":"a@b.kg"}}""",
        )
        graph.scope.launch {
            graph.sessions.signOut()
            graph.sessions.signIn("a@b.kg", "secret")
        }
        until { sent.containsKey("/rest/v1/rpc/submit_xp_claim") && inPhone().isEmpty() }
    }

    @Test fun whatARefusalLeavesToDo() {
        for (code in listOf(
            "xp_claims_off", "xp_claims_banned", "xp_claim_account_young", "xp_claim_account_unverified",
            "xp_claims_pending_limit", "xp_claims_week_limit", "app_photo_upload", "app_send_failed", "a_new_rule",
            // A claim that only waits for its check takes the place too, and may be refused.
            "xp_claim_place_repeat",
        )) assertEquals(code, Refusal.FOR_NOW, Refusal.of("$code: …"))
        for (code in listOf(
            "invalid_data", "xp_claim_date_invalid", "xp_claim_not_winter",
            "xp_photos_count", "xp_photo_duplicate", "xp_photo_invalid", "app_unreadable",
        )) assertEquals(code, Refusal.FINAL, Refusal.of("$code:"))
        assertEquals(Refusal.OTHER_ACCOUNT, Refusal.of("app_other_account:"))
    }

    @Test fun withoutTheCameraThereIsNoHike() {
        shadowOf(compose.activity.application).denyPermissions("android.permission.CAMERA")
        open()
        refuse()
        await("Нет доступа к камере")
        shot("checkin-denied")
        compose.onNodeWithText("Открыть настройки").performClick()
        assertEquals("android.settings.APPLICATION_DETAILS_SETTINGS", shadowOf(compose.activity).nextStartedActivity.action)
    }

    @Test
    @Config(qualifiers = "ru-w892dp-h412dp-land-xhdpi")
    fun onItsSide() {
        allow("CAMERA", "ACCESS_FINE_LOCATION")
        open()
        await("Снимите вид с точки")
        shot("checkin-land")
    }

    @Test fun theModeratorsAnswers() {
        answers["/photo.jpg"] = MockResponse.Builder().code(200).body(Buffer().write(picture)).build()
        answer("/storage/v1/object/sign/xp-claim-photos/u/1.jpg", """{"signedURL":"/object/sign/xp-claim-photos/u/1.jpg?token=t"}""")
        answers["/storage/v1/object/sign/xp-claim-photos/u/1.jpg"] = MockResponse(code = 200, body = """{"signedURL":"/../../photo.jpg"}""")
        answer(
            "/rest/v1/rpc/my_xp_claims",
            """[{"id":"c1","kind":"peak","place_text":"Пик Учитель","hike_date":"2026-12-06","altitude":4540,"status":"info_requested",
                  "info_request":"С какой стороны вы поднимались?","photos":[{"path":"u/1.jpg"}]},
                {"id":"c2","kind":"lake","location_name":"Озеро Ала-Куль","hike_date":"2026-08-15","altitude":3532,"status":"approved","xp_awarded":80,
                  "photos":[{"path":"u/1.jpg"}]},
                {"id":"c3","kind":"tent","place_text":"Чункурчак","hike_date":"2026-07-01","status":"rejected","reason_code":"photo_mismatch"}]""",
        )
        answer("/rest/v1/rpc/add_xp_claim_info", "null")
        navigator.show(AppTab.BATTLE)
        navigator.push(Route.MyClaims)
        app(person)
        await("Пик Учитель")
        shot("claims")
        compose.onNodeWithText("Ваш ответ").performScrollTo().performTextInput("По северному гребню")
        compose.onNodeWithText("Отправить ответ").performScrollTo().performClick()
        until { "По северному гребню" in sent["/rest/v1/rpc/add_xp_claim_info"].orEmpty() }
    }

    @Test fun aRougherPlaceDoesNotReplaceAnExactOne() {
        val at = Instant.parse("2026-12-20T09:20:00Z")
        fun fix(accuracy: Double?, later: Long) = HikeLocation.Fix(42.0, 74.0, accuracy, null, at.plusSeconds(later))
        assertTrue(HikeLocation.isBetter(fix(900.0, 0), null))
        assertTrue(HikeLocation.isBetter(fix(8.0, 1), fix(900.0, 0)))
        assertFalse(HikeLocation.isBetter(fix(900.0, 1), fix(8.0, 0)))
        assertTrue(HikeLocation.isBetter(fix(900.0, 11), fix(8.0, 0)))
        assertFalse(HikeLocation.isBetter(fix(null, 1), fix(8.0, 0)))
    }

    @Test fun aPhotoIsMadeSmaller() = runBlocking {
        val ready = checkNotNull(Photos.prepare(picture, 600))
        assertEquals(600, maxOf(ready.width, ready.height))
        assertEquals(ready.width, BitmapFactory.decodeByteArray(ready.bytes, 0, ready.bytes.size).width)
        assertNull(Photos.prepare("not a picture".toByteArray(), 600))
        assertNull(Photos.prepare(picture, 2048, listOf(90, 80), maxBytes = 10))
    }
}
