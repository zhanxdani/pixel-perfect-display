package com.tourricon.app.app

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.Forum
import androidx.compose.material.icons.outlined.Hiking
import androidx.compose.material.icons.outlined.Landscape
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Hiking
import androidx.compose.material.icons.rounded.Landscape
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.Badge
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfoV2
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteDefaults
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteItem
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffold
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffoldDefaults
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteType
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.navigation3.rememberViewModelStoreNavEntryDecorator
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.runtime.rememberDecoratedNavEntries
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.scene.SinglePaneSceneStrategy
import androidx.navigation3.ui.NavDisplay
import com.tourricon.app.R
import com.tourricon.app.core.PollPlan
import com.tourricon.app.core.Polling
import com.tourricon.app.core.backend.SignInGate
import com.tourricon.app.core.backend.SignInScreen
import com.tourricon.app.core.design.AppTheme
import com.tourricon.app.core.design.SharedPhotos
import com.tourricon.app.core.design.badgeText
import com.tourricon.app.core.design.isDark
import com.tourricon.app.features.chats.NoConversation
import com.tourricon.app.features.passport.StampArrival
import com.tourricon.app.features.updates.UpdateOffer

private class TabLook(@param:StringRes val title: Int, val icon: ImageVector, val chosen: ImageVector)

private val AppTab.look: TabLook
    get() = when (this) {
        AppTab.TOURS -> TabLook(R.string.tab_tours, Icons.Outlined.Landscape, Icons.Rounded.Landscape)
        AppTab.BATTLE -> TabLook(R.string.tab_battle, Icons.Outlined.EmojiEvents, Icons.Rounded.EmojiEvents)
        AppTab.HIKE -> TabLook(R.string.tab_hike, Icons.Outlined.Hiking, Icons.Rounded.Hiking)
        AppTab.CHATS -> TabLook(R.string.tab_chats, Icons.Outlined.Forum, Icons.Rounded.Forum)
        AppTab.PROFILE -> TabLook(R.string.tab_profile, Icons.Outlined.Person, Icons.Rounded.Person)
    }

/**
 * The root of the app: the tabs (a bar at the bottom of a phone, a rail at the
 * side of a tablet or an open foldable) and, in every tab, a stack of screens
 * opened by routes, one at a time or two side by side (Panes.kt). Over them,
 * the sign-in screen when an action needs it.
 */
@Composable
fun RootView(navigator: Navigator) {
    val graph = LocalGraph.current
    val gate = graph.gate
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    LaunchedEffect(session != null) { if (session != null) gate.signedIn() }

    // What waits to be read, on the icon of «Чаты».
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val unread by graph.chats.unread.collectAsStateWithLifecycle()
    LaunchedEffect(unread.total) { navigator.setBadge(unread.total, AppTab.CHATS) }
    Polling(PollPlan.COUNTERS, graph.chats.changes, session?.user?.id, online) { graph.chats.count() }

    // A trip may have got into the passport since the last look.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(session?.user?.id, lifecycle) { lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { graph.passport.check() } }
    LaunchedEffect(online, lifecycle) { lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { graph.updates.check() } }

    Box(Modifier.fillMaxSize()) {
        // What lies under the sign-in screen is not read out.
        Box(if (gate.request == null) Modifier else Modifier.clearAndSetSemantics {}) { Tabs(navigator) }
        SignInOverlay(gate)
        StampArrival()
        UpdateOffer()
    }
}

/** The tabs are dark next to a screen that is dark in both themes: «Батл». */
@Composable
private fun Tabs(navigator: Navigator) {
    val appearance = LocalGraph.current.appearance
    val isDark = appearance.current.isDark()
    AppTheme(isDark || appearance.darkScreens > 0) {
        TabBar(navigator) { AppTheme(isDark) { Stacks(navigator) } }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TabBar(navigator: Navigator, content: @Composable () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val colors = MaterialTheme.colorScheme
    val adaptive = NavigationSuiteScaffoldDefaults.navigationSuiteType(currentWindowAdaptiveInfoV2())
    val isBar = adaptive == NavigationSuiteType.NavigationBar ||
        adaptive == NavigationSuiteType.ShortNavigationBarCompact ||
        adaptive == NavigationSuiteType.ShortNavigationBarMedium
    // The keyboard takes the bar's place instead of pushing it up.
    // The camera takes the whole screen.
    val isAlone = navigator.top == Route.Checkin
    val type = if (isAlone || (isBar && WindowInsets.isImeVisible)) NavigationSuiteType.None else adaptive

    NavigationSuiteScaffold(
        navigationSuiteType = type,
        containerColor = colors.background,
        navigationSuiteColors = NavigationSuiteDefaults.colors(
            shortNavigationBarContainerColor = colors.surfaceContainerLowest,
            navigationBarContainerColor = colors.surfaceContainerLowest,
            navigationRailContainerColor = colors.surfaceContainerLowest,
        ),
        navigationItems = {
            AppTab.entries.forEach { tab ->
                val chosen = tab == navigator.selectedTab
                NavigationSuiteItem(
                    selected = chosen,
                    onClick = {
                        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                        navigator.select(tab)
                    },
                    icon = { TabIcon(tab.look, chosen) },
                    label = { TabLabel(stringResource(tab.look.title)) },
                    badge = navigator.badge(tab).takeIf { it > 0 }?.let { { Badge { Text(badgeText(it)) } } },
                )
            }
        },
        content = content,
    )
}

@Composable
private fun TabIcon(look: TabLook, chosen: Boolean) {
    // The tab's name is next to it.
    Icon(if (chosen) look.chosen else look.icon, contentDescription = null)
}

/** Five names in one row: they grow with the phone's text size only as far as they still fit. */
@Composable
private fun TabLabel(text: String) {
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, minOf(density.fontScale, 1.15f))) {
        Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** The stacks of all five tabs: a tab keeps its screens, and their state, while another one is shown. */
@Composable
private fun Stacks(navigator: Navigator) {
    // The phone's «Назад» on the start of a tab leads to the first tab, and from there out of the app.
    BackHandler(navigator.selectedTab != AppTab.TOURS && navigator.stack(navigator.selectedTab).size == 1) {
        navigator.show(AppTab.TOURS)
    }
    val entries = AppTab.entries.associateWith { tab ->
        rememberDecoratedNavEntries(
            backStack = navigator.stack(tab),
            entryDecorators = listOf(
                rememberSaveableStateHolderNavEntryDecorator(),
                rememberViewModelStoreNavEntryDecorator(),
            ),
            entryProvider = { screen ->
                NavEntry(screen, contentKey = "${screen.tab}-${screen.id}", metadata = SideBySide.metadata(screen)) {
                    val own = remember(navigator, it) { navigator.from(it) }
                    CompositionLocalProvider(LocalNavigator provides own) { Screen(it) }
                }
            },
        )
    }
    val motion = MaterialTheme.motionScheme
    val fade = motion.fastEffectsSpec<Float>()
    val slide = motion.defaultSpatialSpec<IntOffset>()
    val session by LocalGraph.current.sessions.session.collectAsStateWithLifecycle()
    WithPanes { panes ->
        AnimatedContent(
            navigator.selectedTab,
            transitionSpec = { fadeIn(fade) togetherWith fadeOut(fade) },
            label = "tab",
        ) { tab ->
            val empty: (@Composable () -> Unit)? = if (tab == AppTab.CHATS && session != null) ({ NoConversation() }) else null
            SharedPhotos { shared ->
                NavDisplay(
                    entries = entries.getValue(tab),
                    onBack = { navigator.back() },
                    sceneStrategies = listOf(SideBySide(panes, empty), SinglePaneSceneStrategy()),
                    sharedTransitionScope = shared,
                    transitionSpec = {
                        (slideInHorizontally(slide) { it / 4 } + fadeIn(fade)) togetherWith
                            (slideOutHorizontally(slide) { -it / 8 } + fadeOut(fade))
                    },
                    popTransitionSpec = {
                        (slideInHorizontally(slide) { -it / 8 } + fadeIn(fade)) togetherWith
                            (slideOutHorizontally(slide) { it / 4 } + fadeOut(fade))
                    },
                )
            }
        }
    }
}

@Composable
private fun SignInOverlay(gate: SignInGate) {
    // Kept while the screen slides away.
    var shown by remember { mutableStateOf<SignInGate.Request?>(null) }
    val visible = remember { MutableTransitionState(false) }
    gate.request?.let { shown = it }
    visible.targetState = gate.request != null
    AnimatedVisibility(
        visible,
        enter = slideInVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { it } + fadeIn(),
        exit = slideOutVertically(MaterialTheme.motionScheme.fastSpatialSpec()) { it } + fadeOut(),
    ) {
        shown?.let { SignInScreen(it, onClose = gate::dismiss) }
    }
}
