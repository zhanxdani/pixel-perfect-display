package com.tourricon.app.core.design

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** A block of content on the page. */
@Composable
fun AppCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Surface(
        modifier.fillMaxWidth(),
        shape = RoundedCornerShape(Radius.card),
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
    ) {
        Column(content = content)
    }
}

/** Round the card whose page stands beside, on a big screen. */
@Composable
fun openBorder(isOpen: Boolean): BorderStroke? = if (isOpen) BorderStroke(2.dp, MaterialTheme.colorScheme.primary) else null

/** The title over a group of rows or cards. */
@Composable
fun SectionHeader(title: String, modifier: Modifier = Modifier) {
    Text(
        title,
        modifier.padding(horizontal = Space.l, vertical = Space.xs).semantics { heading() },
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.primary,
    )
}

/**
 * Rows that belong together, the way Android's own settings draw them: each on
 * its own piece, large corners outside the group and small ones between.
 *
 *     RowGroup(listOf({ ListRow("Мои отзывы", Icons.Rounded.Star) { … } }, { … }))
 */
@Composable
fun RowGroup(rows: List<@Composable () -> Unit>, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(GroupGap)) {
        rows.forEachIndexed { index, row ->
            GroupPiece(index, rows.lastIndex, content = row)
        }
    }
}

/** What stands between two pieces of a group. */
val GroupGap = 2.dp

/** One piece of a group whose rows come one by one, in a long list. */
@Composable
fun GroupPiece(index: Int, last: Int, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val top = if (index == 0) Radius.card else Radius.inner
    val bottom = if (index == last) Radius.card else Radius.inner
    Surface(
        modifier.fillMaxWidth().clip(RoundedCornerShape(top, top, bottom, bottom)),
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
        content = content,
    )
}

/**
 * One row: an icon, a title with a note under it, a value on the right, an
 * arrow when the row opens a screen. [isOpen]: that screen stands beside.
 */
@Composable
fun ListRow(
    title: String,
    icon: ImageVector,
    modifier: Modifier = Modifier,
    note: String? = null,
    value: String? = null,
    opens: Boolean = true,
    isOpen: Boolean = false,
    onClick: () -> Unit,
) {
    val ground = if (isOpen) MaterialTheme.colorScheme.primaryContainer else Color.Transparent
    ListRowLayout(modifier.background(ground).semantics { if (isOpen) selected = true }.clickable(role = Role.Button, onClick = onClick), icon) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            if (note != null) {
                Text(
                    note,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (value != null) {
            Text(
                value,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (opens) {
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.outline)
        }
    }
}

@Composable
private fun ListRowLayout(modifier: Modifier, icon: ImageVector, content: @Composable RowScope.() -> Unit) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = Space.l, vertical = Space.m),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.l),
    ) {
        Icon(icon, null, Modifier.size(24.dp), tint = MaterialTheme.colorScheme.primary)
        content()
    }
}
