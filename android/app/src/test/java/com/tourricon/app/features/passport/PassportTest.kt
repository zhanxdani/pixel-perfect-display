package com.tourricon.app.features.passport

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.semantics.SemanticsActions
import com.tourricon.app.ScreenTest
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.Appearance
import com.tourricon.app.features.battle.BattleRules
import java.time.Instant
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.annotation.Config

/** «Паспорт путешественника»: the map, the pages of stamps and a new stamp. */
class PassportTest : ScreenTest() {
    private fun stamp(key: String, name: String, region: String?, kind: String?, day: String = "2026-07-10", visits: Int = 1) =
        """{"key":"$key","location_id":null,"name":"$name","region":${region?.let { "\"$it\"" }},"first_at":"$day","visits":$visits,"tours":1,"hikes":0,"kind":${kind?.let { "\"$it\"" }}}"""

    private val old = listOf(
        stamp("loc:1", "Сон-Куль", "naryn", "lake", "2026-06-15", 3),
        stamp("loc:2", "Таш-Рабат", "naryn", null, "2026-06-17"),
        stamp("loc:3", "Перевал Тосор", "issyk_kul", "pass", "2026-08-02"),
        stamp("loc:4", "Ала-Куль", "issyk_kul", "multiday", "2026-08-05"),
        stamp("loc:5", "Пик Учитель", "chui", "peak", "2026-09-12"),
        stamp("loc:6", "Каракол, зимний лагерь", "issyk_kul", "winter", "2026-12-06"),
        stamp("loc:7", "Чимган", null, "tent", "2026-05-01"),
    )

    private fun passport(stamps: List<String> = old) = answer(
        "/rest/v1/rpc/my_passport",
        """{"stamps":[${stamps.joinToString()}],"regions":[{"code":"naryn","stamps":2,"first_at":"2026-06-15"},
            {"code":"issyk_kul","stamps":3,"first_at":"2026-08-02"},{"code":"chui","stamps":1,"first_at":"2026-09-12"}]}""",
    )

    @Before fun server() {
        now = { Instant.parse("2026-12-20T09:20:00Z") }
        passport()
        season("active")
    }

    private fun season(status: String) = answer(
        "/rest/v1/rpc/get_battle",
        """{"open":true,"season":{"code":"winter","status":"$status","starts_at":"2026-12-01T00:00:00Z","ends_at":"2027-03-01T00:00:00Z"},
          "regions":[${BattleRules.REGIONS.mapIndexed { i, code -> """{"code":"$code","points":${900 - i * 100},"place":${i + 1}}""" }.joinToString()}],
          "me":{"joined":true,"region":"naryn","points":340}}""",
    )

    private fun open(look: Appearance = Appearance.LIGHT) {
        navigator.open(Route.Passport)
        app(person, look)
        await("Мои места")
    }

    @Test fun theMapAndThePages() {
        open()
        await("Чуйская область")
        shot("passport")
        compose.onNodeWithContentDescription("Нарынская область").performSemanticsAction(SemanticsActions.OnClick)
        await("Нарынская область: штампов — 2")
        compose.onNodeWithContentDescription("Нарынская область").assertIsSelected()
        until { compose.onAllNodesWithContentDescription("Таш-Рабат, впервые 17 июня 2026, посещений: 1").fetchSemanticsNodes().isNotEmpty() }
        shot("passport-region")
        compose.onNodeWithContentDescription("Нарынская область").performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithText("Сезон").performClick()
        await("Ваша область: Нарынская область — 5 место в сезоне")
        shot("passport-season")
    }

    /** Before the first season the regions come in their order, all at zero: those are no places. */
    @Test fun aSeasonThatHasNotBegunHasNoPlaces() {
        season("upcoming")
        open()
        compose.onNodeWithText("Сезон").performClick()
        await("Сезон сейчас не идёт.")
    }

    @Test
    @Config(qualifiers = "ru-w1000dp-h700dp-land-xhdpi")
    fun onATablet() {
        open(Appearance.DARK)
        await("Чуйская область")
        shot("passport-tablet")
    }

    @Test
    @Config(qualifiers = "ky-w360dp-h800dp-xhdpi", fontScale = 1.5f)
    fun largeText() {
        navigator.open(Route.Passport)
        app(person)
        until { compose.onAllNodesWithText("7").fetchSemanticsNodes().isNotEmpty() }
        shot("passport-large")
    }

    @Test fun aNewStampIsToldOfOnceAndStruck() {
        navigator.show(AppTab.PROFILE)
        val graph = app(person)
        // The first look only remembers.
        until { graph.passport.passport != null }
        assertEquals(0, compose.onAllNodesWithText("Новый штамп!").fetchSemanticsNodes().size)
        passport(old + stamp("loc:8", "Ала-Арча", "chui", "peak", "2026-12-19"))
        now = { Instant.parse("2026-12-20T10:30:00Z") }
        compose.runOnUiThread { graph.scope.launch { graph.passport.check() } }
        compose.mainClock.autoAdvance = false
        compose.waitUntil(10_000) {
            compose.mainClock.advanceTimeByFrame()
            compose.onAllNodesWithText("Новый штамп!").fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals(setOf("loc:8"), graph.passport.fresh)
        compose.mainClock.advanceTimeBy(1_340)
        shot("passport-swing")
        compose.mainClock.autoAdvance = true
        until { graph.passport.fresh.isEmpty() }
        compose.mainClock.advanceTimeBy(2_000)
        shot("passport-arrival")
        compose.onNodeWithText("Открыть паспорт").performClick()
        await("Мои места")
        until { compose.onAllNodesWithText("Новый штамп!").fetchSemanticsNodes().isEmpty() }
        now = { Instant.parse("2026-12-20T12:30:00Z") }
        val asked = compose.runOnUiThread { graph.scope.launch { graph.passport.check() } }
        until { asked.isCompleted }
        assertTrue(graph.passport.news.isEmpty())
    }

    @Test fun anEmptyPassport() {
        answer("/rest/v1/rpc/my_passport", """{"stamps":[],"regions":[]}""")
        open()
        await("Паспорт пока пуст")
        shot("passport-empty")
        compose.onNodeWithText("Найти тур").performClick()
        until { navigator.selectedTab == AppTab.TOURS }
    }

    @Test fun withoutAnAnswer() {
        answer("/rest/v1/rpc/my_passport", """{"message":"down"}""", 500)
        navigator.open(Route.Passport)
        app(person)
        await("Не удалось открыть паспорт")
        passport()
        compose.onNodeWithText("Повторить").performClick()
        await("Мои места")
    }

    @Test fun whatIsUnderAFinger() {
        assertEquals("naryn", regionAt(553f, 226f, 40f))
        assertEquals("bishkek", regionAt(500f, 70f, 40f))
        assertEquals("osh_city", regionAt(334f, 360f, 40f))
        assertEquals(null, regionAt(5f, 5f, 40f))
        // Every region has a drawn shape and is found in its middle, apart from the cities, whose labels stand aside.
        assertEquals(BattleRules.REGIONS.toSet(), KyrgyzstanMapData.regions.map { it.code }.toSet())
        for (region in KyrgyzstanMapData.regions.filter { it.circle == null }) {
            assertEquals(region.code, regionAt(region.labelX, region.labelY, 0f))
        }
    }

    @Test fun rules() {
        val passport = Passport(
            listOf(PassportStamp("a", region = "osh"), PassportStamp("b"), PassportStamp("c", region = "chui"), PassportStamp("d", region = "mars")),
        )
        assertEquals(listOf("chui", "osh", null), passport.pages.map { it.region })
        assertEquals(listOf("b", "d"), passport.pages.last().stamps.map { it.key })
        assertEquals("10.07.26", stampDate("2026-07-10T00:00:00Z"))
        assertTrue((0..200).all { tilt("loc:$it") in -8f..8f })
        assertEquals("ПЕРЕВАЛ ТОСОР", RingName("ПЕРЕВАЛ ТОСОР", Color.Black).shown)
        assertEquals(14f, RingName("СОН-КУЛЬ", Color.Black).size)
        assertTrue(RingName("ОЧЕНЬ ДЛИННОЕ НАЗВАНИЕ УРОЧИЩА НА САМОМ КРАЮ", Color.Black).shown.endsWith("…"))
        val press = StampPress { 1_000 }
        assertEquals(listOf(700L, 700L + StampTool.DURATION, 700L + 2 * StampTool.DURATION), listOf(press.turn(700), press.turn(), press.turn()))
        assertEquals(0f, StampTool.pose(0.8f).y)
        assertEquals(1f, StampTool.pose(0.85f).alpha)
        assertEquals(0f, StampTool.pose(1.15f).alpha)
    }
}
