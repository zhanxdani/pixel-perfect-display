package com.tourricon.app.core.design

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/** Primary: the one action of the screen. Secondary: everything next to it. Danger: deletes or signs out. */
enum class ButtonKind { PRIMARY, SECONDARY, DANGER }

/** The button of the app: a capsule that tightens under the finger. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun AppButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    kind: ButtonKind = ButtonKind.PRIMARY,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    /** Shows the wheel instead of the text; the button does not answer meanwhile. */
    busy: Boolean = false,
    fullWidth: Boolean = true,
) {
    val colors = MaterialTheme.colorScheme
    Button(
        onClick = { if (!busy) onClick() },
        shapes = ButtonDefaults.shapes(),
        modifier = (if (fullWidth) modifier.fillMaxWidth() else modifier)
            .heightIn(min = 52.dp)
            .then(if (busy) Modifier.semantics { contentDescription = text } else Modifier),
        enabled = enabled,
        colors = when (kind) {
            ButtonKind.PRIMARY -> ButtonDefaults.buttonColors()
            ButtonKind.SECONDARY -> ButtonDefaults.buttonColors(colors.surfaceContainerLowest, colors.onSurface)
            ButtonKind.DANGER -> ButtonDefaults.buttonColors(colors.surfaceContainerLowest, colors.error)
        },
        border = if (kind == ButtonKind.PRIMARY) null else BorderStroke(1.dp, colors.outlineVariant),
        contentPadding = PaddingValues(horizontal = Space.xl, vertical = Space.m),
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(22.dp), color = colors.onPrimary, strokeWidth = 2.5.dp)
            return@Button
        }
        if (icon != null) {
            Icon(icon, null, Modifier.size(20.dp))
            Spacer(Modifier.width(Space.s))
        }
        Text(
            text,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
        )
    }
}
