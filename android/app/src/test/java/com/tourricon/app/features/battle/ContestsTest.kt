package com.tourricon.app.features.battle

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.hasScrollToKeyAction
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToKey
import androidx.compose.ui.test.performTextInput
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.core.backend.Session
import java.io.File
import java.time.Instant
import java.util.concurrent.TimeUnit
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

/** The photo contests: browsing, a vote, a comment, a report and sending a photo. */
class ContestsTest : ScreenTest() {
    private val photos = listOf("son-kul-1", "son-kul-2", "karakol-winter-1").map { "../../public/demo/homes/$it.jpg" }

    private fun entry(id: Int, more: String = "") =
        """{"id":"e$id","contest_id":"c","photo_path":"c/u/$id.jpg","photo_width":1600,"photo_height":1067,"title":"Кадр $id",
            "author":{"id":"a$id","name":"Айжан"},"status":"approved","likes_count":${100 - id},"place":null,"is_audience_award":null,
            "liked_by_me":false,"is_mine":false$more}"""

    private fun contest(status: String = "voting", more: String = "") =
        """{"id":"c","slug":"winter","status":"$status","title":"Зима в горах","short_description":"Снимите, как зима меняет знакомые места.",
            "cover_url":"${server.url("/storage/v1/object/public/contest-entries/c/u/2.jpg")}","entries_open_at":"2026-12-01T00:00:00Z",
            "entries_close_at":"2027-01-12T18:00:00Z","voting_close_at":"2027-01-20T18:00:00Z","results_published_at":"2027-01-25T10:00:00Z",
            "entries_count":26$more}"""

    private fun page(contest: String, me: String, winners: String = "[]") =
        answer("/rest/v1/rpc/get_contest_page", """{"contest":$contest,"winners":$winners,"me":$me}""")

    @Before fun server() {
        now = { Instant.parse("2026-12-20T09:20:00Z") }
        for (id in 1..30) {
            answers["/storage/v1/object/public/contest-entries/c/u/$id.jpg"] =
                MockResponse.Builder().code(200).body(Buffer().write(File(photos[id % photos.size]).readBytes())).build()
        }
        answer("/rest/v1/rpc/get_contests", "[${contest()}]")
        page(contest(more = ""","voting_open":true,"prizes":"Поход на двоих к Ала-Кулю","rules":"Только свои снимки.""""), """{"signed_in":true,"can_submit":false,"likes_left":7}""")
        answer("/rest/v1/rpc/get_contest_entries", """{"total":26,"entries":[${(1..24).joinToString { entry(it) }}]}""")
        answer(
            "/rest/v1/rpc/get_contest_entry",
            """{"entry":${entry(1, ""","story":"Рассвет над озером, минус двадцать.","instagram_handle":"aizhan.kg","location":{"id":"l","name":"Сон-Куль"}""")},
              "contest":{"id":"c","slug":"winter","status":"voting","title":"Зима в горах","voting_open":true,"comments_enabled":true},
              "prev_id":null,"next_id":"e2"}""",
        )
        answer(
            "/rest/v1/rpc/get_entry_comments",
            """{"total":2,"comments":[
              {"id":"k1","text":"Какая тишина!","status":"published","created_at":"2026-12-20T08:20:00Z","edited_at":null,"author":{"id":"b","name":"Тилек"},"is_mine":false},
              {"id":"k2","text":"Спасибо","status":"pending","created_at":"2026-12-20T09:15:00Z","author":{"id":"u","name":"Айгерим"},"is_mine":true,"can_edit":true}]}""",
        )
        answer("/rest/v1/rpc/toggle_contest_like", """{"liked":true,"likes_count":100}""")
        answer("/rest/v1/locations", """[{"id":"l1","name_ru":"Озеро Ала-Куль"},{"id":"l2","name_ru":"Ала-Арча"}]""")
        for (name in listOf("add_contest_comment", "report_contest_content", "submit_contest_entry", "set_instagram_handle", "withdraw_contest_entry")) {
            answer("/rest/v1/rpc/$name", "null")
        }
    }

    private fun open(vararg routes: Route, session: Session? = person) {
        navigator.show(AppTab.BATTLE)
        routes.forEach(navigator::push)
        app(session)
    }

    @Test fun fromTheListToAVote() {
        open(Route.Contests)
        await("Зима в горах")
        shot("contests")
        await("Голосование до 21 января 2027 · Работ: 26")
        compose.onNodeWithText("Зима в горах").performClick()
        await("Осталось голосов: 7")
        shot("contest")
        compose.onNodeWithText("Правила конкурса").performScrollTo().performClick()
        await("Только свои снимки.")
        compose.onNode(hasScrollToKeyAction()).performScrollToKey("gallery")
        compose.onNodeWithText("Популярные").performClick()
        until { "\"p_sort\":\"popular\"" in sent["/rest/v1/rpc/get_contest_entries"].orEmpty() }
        until { compose.onAllNodesWithContentDescription("Кадр 1, Айжан, Голосов: 99").fetchSemanticsNodes().isNotEmpty() }
        shot("contest-gallery")
        compose.onNodeWithContentDescription("Кадр 1, Айжан, Голосов: 99").performClick()
        await("Рассвет над озером")
        shot("entry")
        // The answer comes when the page is already left: the vote is not lost.
        answers["/rest/v1/rpc/toggle_contest_like"] = MockResponse.Builder().code(200)
            .body("""{"liked":true,"likes_count":100}""").headersDelay(2, TimeUnit.SECONDS).build()
        compose.onNodeWithContentDescription("Голосовать").performScrollTo().performClick()
        until { compose.onAllNodesWithText("100").fetchSemanticsNodes().isNotEmpty() }
        compose.mainClock.advanceTimeBy(2_000)
        compose.onNodeWithContentDescription("Убрать голос").assertExists()
        shot("entry-liked")
        // The gallery knows of the vote without asking again.
        back()
        until { compose.onAllNodesWithContentDescription("Кадр 1, Айжан, Голосов: 100").fetchSemanticsNodes().isNotEmpty() }
    }

    @Test fun aRefusedVoteIsPutBack() {
        answer("/rest/v1/rpc/toggle_contest_like", """{"code":"P0001","message":"contest_instagram_required: Укажите Instagram, чтобы голосовать"}""", 400)
        open(Route.ContestEntry("winter", "e1"))
        await("99")
        compose.onNodeWithContentDescription("Голосовать").performClick()
        await("Укажите Instagram, чтобы голосовать")
        compose.onNodeWithContentDescription("Голосовать").assertExists()
        compose.onNodeWithText("Указать Instagram").performScrollTo().performClick()
        compose.onAllNodesWithText("Ваш Instagram").onLast().performTextInput("instagram.com/Aigerim.kg/")
        shot("instagram")
        compose.onNodeWithText("Сохранить").performClick()
        until { sent["/rest/v1/rpc/set_instagram_handle"] == """{"p_handle":"aigerim.kg"}""" }
    }

    @Test fun commentsAndAReport() {
        open(Route.ContestEntry("winter", "e1"))
        await("Какая тишина!")
        compose.onNodeWithText("Ваш комментарий").performScrollTo().performTextInput("Очень красиво")
        compose.onNodeWithText("Отправить").performScrollTo().performClick()
        until { "Очень красиво" in sent["/rest/v1/rpc/add_contest_comment"].orEmpty() }
        compose.onNodeWithText("Какая тишина!").performScrollTo()
        shot("entry-comments")
        compose.onAllNodesWithContentDescription("Действия с комментарием").onFirst().performScrollTo().performClick()
        compose.onNodeWithText("Пожаловаться").performClick()
        await("Отправить жалобу")
        shot("entry-report")
        compose.onNodeWithText("Отправить жалобу").performClick()
        until { """{"p_target_type":"comment","p_target_id":"k1","p_reason":"spam","p_comment":null}""" == sent["/rest/v1/rpc/report_contest_content"] }
    }

    @Test fun aPhotoIsSent() {
        page(
            contest("accepting", ""","entries_open":true,"min_photo_width":800,"require_adult":true,"premoderate_entries":true"""),
            """{"signed_in":true,"can_submit":true}""",
        )
        open(Route.Contest("winter"))
        await("Подать фото")
        compose.onNodeWithText("Подать фото").performClick()
        await("Не меньше 800 px по ширине, до 15 МБ.")
        // The field comes with the catalogue, and moves the button below it.
        await("Место съёмки")
        compose.onNodeWithText("Отправить работу").performScrollTo().performClick()
        await("Добавьте фото.")
        compose.onNodeWithText("Галерея").performScrollTo().performClick()
        val asked = shadowOf(compose.activity).nextStartedActivityForResult
        compose.runOnUiThread {
            compose.activity.activityResultRegistry.dispatchResult(
                asked.requestCode, Activity.RESULT_OK, Intent().setData(Uri.fromFile(File(photos[0]).absoluteFile)),
            )
        }
        until { compose.onAllNodesWithContentDescription("Выбранное фото").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Название").performScrollTo().performTextInput("Юрты под облаками")
        shot("contest-submit")
        for (consent in listOf("Я принимаю правила конкурса", "Это моё фото", "Мне исполнилось 18 лет")) {
            compose.onNodeWithText(consent, substring = true).performScrollTo().performClick()
        }
        compose.onNodeWithText("Отправить работу").performScrollTo().performClick()
        await("Она появится в галерее после проверки модератором.")
        val body = checkNotNull(sent["/rest/v1/rpc/submit_contest_entry"])
        for (part in listOf("\"p_title\":\"Юрты под облаками\"", "\"p_location_id\":null", "\"p_confirm_adult\":true", "\"p_photo_path\":\"c/u/")) {
            assertTrue("$part in $body", part in body)
        }
        assertEquals(1, sent.keys.count { it.startsWith("/storage/v1/object/contest-entries/c/u/") })
    }

    @Test fun myPhotos() {
        answer(
            "/rest/v1/rpc/get_my_contest_entries",
            """[${entry(1, ""","contest":{"id":"c","slug":"winter","status":"voting","title":"Зима в горах"}""")},
                ${entry(2, ""","contest":{"id":"d","slug":"d","status":"finished","title":"Осень"}""").replace("approved", "rejected")
                .replace("\"place\":null", "\"rejection_reason\":\"Виден водяной знак\"")}]""",
        )
        open(Route.MyEntries)
        await("Причина: Виден водяной знак")
        shot("contest-mine")
        compose.onNodeWithText("Отозвать", substring = true).performScrollTo().performClick()
        compose.onAllNodesWithText("Отозвать", substring = true).onLast().performClick()
        until { sent["/rest/v1/rpc/withdraw_contest_entry"] == """{"p_entry_id":"e1"}""" }
    }

    @Test
    @Config(qualifiers = "ru-w1000dp-h700dp-land-xhdpi")
    fun winnersOnATablet() {
        page(
            contest("finished"), """{"signed_in":false,"can_submit":false}""",
            "[${entry(1).replace("\"place\":null", "\"place\":1")},${entry(2).replace("\"is_audience_award\":null", "\"is_audience_award\":true")}]",
        )
        open(Route.Contest("winter"), session = null)
        await("1-е место")
        shot("contest-tablet")
    }

    @Test fun rules() {
        assertEquals("name.kg", ContestRules.instagramHandle(" @Name.kg "))
        assertEquals("name", ContestRules.instagramHandle("https://www.instagram.com/name/?hl=ru"))
        assertNull(ContestRules.instagramHandle("имя"))
        assertNull(ContestRules.instagramHandle("@"))
        assertTrue(ContestRules.isInstagramPost("https://instagram.com/p/Cxyz_12-3/?igsh=1"))
        assertFalse(ContestRules.isInstagramPost("https://instagram.com/name"))
        val contest = ContestCard("c", "c", "accepting", needsPost = true, needsAdult = true)
        val form = EntryForm(title = " ", rules = true, license = true)
        assertEquals(EntryForm.Problem.TITLE, form.problem(contest))
        assertEquals(EntryForm.Problem.POST, form.copy(title = "Кадр").problem(contest))
        val ready = form.copy(title = "Кадр", post = "instagram.com/reel/Cxyz_12-3")
        assertEquals(EntryForm.Problem.CONSENT, ready.problem(contest))
        assertNull(ready.copy(adult = true).problem(contest))
        assertEquals(0, ContestEntry("e", likes = 0, isLiked = true).toggled().likes)
    }
}
