package com.tourricon.app.core.design

import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.navigation3.ui.LocalNavAnimatedContentScope

@OptIn(ExperimentalSharedTransitionApi::class)
private val LocalSharedPhotos = staticCompositionLocalOf<SharedTransitionScope?> { null }

/** The screens inside can hand a photo to one another: it grows from a card into the page the card opens. */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun SharedPhotos(content: @Composable (SharedTransitionScope) -> Unit) = SharedTransitionLayout {
    CompositionLocalProvider(LocalSharedPhotos provides this) { content(this) }
}

/** Here photos stay where they are. */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun WithoutSharedPhotos(content: @Composable () -> Unit) = CompositionLocalProvider(LocalSharedPhotos provides null, content)

/** The same [key] on two screens is one photo that moves between them. */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.sharedPhoto(key: String): Modifier {
    val scope = LocalSharedPhotos.current ?: return this
    val shape = RoundedCornerShape(Radius.card)
    return with(scope) {
        this@sharedPhoto.sharedElement(
            rememberSharedContentState(key),
            LocalNavAnimatedContentScope.current,
            clipInOverlayDuringTransition = OverlayClip(shape),
        )
    }
}
