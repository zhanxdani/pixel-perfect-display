package com.tourricon.app.core.design

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** What a state means for the person: its colour says it, the text says it too. */
enum class Tone { ACCENT, GOOD, WARNING, BAD, NEUTRAL }

/** The tone's background and the text on it. */
@Composable
fun Tone.colors(): Pair<Color, Color> {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() < 0.5f
    return when (this) {
        Tone.ACCENT -> scheme.primaryContainer to scheme.onPrimaryContainer
        Tone.GOOD -> if (dark) Color(0xFF14391F) to Color(0xFFB4E6BF) else Color(0xFFDCF1DF) to Color(0xFF10491F)
        Tone.WARNING -> if (dark) Color(0xFF3E2B0B) to Color(0xFFF8D79A) else Color(0xFFFCEBCB) to Color(0xFF5E3C00)
        Tone.BAD -> if (dark) Color(0xFF452019) to Color(0xFFF7C1BA) else Color(0xFFFBE0DC) to Color(0xFF7A1C14)
        Tone.NEUTRAL -> scheme.surfaceContainerHigh to scheme.onSurfaceVariant
    }
}

/** A short word about the state of a thing: «Подтверждена», «Новый». */
@Composable
fun Pill(text: String, tone: Tone, modifier: Modifier = Modifier) {
    val (background, ink) = tone.colors()
    Surface(modifier, shape = CircleShape, color = background, contentColor = ink) {
        Text(
            text,
            Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

/** The number on a badge: past ninety-nine it says only that there are many. */
fun badgeText(count: Int): String = if (count > 99) "99+" else "$count"
