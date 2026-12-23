package com.tourricon.app.features.chats

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.Note
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.rememberFormat
import com.tourricon.app.features.tours.words
import java.time.Instant
import kotlinx.coroutines.launch

/**
 * «Пожаловаться на переписку» (docs/chat-safety.md, шаг 2): a reason, a
 * comment, and the note that a moderator will see the last 50 messages. After
 * a report on a friend the person may block them; [blockId] is their account.
 */
@Composable
fun ChatReportSheet(
    key: ChatKey,
    name: String,
    blockId: String?,
    reportsFrom: Instant?,
    onClose: () -> Unit,
    onBlocked: () -> Unit,
) {
    val chats = LocalGraph.current.chats
    val scope = rememberCoroutineScope()
    val format = rememberFormat()
    var reason by rememberSaveable { mutableStateOf(SafetyRules.REASONS.first().first) }
    var comment by rememberSaveable { mutableStateOf("") }
    var sent by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<Int?>(null) }

    /** One question to the server at a time; its failure is said over the button. */
    fun ask(words: (Throwable) -> Int, question: suspend () -> Unit, done: () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            quietly { question() }.onSuccess { done() }.onFailure { problem = words(it) }
            busy = false
        }
    }

    AppSheet(onClose) { slideAway ->
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = Space.xl).padding(bottom = Space.xl),
            Arrangement.spacedBy(Space.l),
        ) {
            SheetTitle(stringResource(R.string.chats_report_title))
            if (sent) {
                Note(stringResource(R.string.chats_report_sent), tone = Tone.GOOD)
                if (blockId != null) Quiet(words(R.string.chats_report_blockText, "name" to name))
            } else {
                Quiet(stringResource(R.string.chats_report_text))
                Reasons(reason) { reason = it }
                FormField(
                    stringResource(R.string.chats_report_comment), comment, { comment = it },
                    lines = 3..8,
                    keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
                Quiet(stringResource(R.string.chats_report_consent))
            }
            problem?.let {
                val from = reportsFrom?.atZone(BISHKEK)?.toLocalDate()?.let(format::dayAndMonth).orEmpty()
                Note(words(it, "date" to from), tone = Tone.BAD)
            }
            if (!sent) {
                AppButton(
                    stringResource(R.string.chats_report_send),
                    {
                        ask(
                            SafetyRules::reportError,
                            { chats.api.report(key, reason, comment.trim().ifEmpty { null }) },
                        ) {
                            sent = true
                            chats.startSenders()
                        }
                    },
                    busy = busy,
                )
                return@Column
            }
            if (blockId != null) {
                AppButton(
                    stringResource(R.string.chats_report_block),
                    {
                        ask(
                            { if (it.isOffline) R.string.chats_error_offline else R.string.chats_report_error_generic },
                            { chats.api.block(blockId) },
                        ) {
                            onClose()
                            onBlocked()
                        }
                    },
                    kind = ButtonKind.DANGER,
                    enabled = !busy,
                )
            }
            AppButton(stringResource(R.string.chats_report_done), slideAway, kind = ButtonKind.SECONDARY)
        }
    }
}

@Composable
private fun Reasons(chosen: String, onChoose: (String) -> Unit) = RowGroup(
    SafetyRules.REASONS.map { (reason, words) ->
        {
            Row(
                Modifier.fillMaxWidth().selectable(chosen == reason, role = Role.RadioButton) { onChoose(reason) }
                    .heightIn(min = 56.dp).padding(horizontal = Space.l, vertical = Space.s),
                Arrangement.spacedBy(Space.m),
                Alignment.CenterVertically,
            ) {
                RadioButton(chosen == reason, onClick = null)
                Text(stringResource(words), style = MaterialTheme.typography.bodyLarge)
            }
        }
    },
    Modifier.selectableGroup(),
)
