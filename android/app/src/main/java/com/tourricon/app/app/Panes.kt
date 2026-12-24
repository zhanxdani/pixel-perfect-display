package com.tourricon.app.app

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.VerticalDivider
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfoV2
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.scene.Scene
import androidx.navigation3.scene.SceneStrategy
import androidx.navigation3.scene.SceneStrategyScope
import androidx.navigation3.ui.NavDisplay
import com.tourricon.app.core.design.WithoutSharedPhotos

/*
 * Big screens: on a tablet or an open foldable a list keeps its place at the
 * left while what is opened from it stands beside. The stacks of the tabs stay
 * the same (Navigator.kt), so a phone may be unfolded, or a tablet turned, in
 * the middle of anything.
 */

/** What a screen does on a big screen. */
enum class Pane {
    /** Stays at the left while another screen is open over it. */
    LIST,

    /** Stands beside the list it was opened from. */
    PAGE,

    /** Takes the whole place. */
    WHOLE,
}

val Screen.pane: Pane
    get() = when (route) {
        null, Route.MyBookings, Route.SavedTours, Route.Notifications, Route.Contests, is Route.Contest, Route.MyEntries -> Pane.LIST
        Route.Checkin -> Pane.WHOLE
        else -> Pane.PAGE
    }

/** The screen has another one beside it. */
private val LocalBeside = staticCompositionLocalOf { false }

/** What stands beside this list: the row it was opened from is marked. On a phone nothing does. */
@Composable
fun routeBeside(): Route? = if (LocalBeside.current) LocalNavigator.current.opened else null

/** The width of the list, and of the hinge between it and the page. */
data class Panes(val list: Dp, val hinge: Dp = 0.dp)

/**
 * How the place beside the tabs, [width] wide from [start], is shared; null:
 * one screen at a time. [isFoldable]: the screen opens like a book; [hinge]:
 * where it is bent, or parted, just now.
 */
fun panes(width: Dp, height: Dp, start: Dp = 0.dp, isFoldable: Boolean = false, hinge: ClosedRange<Dp>? = null): Panes? {
    if (hinge != null && minOf(hinge.start - start, start + width - hinge.endInclusive) >= 220.dp) {
        return Panes(hinge.start - start, hinge.endInclusive - hinge.start)
    }
    return when {
        // A phone on its side.
        height < 480.dp -> null
        width >= 740.dp -> Panes((width * 0.4f).coerceIn(320.dp, 412.dp))
        isFoldable && width >= 560.dp -> Panes(width / 2)
        else -> null
    }
}

/** Measures the place and gives the way to share it. */
@Composable
fun WithPanes(content: @Composable (Panes?) -> Unit) = BoxWithConstraints {
    val density = LocalDensity.current
    val hinges = currentWindowAdaptiveInfoV2().windowPosture.hingeList.filter { it.isVertical }
    val bent = hinges.firstOrNull { it.isSeparating || it.isOccluding }?.bounds
    val window = with(density) { LocalWindowInfo.current.containerSize.width.toDp() }
    content(
        panes(
            maxWidth, maxHeight, window - maxWidth, hinges.isNotEmpty(),
            bent?.let { with(density) { it.left.toDp()..it.right.toDp() } },
        ),
    )
}

/** Puts the last list of a stack and what is open over it side by side. [empty]: what stands there while nothing is open. */
class SideBySide(private val panes: Panes?, private val empty: (@Composable () -> Unit)?) : SceneStrategy<Screen> {
    override fun SceneStrategyScope<Screen>.calculateScene(entries: List<NavEntry<Screen>>): Scene<Screen>? {
        val top = entries.last()
        if (panes == null || top.pane == Pane.WHOLE) return null
        val under = entries.dropLast(1)
        val list = under.lastOrNull { it.pane == Pane.LIST }
        return when {
            list != null -> SideBySideScene(list, top, under, panes, null)
            empty != null -> SideBySideScene(top, null, under, panes, empty)
            else -> null
        }
    }

    companion object {
        private const val PANE = "pane"

        fun metadata(screen: Screen): Map<String, Any> = mapOf(PANE to screen.pane)

        private val NavEntry<Screen>.pane get() = metadata[PANE] as? Pane
    }
}

private data class SideBySideScene(
    val list: NavEntry<Screen>,
    val page: NavEntry<Screen>?,
    override val previousEntries: List<NavEntry<Screen>>,
    val panes: Panes,
    val empty: (@Composable () -> Unit)?,
) : Scene<Screen> {
    // The same list with another page is the same scene: only the page changes.
    override val key: Any = "beside-${list.contentKey}"
    override val entries = listOfNotNull(list, page)

    // The list only makes room: nothing slides over the whole screen.
    override val metadata: Map<String, Any> =
        NavDisplay.transitionSpec { fadeIn() togetherWith fadeOut() } +
            NavDisplay.popTransitionSpec { fadeIn() togetherWith fadeOut() } +
            NavDisplay.predictivePopTransitionSpec { fadeIn() togetherWith fadeOut() }

    override val content: @Composable () -> Unit = {
        // The card of a tour and its page are seen together: the photo cannot be in both.
        WithoutSharedPhotos {
            Row(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                Box(Modifier.width(panes.list).fillMaxHeight().consumeWindowInsets(WindowInsets.safeDrawing.only(WindowInsetsSides.End))) {
                    CompositionLocalProvider(LocalBeside provides true) { list.Content() }
                }
                if (panes.hinge > 0.dp) Spacer(Modifier.width(panes.hinge)) else VerticalDivider()
                Box(Modifier.weight(1f).fillMaxHeight().consumeWindowInsets(WindowInsets.safeDrawing.only(WindowInsetsSides.Start))) {
                    val motion = MaterialTheme.motionScheme
                    val fade = motion.defaultEffectsSpec<Float>()
                    val slide = motion.defaultSpatialSpec<IntOffset>()
                    AnimatedContent(
                        page,
                        transitionSpec = { (slideInHorizontally(slide) { it / 12 } + fadeIn(fade)) togetherWith fadeOut(fade) },
                        contentKey = { it?.contentKey },
                        label = "page",
                    ) { shown -> if (shown != null) shown.Content() else empty?.invoke() }
                }
            }
        }
    }
}
