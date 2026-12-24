package com.tourricon.app.features.battle

import android.content.Intent
import android.content.res.Configuration
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.core.content.IntentCompat
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.core.backend.Session
import java.time.Instant
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** «Батл» and «Опыт и награды». */
class BattleScreensTest : ScreenTest() {
    @Before fun server() {
        now = { Instant.parse("2026-12-20T09:20:00Z") }
        battle(me = """{"joined":true,"region":"naryn","points":340,"region_place":2,"has_nick":true}""")
        answer(
            "/rest/v1/rpc/get_battle_feed",
            """{"open":true,"events":[
                {"nick":"aizhan","region":"naryn","points":120,"at":"2026-12-20T09:16:00Z"},
                {"nick":"tilek.m","region":"issyk_kul","points":80,"at":"2026-12-20T08:10:00Z"}],
              "overtakes":[{"region":"naryn","passed":"chui","place":2,"at":"2026-12-20T09:05:00Z"}]}""",
        )
        experience(1240, "gold")
        answer("/rest/v1/rpc/get_xp_catalog", CATALOG)
        answer("/rest/v1/rpc/get_site_flags", """{"xp_claims":true}""")
    }

    /** The answer of get_battle: between the seasons it gives the last one, before the first the one to come. */
    private fun battle(
        me: String, status: String = "active", starts: String = "2026-12-01", ends: String = "2027-02-28", next: String = "null",
    ) = answer(
        "/rest/v1/rpc/get_battle",
        """{"open":true,"season":{"names":{"ru":"Зимний сезон","en":"Winter season","ky":"Кышкы сезон"},
            "starts_at":"${starts}T00:00:00Z","ends_at":"${ends}T18:00:00Z","status":"$status"},"next":$next,
          "regions":[
            {"code":"issyk_kul","names":{"ru":"Иссык-Кульская область"},"points":18420,"place":1},
            {"code":"naryn","names":{"ru":"Нарынская область"},"points":15210,"place":2},
            {"code":"chui","names":{"ru":"Чуйская область"},"points":14980,"place":3},
            {"code":"bishkek","names":{"ru":"Бишкек"},"points":9100,"place":4},
            {"code":"osh","names":{"ru":"Ошская область"},"points":4300,"place":5}],
          "top":[
            {"place":1,"points":2210,"region":"issyk_kul","me":false,"hidden":false,"nick":"tilek.m","league":"platinum","city":"Каракол"},
            {"place":2,"points":1980,"region":"chui","me":false,"hidden":true},
            {"place":3,"points":340,"region":"naryn","me":true,"hidden":false,"nick":"aigerim","league":"gold"}],
          "me":$me}""",
    )

    private fun experience(total: Int, league: String, unseen: String? = null) = answer(
        "/rest/v1/rpc/get_my_xp",
        """{"total":$total,"league":"$league","threshold":${if (total < 2500) 1000 else 2500},"next_league":"platinum","next_threshold":2500,
            "achievements":[{"code":"first_tour","unlocked_at":"2026-08-03T08:00:00Z"}]${unseen?.let { ""","unseen_events":[$it]""" }.orEmpty()}}""",
    )

    private fun open(session: Session? = null) = app(session).also { compose.onNodeWithText("Батл").performClick() }

    @Test fun aRefusalSpeaksTheLanguageOfThePhone() {
        fun inLanguage(tag: String) = compose.activity.createConfigurationContext(
            Configuration(compose.activity.resources.configuration).apply { setLocale(Locale.forLanguageTag(tag)) },
        )
        val refusal = "battle_already_joined: Вы уже участвуете в батле."
        assertEquals("Вы уже участвуете в батле.", inLanguage("ru").battleError(refusal))
        assertEquals("You are already in the battle.", inLanguage("en").battleError(refusal))
        // A code of a newer server: its own words are better than none.
        assertEquals("Новое правило.", inLanguage("en").battleError("battle_new_rule: Новое правило."))
    }

    @Test fun theRace() {
        val graph = open(person)
        await("Мои очки")
        await("Зимний сезон · до конца 70 дн.")
        await("240 XP")
        compose.mainClock.advanceTimeBy(2_000)
        shot("battle")
        compose.onNodeWithContentDescription("Нарынская область", substring = true).performScrollTo()
        compose.onNodeWithText("Сейчас в батле").performScrollTo()
        shot("battle-live")
        // The arena is dark, and the rest of the app is not.
        assertEquals(1, graph.appearance.darkScreens)
        compose.onNodeWithText("Туры").performClick()
        until { graph.appearance.darkScreens == 0 }
    }

    @Test fun aGuestSignsInFirst() {
        battle(me = "null")
        open()
        await("Батл областей")
        shot("battle-guest")
        compose.onAllNodesWithText("Отметить поход").onFirst().performClick()
        await("Войдите")
        assertEquals(listOf<Route>(), navigator.routes(AppTab.BATTLE))
    }

    @Test fun withoutASeasonNobodyIsInvited() {
        answer("/rest/v1/rpc/get_battle", CLOSED)
        open()
        await("Сейчас сезон не идёт")
        await("Фотоконкурсы")
        compose.onNodeWithText("Батл областей").assertDoesNotExist()
        compose.onNodeWithText("Карта батла и настройки на сайте").assertDoesNotExist()
    }

    /**
     * Until the battle is open to the person the app says nothing of experience and leagues, as the site
     * (docs/xp.md, «Что видит путешественник»): they are counted and shown when it opens.
     */
    @Test fun experienceWaitsForTheBattle() = runBlocking {
        answer("/rest/v1/rpc/get_battle", CLOSED)
        val graph = open(person)
        await("Сейчас сезон не идёт")
        await("Фотоконкурсы")
        for (words in listOf("Мои очки", "Опыт", "XP")) {
            assertEquals(words, 0, compose.onAllNodesWithText(words, substring = true).fetchSemanticsNodes().size)
        }
        // The first league is not remembered either: the one reached meanwhile is celebrated when the battle opens.
        assertEquals(null, graph.battle.seenLeague("u"))
    }

    /** A link to /account/xp: the site leads home, the app says that no season goes on. */
    @Test fun theScreenOfExperienceWaitsForTheBattleToo() {
        answer("/rest/v1/rpc/get_battle", CLOSED)
        navigator.show(AppTab.BATTLE)
        navigator.push(Route.Xp)
        app(person)
        await("Сейчас сезон не идёт")
        compose.onNodeWithText("Всего опыта").assertDoesNotExist()
    }

    @Test fun betweenTheSeasonsTheLastOneDoesNotGoOn() {
        battle(
            me = """{"joined":false,"has_nick":true}""", status = "finished", starts = "2026-09-01", ends = "2026-11-30",
            next = """{"names":{"ru":"Весенний сезон"},"starts_at":"2027-03-01T00:00:00Z","ends_at":"2027-05-31T18:00:00Z"}""",
        )
        open(person)
        await("Сейчас сезон не идёт")
        await("Следующий сезон «Весенний сезон» начнётся 1 марта 2027.")
        compose.onNodeWithText("последний день", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Гонка областей").assertDoesNotExist()
        compose.onNodeWithText("Выйти на батл").assertDoesNotExist()
    }

    /** The points and the place are of the season that ended: beside «no season goes on» they would read as today's. */
    @Test fun betweenTheSeasonsAParticipantHasNoPlace() {
        battle(
            me = """{"joined":true,"region":"naryn","points":340,"region_place":12,"has_nick":true}""",
            status = "finished", starts = "2026-09-01", ends = "2026-11-30",
        )
        open(person)
        await("Сейчас сезон не идёт")
        await("Мои очки")
        compose.onNodeWithText("За сезон", substring = true).assertDoesNotExist()
        compose.onNodeWithText("12-е место", substring = true).assertDoesNotExist()
    }

    @Test fun beforeTheFirstSeasonNothingIsCounted() {
        val first = """{"names":{"ru":"Зимний сезон"},"starts_at":"2027-01-10T00:00:00Z","ends_at":"2027-02-28T18:00:00Z"}"""
        battle(me = "null", status = "upcoming", starts = "2027-01-10", next = first)
        open()
        await("Сейчас сезон не идёт")
        compose.onNodeWithText("до конца", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Гонка областей").assertDoesNotExist()
    }

    @Test fun joiningTheBattle() {
        battle(me = """{"joined":false,"has_nick":true}""")
        answer("/rest/v1/rpc/battle_join", "{}")
        open(person)
        await("Мои очки")
        compose.onNodeWithText("Выйти на батл").performScrollTo().performClick()
        await("Город или село")
        compose.onAllNodesWithText("Выйти на батл").onLast().performScrollTo().assertIsNotEnabled()
        compose.onNodeWithText("Ваша область").performClick()
        compose.onAllNodesWithText("Нарынская область").onFirst().performClick()
        compose.onNodeWithText("Город или село", substring = true).performTextInput("Ат-Башы")
        compose.onNodeWithText("Я принимаю правила батла").performScrollTo().performClick()
        shot("battle-join")
        compose.onAllNodesWithText("Выйти на батл").onLast().performScrollTo().assertIsEnabled().performClick()
        until { sent["/rest/v1/rpc/battle_join"] != null }
        val body = checkNotNull(sent["/rest/v1/rpc/battle_join"])
        assertTrue(body, "\"naryn\"" in body && "Ат-Башы" in body)
    }

    @Test fun aNewLeagueIsCelebratedOnce() = runBlocking {
        val graph = open(person)
        await("Мои очки")
        assertEquals(0, compose.onAllNodesWithText("Новая лига!").fetchSemanticsNodes().size)
        until { runBlocking { graph.battle.seenLeague("u") } == "gold" }
        experience(
            2600, "platinum",
            """{"id":7,"kind":"league_up","payload":{"to":"platinum"},"created_at":"2026-12-20T09:20:00Z"},
               {"id":8,"kind":"achievement_unlocked","payload":{"code":"first_tour"},"created_at":"2026-12-20T09:20:00Z"}""",
        )
        answer("/rest/v1/rpc/mark_xp_events_seen", "", code = 204)
        now = { Instant.parse("2026-12-20T09:22:00Z") }
        compose.onNodeWithText("Туры").performClick()
        compose.onNodeWithText("Батл").performClick()
        await("Новая лига!")
        compose.mainClock.autoAdvance = false
        compose.mainClock.advanceTimeBy(1_600)
        shot("battle-league")
        compose.mainClock.autoAdvance = true
        compose.mainClock.advanceTimeBy(5_000)
        until { compose.onAllNodesWithText("Новая лига!").fetchSemanticsNodes().isEmpty() }
        assertEquals("platinum", graph.battle.keptHome("u")?.xp?.league)
        // The site does not congratulate on the same league again; the achievement is still its to say.
        until { sent["/rest/v1/rpc/mark_xp_events_seen"] != null }
        assertEquals("""{"p_ids":[7]}""", sent["/rest/v1/rpc/mark_xp_events_seen"])
    }

    /** The phone has already remembered the league: whoever leaves the tab now would never be congratulated. */
    @Test fun theCelebrationDoesNotWaitForTheNetwork() = runBlocking {
        val graph = open(person)
        until { runBlocking { graph.battle.seenLeague("u") } == "gold" }
        experience(
            2600, "platinum",
            """{"id":7,"kind":"league_up","payload":{"to":"platinum"},"created_at":"2026-12-20T09:20:00Z"}""",
        )
        answers["/rest/v1/rpc/mark_xp_events_seen"] =
            MockResponse.Builder().code(204).headersDelay(20, TimeUnit.SECONDS).build()
        now = { Instant.parse("2026-12-20T09:22:00Z") }
        compose.onNodeWithText("Туры").performClick()
        compose.onNodeWithText("Батл").performClick()
        await("Новая лига!")
    }

    @Test fun aLeagueTheSiteHasCelebratedIsOnlyRemembered() = runBlocking {
        val graph = open(person)
        until { runBlocking { graph.battle.seenLeague("u") } == "gold" }
        experience(2600, "platinum", unseen = "")
        now = { Instant.parse("2026-12-20T09:22:00Z") }
        compose.onNodeWithText("Туры").performClick()
        compose.onNodeWithText("Батл").performClick()
        until { runBlocking { graph.battle.seenLeague("u") } == "platinum" }
        assertEquals(0, compose.onAllNodesWithText("Новая лига!").fetchSemanticsNodes().size)
    }

    @Test fun experienceAndAwards() {
        navigator.show(AppTab.BATTLE)
        navigator.push(Route.Xp)
        app(person)
        await("Опыт и награды")
        await("Всего опыта")
        compose.mainClock.advanceTimeBy(3_000)
        shot("xp")
        compose.onNodeWithText("Первый шаг").performScrollTo()
        shot("xp-achievements")
        compose.onNodeWithText("Первый шаг").performClick()
        await("Поделиться")
        compose.mainClock.advanceTimeBy(3_000)
        shot("xp-achievement")
    }

    /** What was handed to the phone's sheet «Поделиться». */
    private fun shared(): String {
        compose.waitForIdle()
        val chooser = checkNotNull(shadowOf(compose.activity).nextStartedActivity)
        return checkNotNull(IntentCompat.getParcelableExtra(chooser, Intent.EXTRA_INTENT, Intent::class.java))
            .getStringExtra(Intent.EXTRA_TEXT).orEmpty()
    }

    private fun openXp() {
        navigator.show(AppTab.BATTLE)
        navigator.push(Route.Xp)
        app(person)
        await("Всего опыта")
    }

    /** The friend who opens it is invited by this person (docs/xp.md, «Пригласи друга»). */
    @Test fun aSharedMedalInvites() {
        answer("/rest/v1/profiles", """[{"id":"u","username":"aigerim"}]""")
        openXp()
        until { sent["/rest/v1/profiles"] != null }
        compose.onNodeWithText("Поделиться").performScrollTo().performClick()
        assertTrue(shared().endsWith("\nhttps://tourricon.com/u/aigerim?ref=1"))
        compose.onNodeWithText("Первый шаг").performScrollTo().performClick()
        await("Поделиться")
        compose.onAllNodesWithText("Поделиться").onLast().performClick()
        assertTrue(shared().endsWith("\nhttps://tourricon.com/u/aigerim?ref=1"))
    }

    /** The page of the battle is not there while the battle is closed: the home page always is. */
    @Test fun withoutANickAFriendComesToTheHomePage() {
        answer("/rest/v1/profiles", """[{"id":"u","username":null}]""")
        openXp()
        compose.onNodeWithText("Поделиться").performScrollTo().performClick()
        assertTrue(shared().endsWith("\nhttps://tourricon.com/"))
    }

    @Test fun withoutANetworkTheBattleIsWhatItWas() {
        val graph = open(person)
        await("Мои очки")
        val kept = runBlocking { graph.battle.keptHome("u") }
        assertEquals(1240, kept?.xp?.total)
        assertEquals(true, kept?.claimsOpen)
    }

    @Test fun theServerDoesNotAnswer() {
        answer("/rest/v1/rpc/get_battle", """{"message":"x"}""", 500)
        open(person)
        await("Повторить")
        shot("battle-failed")
    }

    @Test
    @Config(qualifiers = "ru-w1000dp-h700dp-land-xhdpi")
    fun onATablet() {
        open(person)
        await("Мои очки")
        compose.mainClock.advanceTimeBy(2_000)
        shot("battle-tablet")
        compose.runOnUiThread { navigator.push(Route.Xp) }
        await("Всего опыта")
        compose.mainClock.advanceTimeBy(3_000)
        shot("xp-tablet")
    }

    @Test
    @Config(qualifiers = "ky-w360dp-h800dp-xhdpi", fontScale = 1.5f)
    fun inKyrgyzWithLargeLetters() {
        app(person)
        compose.runOnUiThread { navigator.show(AppTab.BATTLE) }
        await("Кышкы сезон")
        compose.mainClock.advanceTimeBy(2_000)
        shot("battle-ky-large")
    }

    private companion object {
        /** The battle is not open to this person yet. */
        const val CLOSED = """{"open":false,"season":null,"next":null,"regions":[],"top":[],"me":null}"""
        const val CATALOG = """{"leagues":[
            {"code":"bronze","threshold":0,"names":{"ru":"Бронза","ky":"Коло"}},
            {"code":"silver","threshold":300,"names":{"ru":"Серебро","ky":"Күмүш"}},
            {"code":"gold","threshold":1000,"names":{"ru":"Золото","ky":"Алтын"}},
            {"code":"platinum","threshold":2500,"names":{"ru":"Платина","ky":"Платина"}},
            {"code":"diamond","threshold":5000,"names":{"ru":"Алмаз","ky":"Алмаз"}},
            {"code":"legend","threshold":10000,"names":{"ru":"Легенда","ky":"Легенда"}}],
          "achievements":[
            {"code":"first_tour","rarity":"common","names":{"ru":"Первый шаг"},"descriptions":{"ru":"Первый пройденный тур"}},
            {"code":"alt_4000","rarity":"epic","names":{"ru":"Выше облаков"},"descriptions":{"ru":"Поднимитесь выше 4000 метров"}},
            {"code":"regions_all","rarity":"legendary","names":{"ru":"Пять областей"},"descriptions":{"ru":"Побывайте в пяти областях"}}],
          "rules":[
            {"code":"tour_completed","amount":100,"kind":"earn","params":{}},
            {"code":"review","amount":20,"kind":"earn","params":{}},
            {"code":"claim_base","amount":40,"kind":"claim","params":{"below_altitude":3000}},
            {"code":"claim_3000","amount":80,"kind":"claim","params":{"min_altitude":3000}}]}"""
    }
}
