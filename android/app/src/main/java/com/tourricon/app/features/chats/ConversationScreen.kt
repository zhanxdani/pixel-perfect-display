package com.tourricon.app.features.chats

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.DoneAll
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.PollPlan
import com.tourricon.app.core.Polling
import com.tourricon.app.core.design.BackButton
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.Note
import com.tourricon.app.core.design.OfflineNote
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.rememberFormat
import com.tourricon.app.features.tours.words
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.launch

/** What stands in a conversation one under another. */
sealed interface ThreadLine {
    val id: String

    data class Day(val day: LocalDate) : ThreadLine {
        override val id get() = "day:$day"
    }

    data class Message(val message: ChatMessage) : ThreadLine {
        override val id get() = message.id
    }

    data class Pending(val message: PendingMessage) : ThreadLine {
        override val id get() = "pending:${message.id}"
    }

    /** «Прочитано» under my last message. */
    data object Read : ThreadLine {
        override val id get() = "read"
    }

    companion object {
        /** The newest first: the list grows from the bottom of the screen. */
        fun of(thread: ChatThread, pending: List<PendingMessage>, zone: ZoneId = ZoneId.systemDefault()): List<ThreadLine> =
            buildList {
                var day: LocalDate? = null
                val lastMine = thread.messages.lastOrNull { it.mine }
                for (message in thread.messages) {
                    val its = message.at.atZone(zone).toLocalDate()
                    if (its != day) add(Day(its))
                    day = its
                    add(Message(message))
                    if (message == lastMine && thread.isLastMineRead) add(Read)
                }
                pending.forEach { add(Pending(it)) }
            }.asReversed()
    }
}

/**
 * A conversation: the chat of a booking, the messages with a friend or the
 * chat with the team. The rules live in the database
 * (src/components/chat/ChatThread.tsx on the site). [onBack]: null beside the
 * list, on a wide screen; [onGone]: the person blocked the other side.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConversationScreen(key: ChatKey, onBack: (() -> Unit)?, onGone: () -> Unit) {
    val graph = LocalGraph.current
    val chats = graph.chats
    val model = viewModel(key = key.id) { ConversationModel(key, chats) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val user = session?.user?.id
    var reporting by rememberSaveable { mutableStateOf(false) }
    val thread = model.thread

    LaunchedEffect(user) {
        model.open(user)
        model.loadSafety()
    }
    Polling(PollPlan.CONVERSATION, chats.changes, user, online) { model.refresh() }
    // While the person looks at it, nothing rings about it.
    LifecycleResumeEffect(key) {
        chats.onScreen = key
        graph.push.seen(key)
        onPauseOrDispose { if (chats.onScreen == key) chats.onScreen = null }
    }

    val colors = MaterialTheme.colorScheme
    Scaffold(
        containerColor = colors.background,
        contentWindowInsets = WindowInsets.safeDrawing,
        topBar = {
            TopAppBar(
                title = { Title(key, thread) },
                navigationIcon = { if (onBack != null) BackButton(onBack) },
                actions = {
                    // The team is not reported; reporting needs the database's step 2 (docs/chat-safety.md).
                    if (key.kind != ChatKey.Kind.TEAM && thread != null && model.safety != null) {
                        IconButton({ reporting = true }) { Icon(Icons.Rounded.Flag, stringResource(R.string.chats_report_button)) }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = colors.surfaceContainerLowest),
            )
        },
        bottomBar = { if (thread != null) Footer(model, thread) },
    ) { insets ->
        val problem = model.problem
        when {
            thread != null -> Messages(model, thread, online, insets)
            problem != null -> Failed(problem, key, Modifier.padding(insets))
            else -> LoadingState(Modifier.padding(insets))
        }
    }
    if (reporting && thread != null) {
        ChatReportSheet(
            key,
            name = chatTitle(key, thread.title),
            blockId = thread.otherId.takeIf { key.kind == ChatKey.Kind.FRIEND },
            reportsFrom = model.safety?.reportsFrom,
            onClose = { reporting = false },
            onBlocked = {
                chats.arrived()
                onGone()
            },
        )
    }
}

@Composable
private fun Title(key: ChatKey, thread: ChatThread?) {
    val isTeam = key.kind == ChatKey.Kind.TEAM
    Row(Modifier, Arrangement.spacedBy(Space.m), Alignment.CenterVertically) {
        ChatAvatar(thread?.avatar, isTeam, size = 40.dp)
        Column {
            Text(
                chatTitle(key, thread?.title),
                Modifier.semantics { heading() },
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (isTeam) {
                Text(
                    stringResource(R.string.chats_team_badge),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}

@Composable
private fun Failed(problem: ConversationModel.Problem, key: ChatKey, modifier: Modifier) {
    val chats = LocalGraph.current.chats
    val retry = stringResource(R.string.state_retry)
    when (problem) {
        ConversationModel.Problem.OFFLINE -> ErrorState(
            Icons.Rounded.CloudOff,
            stringResource(R.string.chats_chat_offline_title), stringResource(R.string.chats_chat_offline_empty),
            modifier, retry, chats::arrived,
        )
        ConversationModel.Problem.NOT_FOUND ->
            ErrorState(Icons.Rounded.Forum, stringResource(SafetyRules.notFound(key.kind)), null, modifier)
        ConversationModel.Problem.GENERIC -> ErrorState(
            Icons.Rounded.Forum,
            stringResource(R.string.chats_error_load), stringResource(R.string.error_generic),
            modifier, retry, chats::arrived,
        )
    }
}

@Composable
private fun Messages(model: ConversationModel, thread: ChatThread, online: Boolean, insets: PaddingValues) {
    val chats = LocalGraph.current.chats
    val waiting by chats.messages.pending.collectAsStateWithLifecycle()
    val pending = waiting.filter { it.draft.chat == model.key && it.id !in model.delivered }
    val lines = remember(thread, pending) { ThreadLine.of(thread, pending) }
    val list = rememberLazyListState()
    val today = chats.now().atZone(ZoneId.systemDefault()).toLocalDate()
    val format = rememberFormat()

    // The newest comes into sight, unless the person reads what was before.
    val newest = lines.firstOrNull()?.id
    LaunchedEffect(newest) {
        val first = lines.firstOrNull()
        val isMine = first is ThreadLine.Pending || (first as? ThreadLine.Message)?.message?.mine == true
        if (isMine || list.firstVisibleItemIndex <= 2) list.animateScrollToItem(0)
    }
    // A refusal may have started a pause of the account.
    val refused = pending.count { it.refusal != null }
    LaunchedEffect(refused) { if (refused > 0) model.loadSafety() }

    LazyColumn(
        Modifier.fillMaxSize(),
        list,
        PaddingValues(
            Space.l, insets.calculateTopPadding() + Space.m, Space.l, insets.calculateBottomPadding() + Space.m,
        ),
        reverseLayout = true,
        verticalArrangement = Arrangement.spacedBy(Space.s, Alignment.Bottom),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        items(lines, key = { it.id }, contentType = { it::class }) { line ->
            Box(Modifier.animateItem().widthIn(max = ReadableWidth).fillMaxWidth()) {
                when (line) {
                    is ThreadLine.Day -> Text(
                        format.dayTitle(line.day, today),
                        Modifier.align(Alignment.Center).padding(top = Space.s).semantics { heading() },
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    is ThreadLine.Message -> Bubble(line.message, model.key.kind, chatTitle(model.key, thread.title), format.clock(line.message.at))
                    is ThreadLine.Pending -> PendingBubble(line.message, model.key.kind, online)
                    ThreadLine.Read -> Row(
                        Modifier.align(Alignment.CenterEnd),
                        Arrangement.spacedBy(Space.xs),
                        Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Rounded.DoneAll, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                        Text(
                            stringResource(R.string.chats_chat_read),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
        if (lines.isEmpty()) {
            item("empty") {
                Text(
                    stringResource(
                        when (model.key.kind) {
                            ChatKey.Kind.TEAM -> R.string.chats_team_empty
                            ChatKey.Kind.FRIEND -> R.string.chats_chat_empty_friend
                            ChatKey.Kind.BOOKING ->
                                if (thread.organizerSide) R.string.chats_chat_empty_organizer else R.string.chats_chat_empty_tourist
                        },
                    ),
                    Modifier.widthIn(max = 420.dp).padding(vertical = Space.xl),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }
        if (model.isStale) {
            item("stale") {
                OfflineNote(if (online) R.string.chats_chat_stale else R.string.chats_chat_offline, Modifier.widthIn(max = ReadableWidth))
            }
        }
        item("safety") {
            val isTeam = model.key.kind == ChatKey.Kind.TEAM
            Note(
                stringResource(SafetyRules.line(model.key.kind)),
                Modifier.widthIn(max = ReadableWidth),
                tone = if (isTeam) Tone.ACCENT else Tone.WARNING,
                title = stringResource(if (isTeam) R.string.chats_team_badge else R.string.chats_safety_label),
                icon = if (isTeam) Icons.Rounded.VerifiedUser else null,
            )
        }
    }
}

private val BubbleWidth = 312.dp

/** One message, with the warnings the database asked for under a risky one. */
@Composable
private fun Bubble(message: ChatMessage, kind: ChatKey.Kind, other: String, time: String) {
    val colors = MaterialTheme.colorScheme
    val mine = message.mine
    val spoken = "${if (mine) stringResource(R.string.chats_chat_you) else other}. ${message.body}. $time"
    Column(
        Modifier.fillMaxWidth(),
        Arrangement.spacedBy(Space.xs),
        if (mine) Alignment.End else Alignment.Start,
    ) {
        Surface(
            Modifier.widthIn(max = BubbleWidth).semantics(mergeDescendants = true) { contentDescription = spoken },
            shape = bubble(mine),
            color = if (mine) colors.primary else colors.surfaceContainerLowest,
            contentColor = if (mine) colors.onPrimary else colors.onSurface,
        ) {
            Column(Modifier.padding(horizontal = 14.dp, vertical = Space.s), horizontalAlignment = Alignment.End) {
                // Plain text: a link in a message is never made tappable (docs/chat-safety.md).
                SelectionContainer { Text(message.body, style = MaterialTheme.typography.bodyLarge) }
                Text(
                    time,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (mine) colors.onPrimary.copy(alpha = 0.8f) else colors.onSurfaceVariant,
                )
            }
        }
        if (!mine) {
            SafetyRules.warnings(message.flags, kind).forEach {
                Note(stringResource(it), Modifier.widthIn(max = BubbleWidth), Tone.WARNING)
            }
        }
    }
}

private fun bubble(mine: Boolean) =
    RoundedCornerShape(20.dp, 20.dp, if (mine) 6.dp else 20.dp, if (mine) 20.dp else 6.dp)

/** A message that has not left the phone: it waits, it is on its way, or the server refused it. */
@Composable
private fun PendingBubble(message: PendingMessage, kind: ChatKey.Kind, online: Boolean) {
    val chats = LocalGraph.current.chats
    val colors = MaterialTheme.colorScheme
    fun remove() {
        chats.scope.launch { chats.messages.remove(message) }
    }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(Space.xs), Alignment.End) {
        Surface(
            Modifier.widthIn(max = BubbleWidth),
            shape = bubble(mine = true),
            color = colors.primaryContainer,
            contentColor = colors.onPrimaryContainer,
        ) {
            Text(
                message.draft.body,
                Modifier.padding(horizontal = 14.dp, vertical = Space.s),
                style = MaterialTheme.typography.bodyLarge,
            )
        }
        if (message.refusal != null) {
            Text(
                SafetyRules.sendError(message.refusal, kind).map { stringResource(it) }.joinToString(" "),
                Modifier.widthIn(max = BubbleWidth).semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodyMedium,
                color = colors.error,
                textAlign = TextAlign.End,
            )
            Row {
                TextButton({ chats.scope.launch { chats.messages.retry(message) } }) {
                    Text(stringResource(R.string.chats_pending_retry))
                }
                TextButton(::remove) { Text(stringResource(R.string.chats_pending_delete), color = colors.error) }
            }
            return@Column
        }
        Row(Modifier, Arrangement.spacedBy(Space.xs), Alignment.CenterVertically) {
            Icon(Icons.Rounded.Schedule, null, Modifier.size(16.dp), tint = colors.onSurfaceVariant)
            Text(
                stringResource(if (online) R.string.chats_pending_sending else R.string.chats_pending_waiting),
                style = MaterialTheme.typography.labelMedium,
                color = colors.onSurfaceVariant,
            )
            if (!online) {
                IconButton(::remove) {
                    Icon(Icons.Rounded.DeleteOutline, stringResource(R.string.chats_pending_delete), tint = colors.error)
                }
            }
        }
    }
}

/** Under the messages: the field, or why nothing can be written. */
@Composable
private fun Footer(model: ConversationModel, thread: ChatThread) {
    val graph = LocalGraph.current
    val chats = graph.chats
    var draft by rememberSaveable { mutableStateOf("") }
    var offering by rememberSaveable { mutableStateOf(false) }
    val notice = SafetyRules.notice(model.safety, chats.now())
    val format = rememberFormat()
    Surface(color = MaterialTheme.colorScheme.surfaceContainerLowest) {
        Box(
            Modifier.fillMaxWidth()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)),
            Alignment.Center,
        ) {
            Column(
                Modifier.widthIn(max = ReadableWidth).padding(horizontal = Space.m, vertical = Space.s),
                Arrangement.spacedBy(Space.s),
            ) {
                PushOffer(visible = offering)
                if (thread.closed != null) {
                    Note(stringResource(SafetyRules.closed(thread.closed)))
                    return@Column
                }
                if (notice != null) {
                    Note(
                        words(notice.text, "date" to notice.until?.atZone(BISHKEK)?.toLocalDate()?.let(format::dayAndMonth).orEmpty()),
                        tone = if (notice.stopsSending) Tone.BAD else Tone.WARNING,
                    )
                    if (notice.stopsSending) return@Column
                }
                if (ChatRules.isTooLong(draft)) Note(stringResource(R.string.chats_error_invalidText), tone = Tone.BAD)
                Composer(draft, { draft = it }, isTeam = model.key.kind == ChatKey.Kind.TEAM) { text ->
                    draft = ""
                    // Phones hear only of the chats of bookings (docs/push.md).
                    offering = model.key.kind == ChatKey.Kind.BOOKING
                    chats.scope.launch { chats.messages.send(text, model.key) }
                }
            }
        }
    }
}

@Composable
private fun Composer(draft: String, onChange: (String) -> Unit, isTeam: Boolean, onSend: (String) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val ready = ChatRules.cleaned(draft)
    val hint = stringResource(if (isTeam) R.string.chats_team_placeholder else R.string.chats_chat_placeholder)
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(Space.s), Alignment.Bottom) {
        TextField(
            draft, onChange,
            Modifier.weight(1f).semantics { contentDescription = hint },
            placeholder = { Text(hint) },
            maxLines = 5,
            shape = RoundedCornerShape(28.dp),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = colors.surfaceContainerHigh,
                unfocusedContainerColor = colors.surfaceContainerHigh,
                focusedIndicatorColor = Color.Transparent,
                unfocusedIndicatorColor = Color.Transparent,
            ),
        )
        FilledIconButton({ ready?.let(onSend) }, Modifier.size(56.dp), enabled = ready != null) {
            Icon(Icons.AutoMirrored.Rounded.Send, stringResource(R.string.chats_chat_send))
        }
    }
}

/** Beside the list on a wide screen, before a conversation is chosen. */
@Composable
fun NoConversation() {
    Column(
        Modifier.fillMaxSize(),
        Arrangement.spacedBy(Space.m, Alignment.CenterVertically),
        Alignment.CenterHorizontally,
    ) {
        Icon(Icons.Rounded.Forum, null, Modifier.size(56.dp), tint = MaterialTheme.colorScheme.outlineVariant)
        Quiet(stringResource(R.string.chat_choose))
    }
}
