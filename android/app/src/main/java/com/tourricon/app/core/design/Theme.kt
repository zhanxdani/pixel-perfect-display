package com.tourricon.app.core.design

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * «Ала-Тоо» for Android (docs/android-native-plan.md, «Вид»): the colours of
 * the iPhone app, the shapes and the motion of Material 3. The phone's
 * wallpaper does not colour the app.
 */
data class Palette(
    val background: Color,
    val surface: Color,
    val accent: Color,
    val onAccent: Color,
    val scheme: ColorScheme,
) {
    companion object {
        private val light = palette(
            background = Color(0xFFFAFAF7),
            surface = Color(0xFFFFFFFF),
            accent = Color(0xFF0F6E74),
            onAccent = Color(0xFFFFFFFF),
            soft = Color(0xFFD6EBEB),
            onSoft = Color(0xFF07393C),
            ink = Color(0xFF171D1E),
            quiet = Color(0xFF5B6668),
            line = Color(0xFFDDE2E1),
            raised = Color(0xFFF1F3F0),
            danger = Color(0xFFB3261E),
            onDanger = Color(0xFFFFFFFF),
            base = lightColorScheme(),
        )
        private val dark = palette(
            background = Color(0xFF0B1216),
            surface = Color(0xFF152027),
            accent = Color(0xFF2AA0A6),
            onAccent = Color(0xFF04181A),
            soft = Color(0xFF16393D),
            onSoft = Color(0xFFBCE6E8),
            ink = Color(0xFFE7ECED),
            quiet = Color(0xFF9DABAE),
            line = Color(0xFF2A363C),
            raised = Color(0xFF1C2A32),
            danger = Color(0xFFF2B8B5),
            onDanger = Color(0xFF601410),
            base = darkColorScheme(),
        )

        fun of(dark: Boolean) = if (dark) this.dark else light

        @Suppress("LongParameterList")
        private fun palette(
            background: Color, surface: Color, accent: Color, onAccent: Color, soft: Color, onSoft: Color,
            ink: Color, quiet: Color, line: Color, raised: Color, danger: Color, onDanger: Color, base: ColorScheme,
        ) = Palette(
            background, surface, accent, onAccent,
            base.copy(
                primary = accent, onPrimary = onAccent, primaryContainer = soft, onPrimaryContainer = onSoft,
                secondary = accent, onSecondary = onAccent, secondaryContainer = soft, onSecondaryContainer = onSoft,
                tertiary = accent, onTertiary = onAccent, tertiaryContainer = soft, onTertiaryContainer = onSoft,
                background = background, onBackground = ink, surface = background, onSurface = ink,
                surfaceVariant = raised, onSurfaceVariant = quiet, surfaceTint = accent,
                surfaceContainerLowest = surface, surfaceContainerLow = surface, surfaceContainer = surface,
                surfaceContainerHigh = raised, surfaceContainerHighest = raised,
                outline = quiet, outlineVariant = line, error = danger, onError = onDanger,
            ),
        )
    }
}

/** Distances between things: 4, 8, 12, 16, 24. */
object Space {
    val xs = 4.dp
    val s = 8.dp
    val m = 12.dp
    val l = 16.dp
    val xl = 24.dp
}

object Radius {
    val card = 24.dp
    val control = 16.dp

    /** Between the rows of one group. */
    val inner = 6.dp
}

/** Text and cards do not stretch over a tablet. */
val ReadableWidth = 600.dp

@Composable
fun Appearance.isDark(): Boolean = when (this) {
    Appearance.SYSTEM -> isSystemInDarkTheme()
    Appearance.LIGHT -> false
    Appearance.DARK -> true
}

@Composable
fun AppTheme(dark: Boolean, content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = Palette.of(dark).scheme,
        motionScheme = MotionScheme.expressive(),
        shapes = Shapes(
            small = RoundedCornerShape(12.dp),
            medium = RoundedCornerShape(Radius.control),
            large = RoundedCornerShape(Radius.card),
        ),
        content = content,
    )
}
