package com.tourricon.app.app

import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** One open screen of a tab. The start of the tab has no route; [id] tells two openings of one route apart. */
@Serializable
data class Screen(val tab: AppTab, val route: Route? = null, val id: Long = 0)

/** How a screen moves the person around: `LocalNavigator.current.open(Route.Tour("horse-trek"))`. */
interface Navigation {
    /** What the person sees: the top of the chosen tab. */
    val top: Route?

    /** What is open from this screen. On a big screen both are seen, and the list marks the row. */
    val opened: Route?

    /** Grows when the person taps the tab they are on: a tab's own page returns to its start. */
    fun reselectCount(tab: AppTab): Int

    /** Opens a route on top of this screen: «Назад» returns to it. */
    fun push(route: Route)

    /** Opens a route in its tab, on top of what is open there: a link from outside, another section's place. */
    fun open(route: Route)

    /** Shows a tab's own page. */
    fun show(tab: AppTab)

    /** Closes this screen, unless it is a tab's own or already closed. */
    fun close(screen: Screen): Boolean

    /** A place in its own tab; null leads nowhere. */
    fun open(target: RouteTarget?) {
        when (target) {
            is RouteTarget.Tab -> show(target.tab)
            is RouteTarget.To -> open(target.route)
            null -> Unit
        }
    }
}

/**
 * Where the app is: the chosen tab and what is open on top of each tab.
 * It outlives a rotation, and a kill of the app in the background.
 */
class Navigator(private val saved: SavedStateHandle) : ViewModel(), Navigation {
    var selectedTab by mutableStateOf(AppTab.TOURS)
        private set

    private val stacks: Map<AppTab, SnapshotStateList<Screen>> =
        AppTab.entries.associateWith { mutableStateListOf(Screen(it)) }
    private var lastId = 0L

    private val reselected = mutableStateMapOf<AppTab, Int>()

    private val badges = mutableStateMapOf<AppTab, Int>()

    init {
        restore()
    }

    fun stack(tab: AppTab): SnapshotStateList<Screen> = stacks.getValue(tab)

    fun routes(tab: AppTab): List<Route> = stack(tab).mapNotNull { it.route }

    override fun reselectCount(tab: AppTab): Int = reselected[tab] ?: 0

    override val top: Route? get() = stack(selectedTab).last().route

    override val opened: Route? get() = null

    /** The number on a tab's icon (unread messages on «Чаты»); the section sets it. */
    fun badge(tab: AppTab): Int = badges[tab] ?: 0

    fun setBadge(count: Int, tab: AppTab) {
        badges[tab] = maxOf(0, count)
    }

    override fun open(route: Route) = open(route, route.tab)

    override fun push(route: Route) = open(route, selectedTab)

    /** What one screen moves by. On a big screen it may lie beside the page opened from it: the next one takes that page's place. */
    fun from(screen: Screen): Navigation = object : Navigation by this {
        override val opened: Route? get() = stack(screen.tab).let { it.getOrNull(it.indexOf(screen) + 1)?.route }

        override fun push(route: Route) {
            // A second tap on the same row.
            if (opened == route && stack(screen.tab).last().route == route) return
            closeAbove(screen)
            open(route, screen.tab)
        }

        override fun open(route: Route) = if (route.tab == screen.tab) push(route) else this@Navigator.open(route)

        override fun open(target: RouteTarget?) = super.open(target)
    }

    private fun open(route: Route, tab: AppTab) {
        selectedTab = tab
        stack(tab).add(Screen(tab, route, ++lastId))
        save()
    }

    override fun show(tab: AppTab) {
        selectedTab = tab
        toStart(tab)
        save()
    }

    /** Closes the top screen of the current tab. False: nothing was open. */
    fun back(): Boolean = close(stack(selectedTab).last())

    override fun close(screen: Screen): Boolean {
        if (screen.route == null || !stack(screen.tab).remove(screen)) return false
        save()
        return true
    }

    /** The tab bar: a tap on the current tab returns it to its start. */
    fun select(tab: AppTab) {
        if (tab == selectedTab) {
            toStart(tab)
            reselected[tab] = reselectCount(tab) + 1
        } else {
            selectedTab = tab
        }
        save()
    }

    /** A https://tourricon.com/… link from a letter, a messenger or a notification. */
    fun open(uri: Uri) = open(RouteParser.parse(uri))

    private fun toStart(tab: AppTab) = closeAbove(stack(tab).first())

    private fun closeAbove(screen: Screen) {
        val stack = stack(screen.tab)
        val place = stack.indexOf(screen)
        if (place in 0..<stack.lastIndex) stack.removeRange(place + 1, stack.size)
    }

    @Serializable
    private data class Saved(val tab: AppTab, val screens: List<Screen>)

    private fun save() {
        val open = stacks.values.flatMap { stack -> stack.filter { it.route != null } }
        saved[KEY] = Json.encodeToString(Saved(selectedTab, open))
    }

    private fun restore() {
        val text = saved.get<String>(KEY) ?: return
        // Written by another version of the app: start from the first tab.
        val state = runCatching { Json.decodeFromString<Saved>(text) }.getOrNull() ?: return
        selectedTab = state.tab
        for (screen in state.screens) stack(screen.tab).add(screen)
        lastId = state.screens.maxOfOrNull { it.id } ?: 0
    }

    private companion object {
        const val KEY = "navigator"
    }
}
