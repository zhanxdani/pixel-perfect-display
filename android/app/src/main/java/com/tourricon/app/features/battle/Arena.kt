package com.tourricon.app.features.battle

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.design.AppTheme
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.Space

/** The gold of places, medals and points. */
val Gold = Color(0xFFE8C56A)

/** «Батл» is an arena: it is dark in both themes, as on the site and on the iPhone. */
@Composable
fun Arena(content: @Composable () -> Unit) {
    val appearance = LocalGraph.current.appearance
    DisposableEffect(appearance) {
        appearance.darkScreens++
        onDispose { appearance.darkScreens-- }
    }
    AppTheme(dark = true) {
        CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onBackground, content = content)
    }
}

/** A block of the arena; [highlighted]: the one that is about the person. */
@Composable
fun ArenaCard(
    modifier: Modifier = Modifier,
    highlighted: Boolean = false,
    padding: Dp = Space.l,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(Radius.card)
    val background = if (highlighted) colors.primary.copy(alpha = 0.2f).compositeOver(colors.background) else colors.surfaceContainerLowest
    val border = if (highlighted) BorderStroke(1.dp, colors.primary.copy(alpha = 0.55f)) else null
    val inside = @Composable { Column(Modifier.fillMaxWidth().padding(padding), content = content) }
    if (onClick != null) {
        Surface(onClick, modifier.fillMaxWidth(), shape = shape, color = background, border = border, content = inside)
    } else {
        Surface(modifier.fillMaxWidth(), shape = shape, color = background, border = border, content = inside)
    }
}

/** «2-е место · Нарын» */
@Composable
fun GoldPill(text: String, modifier: Modifier = Modifier, color: Color = Gold) =
    Surface(modifier, shape = CircleShape, color = color.copy(alpha = 0.18f), contentColor = color) {
        Text(
            text,
            Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
