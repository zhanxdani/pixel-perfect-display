package com.tourricon.app.core.design

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** A line the app says by itself in the middle of a conversation or a list. */
@Composable
fun Note(text: String, modifier: Modifier = Modifier, tone: Tone = Tone.NEUTRAL, title: String? = null, icon: ImageVector? = null) {
    val (background, ink) = tone.colors()
    Surface(modifier.fillMaxWidth(), shape = RoundedCornerShape(Radius.control), color = background, contentColor = ink) {
        Row(Modifier.padding(Space.m), Arrangement.spacedBy(Space.m)) {
            Icon(
                icon ?: when (tone) {
                    Tone.WARNING -> Icons.Rounded.Shield
                    Tone.BAD -> Icons.Rounded.ErrorOutline
                    else -> Icons.Rounded.Info
                },
                null,
                Modifier.size(20.dp),
            )
            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                if (title != null) Text(title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                Text(text, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

/** What is shown was read earlier: there is no network. */
@Composable
fun OfflineNote(text: Int, modifier: Modifier = Modifier) =
    Note(stringResource(text), modifier, icon = Icons.Rounded.CloudOff)

/** Nothing here yet: why, and what can be done about it. */
@Composable
fun NoticeCard(
    icon: ImageVector,
    title: String,
    text: String?,
    action: String? = null,
    kind: ButtonKind = ButtonKind.PRIMARY,
    onAction: () -> Unit = {},
) = AppCard {
    Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.m)) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
            Icon(icon, null, Modifier.size(28.dp), tint = MaterialTheme.colorScheme.primary)
            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.xs)) {
                Text(
                    title,
                    Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                if (text != null) Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (action != null) AppButton(action, onAction, kind = kind)
    }
}
