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

/**
 * Where the app is: the chosen tab and what is open on top of each tab.
 * Sections move people around only through it:
 *
 *     LocalNavigator.current.open(Route.Tour("horse-trek"))
 *
 * It outlives a rotation, and a kill of the app in the background.
 */
class Navigator(private val saved: SavedStateHandle) : ViewModel() {
    var selectedTab by mutableStateOf(AppTab.TOURS)
        private set

    private val stacks: Map<AppTab, SnapshotStateList<Screen>> =
        AppTab.entries.associateWith { mutableStateListOf(Screen(it)) }
    private var lastId = 0L

    /** Grows when the person taps the tab they are on: a tab's own page returns to its start. */
    private val reselected = mutableStateMapOf<AppTab, Int>()

    private val badges = mutableStateMapOf<AppTab, Int>()

    init {
        restore()
    }

    fun stack(tab: AppTab): SnapshotStateList<Screen> = stacks.getValue(tab)

    fun routes(tab: AppTab): List<Route> = stack(tab).mapNotNull { it.route }

    fun reselectCount(tab: AppTab): Int = reselected[tab] ?: 0

    /** The number on a tab's icon (unread messages on «Чаты»); the section sets it. */
    fun badge(tab: AppTab): Int = badges[tab] ?: 0

    fun setBadge(count: Int, tab: AppTab) {
        badges[tab] = maxOf(0, count)
    }

    /** Opens a route in its tab, on top of what is open there: a link from outside, another section's place. */
    fun open(route: Route) = open(route, route.tab)

    /** Opens a route on top of the current screen: «Назад» returns to it. */
    fun push(route: Route) = open(route, selectedTab)

    private fun open(route: Route, tab: AppTab) {
        selectedTab = tab
        stack(tab).add(Screen(tab, route, ++lastId))
        save()
    }

    /** Shows a tab's own page. */
    fun show(tab: AppTab) {
        selectedTab = tab
        toStart(tab)
        save()
    }

    /** Closes the top screen of the current tab. False: nothing was open. */
    fun back(): Boolean = close(stack(selectedTab).last())

    /** Closes this screen, unless it is a tab's own or already closed. */
    fun close(screen: Screen): Boolean {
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

    /** A place in its own tab; null leads nowhere. */
    fun open(target: RouteTarget?) {
        when (target) {
            is RouteTarget.Tab -> show(target.tab)
            is RouteTarget.To -> open(target.route)
            null -> Unit
        }
    }

    private fun toStart(tab: AppTab) {
        val stack = stack(tab)
        if (stack.size > 1) stack.removeRange(1, stack.size)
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
