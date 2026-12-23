package com.tourricon.app.core.design

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tourricon.app.R
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** One of several choices in a row: a tour type, a region, a status. */
@Composable
fun ChoiceChip(
    text: String,
    chosen: Boolean,
    modifier: Modifier = Modifier,
    /** How many things it leads to. */
    count: Int? = null,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    FilterChip(
        selected = chosen,
        onClick = onClick,
        label = { Text(text, style = MaterialTheme.typography.labelLarge) },
        modifier = modifier,
        leadingIcon = if (chosen) {
            { Icon(Icons.Rounded.Check, null, Modifier.size(FilterChipDefaults.IconSize)) }
        } else {
            null
        },
        trailingIcon = count?.let {
            { Text("$it", style = MaterialTheme.typography.labelMedium, color = if (chosen) colors.onPrimary else colors.onSurfaceVariant) }
        },
        shape = CircleShape,
        colors = FilterChipDefaults.filterChipColors(
            containerColor = colors.surfaceContainerLowest,
            labelColor = colors.onSurface,
            selectedContainerColor = colors.primary,
            selectedLabelColor = colors.onPrimary,
            selectedLeadingIconColor = colors.onPrimary,
        ),
        border = FilterChipDefaults.filterChipBorder(true, chosen, borderColor = colors.outlineVariant),
    )
}

/** What the person types to find something. */
@Composable
fun SearchField(value: String, onChange: (String) -> Unit, hint: String, clear: String, modifier: Modifier = Modifier) {
    val focus = LocalFocusManager.current
    val colors = MaterialTheme.colorScheme
    TextField(
        value, onChange, modifier,
        placeholder = { Text(hint, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        leadingIcon = { Icon(Icons.Rounded.Search, null) },
        trailingIcon = if (value.isEmpty()) {
            null
        } else {
            { IconButton({ onChange("") }) { Icon(Icons.Rounded.Close, clear) } }
        },
        singleLine = true,
        shape = CircleShape,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }),
        colors = TextFieldDefaults.colors(
            focusedContainerColor = colors.surfaceContainerLowest,
            unfocusedContainerColor = colors.surfaceContainerLowest,
            focusedIndicatorColor = Color.Transparent,
            unfocusedIndicatorColor = Color.Transparent,
        ),
    )
}

/** A field of a form; [problem] says under it what is wrong. */
@Composable
fun FormField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    hint: String? = null,
    problem: String? = null,
    lines: IntRange = 1..1,
    enabled: Boolean = true,
    keyboard: KeyboardOptions = KeyboardOptions.Default,
) {
    OutlinedTextField(
        value, onChange, modifier.fillMaxWidth(),
        enabled = enabled,
        label = { Text(label) },
        placeholder = hint?.let { { Text(it) } },
        isError = problem != null,
        supportingText = problem?.let { { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }) } },
        singleLine = lines.last == 1,
        minLines = lines.first,
        maxLines = lines.last,
        shape = RoundedCornerShape(Radius.control),
        keyboardOptions = keyboard,
    )
}

/** One of a list too long for chips: a region, a reason. Without a choice the field says what to do. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> PickField(
    label: String,
    chosen: T?,
    options: List<T>,
    name: @Composable (T) -> String,
    modifier: Modifier = Modifier,
    hint: String = "",
    note: String? = null,
    onPick: (T) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(open, { open = it }, modifier) {
        OutlinedTextField(
            chosen?.let { name(it) }.orEmpty(), {},
            Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
            readOnly = true,
            label = { Text(label) },
            placeholder = { Text(hint) },
            supportingText = note?.let { { Text(it) } },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            singleLine = true,
            shape = RoundedCornerShape(Radius.control),
        )
        ExposedDropdownMenu(open, { open = false }, shape = RoundedCornerShape(Radius.control)) {
            for (option in options) {
                DropdownMenuItem({ Text(name(option), style = MaterialTheme.typography.bodyLarge) }, {
                    open = false
                    onPick(option)
                })
            }
        }
    }
}

/** «Я принимаю правила»: the whole line answers to the finger. */
@Composable
fun CheckLine(label: String, checked: Boolean, modifier: Modifier = Modifier, onChange: (Boolean) -> Unit) = Row(
    modifier.fillMaxWidth().clip(RoundedCornerShape(Radius.control))
        .toggleable(checked, role = Role.Checkbox, onValueChange = onChange)
        .heightIn(min = 52.dp).padding(horizontal = Space.xs, vertical = Space.xs),
    Arrangement.spacedBy(Space.m),
    Alignment.CenterVertically,
) {
    Checkbox(checked, null)
    Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
}

/** What went wrong, under the form; read out when it appears. */
@Composable
fun Problem(text: String?, modifier: Modifier = Modifier) {
    if (text == null) return
    Text(
        text,
        modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.error,
    )
}

/** The phone's calendar; days that are not [allowed] do not answer. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DayDialog(day: LocalDate?, years: IntRange, allowed: (LocalDate) -> Boolean, onClose: () -> Unit, onPick: (LocalDate) -> Unit) {
    // The picker counts days in UTC.
    fun day(millis: Long) = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
    val state = rememberDatePickerState(
        initialSelectedDateMillis = day?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli(),
        yearRange = years,
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long) = allowed(day(utcTimeMillis))
        },
    )
    DatePickerDialog(
        onDismissRequest = onClose,
        confirmButton = {
            TextButton({ state.selectedDateMillis?.let { onPick(day(it)) } }, enabled = state.selectedDateMillis != null) {
                Text(stringResource(R.string.dialog_ok))
            }
        },
        dismissButton = { TextButton(onClose) { Text(stringResource(R.string.dialog_cancel)) } },
    ) { DatePicker(state) }
}

/** A field that opens something instead of taking letters: a day, a place on a map. */
@Composable
fun OpeningField(label: String, value: String, icon: ImageVector, modifier: Modifier = Modifier, note: String? = null, onOpen: () -> Unit) =
    Box(modifier) {
        OutlinedTextField(
            value, {}, Modifier.fillMaxWidth().clearAndSetSemantics {},
            readOnly = true,
            label = { Text(label) },
            supportingText = note?.let { { Text(it) } },
            trailingIcon = { Icon(icon, null) },
            singleLine = true,
            shape = RoundedCornerShape(Radius.control),
        )
        Box(
            Modifier.matchParentSize().clip(RoundedCornerShape(Radius.control)).clickable(role = Role.Button, onClick = onOpen)
                .semantics { contentDescription = listOfNotNull(label, value, note).joinToString(". ") },
        )
    }
