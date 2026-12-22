package com.tourricon.app.features.chats

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material3.Badge
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.PollPlan
import com.tourricon.app.core.Polling
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.GroupGap
import com.tourricon.app.core.design.GroupPiece
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.OfflineNote
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.design.badgeText
import com.tourricon.app.core.rememberNotificationAccess
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.rememberFormat
import com.tourricon.app.features.tours.words
import kotlinx.coroutines.launch

/**
 * «Чаты»: the conversations of the account and, next to them, the bell. On a
 * tablet or an open foldable the conversation stands beside the list.
 */
@Composable
fun ChatsRoot() {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val unread by graph.chats.unread.collectAsStateWithLifecycle()
    var bell by rememberSaveable { mutableStateOf(false) }
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    val reselected = navigator.reselectCount(AppTab.CHATS)
    LaunchedEffect(reselected) { if (reselected > 0) bell = false }

    BoxWithConstraints(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)),
    ) {
        val wide = maxWidth >= 760.dp
        val beside = chosen?.takeIf { wide }?.let { BackendJson.decodeFromString<ChatKey>(it) }
        Row {
            Column(
                (if (wide) Modifier.width(380.dp) else Modifier.weight(1f)).fillMaxHeight()
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top)),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Column(Modifier.widthIn(max = ReadableWidth).padding(Space.l, Space.l, Space.l, Space.s), Arrangement.spacedBy(Space.l)) {
                    Text(
                        stringResource(R.string.chats_root_title),
                        Modifier.padding(horizontal = Space.xs).semantics { heading() },
                        style = MaterialTheme.typography.headlineLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    Parts(bell, unread.bell) { bell = it }
                }
                AnimatedContent(bell, label = "part") { showsBell ->
                    if (showsBell) {
                        FeedList()
                    } else {
                        ChatList(beside) { row ->
                            if (wide) {
                                chosen = BackendJson.encodeToString(row.key)
                            } else {
                                navigator.push(row.key.route(row.organizerSide))
                            }
                        }
                    }
                }
            }
            if (wide) {
                VerticalDivider()
                Box(Modifier.weight(1f)) {
                    if (beside == null) NoConversation() else key(beside) { ConversationScreen(beside, onBack = null) { chosen = null } }
                }
            }
        }
    }
}

/** «Сообщения | Уведомления · 2». */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Parts(bell: Boolean, unread: Int, onChoose: (Boolean) -> Unit) {
    val colors = MaterialTheme.colorScheme
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
        listOf(false, true).forEachIndexed { index, part ->
            val title = stringResource(if (part) R.string.chats_tab_notifications else R.string.chats_tab_messages)
            SegmentedButton(
                selected = bell == part,
                onClick = { onChoose(part) },
                shape = SegmentedButtonDefaults.itemShape(index, 2),
                colors = SegmentedButtonDefaults.colors(
                    activeContainerColor = colors.primaryContainer,
                    activeContentColor = colors.onPrimaryContainer,
                    inactiveContainerColor = colors.surfaceContainerLowest,
                ),
                icon = {},
            ) {
                Text(
                    if (part && unread > 0) "$title · ${badgeText(unread)}" else title,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** Under the list: the phone's own bar, when the app's does not cover it. */
@Composable
fun listPadding(): PaddingValues =
    PaddingValues(Space.l, Space.s, Space.l, Space.l + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding())

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ChatList(beside: ChatKey?, onOpen: (ChatRow) -> Unit) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val chats = graph.chats
    val model = viewModel { ChatListModel(chats) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val pending by chats.messages.pending.collectAsStateWithLifecycle()
    val waiting = pending.filter { it.refusal == null }.map { it.draft.chat }.toSet()
    val access = rememberNotificationAccess()
    val user = session?.user?.id
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }

    LaunchedEffect(user) { model.open(user) }
    Polling(PollPlan.LIST, chats.changes, user, online) { model.refresh() }

    PullToRefreshBox(
        refreshing,
        {
            scope.launch {
                refreshing = true
                model.refresh()
                refreshing = false
            }
        },
        Modifier.fillMaxSize(),
    ) {
        val rows = model.rows
        if (rows == null && !model.isOffline) return@PullToRefreshBox LoadingState()
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = listPadding(),
            verticalArrangement = Arrangement.spacedBy(GroupGap),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            val piece = Modifier.widthIn(max = ReadableWidth)
            if (model.isOffline) item("offline") { OfflineNote(R.string.chats_list_offline, piece.padding(bottom = Space.m)) }
            itemsIndexed(rows.orEmpty(), key = { _, row -> row.key.id }) { index, row ->
                GroupPiece(index, rows.orEmpty().lastIndex, piece.animateItem()) {
                    ChatRowView(row, waiting = row.key in waiting, chosen = row.key == beside) { onOpen(row) }
                }
            }
            if (rows.orEmpty().all { it.key.kind == ChatKey.Kind.TEAM }) {
                item("empty") { Quiet(stringResource(R.string.chats_list_empty), piece.padding(Space.l)) }
            }
            if (!access.isAllowed || graph.push.isOffHere) {
                item("reminder") {
                    AppCard(piece.padding(top = Space.l)) {
                        Column(Modifier.padding(Space.l, Space.l, Space.l, Space.xs), Arrangement.spacedBy(Space.xs)) {
                            Text(stringResource(R.string.chats_trip_card_title), style = MaterialTheme.typography.titleMedium)
                            Quiet(stringResource(R.string.chats_trip_card_text))
                        }
                        ListRow(stringResource(R.string.chats_trip_card_enable), Icons.Rounded.NotificationsActive) {
                            navigator.push(Route.NotificationSettings)
                        }
                    }
                }
            }
        }
    }
}

/** One conversation in the list: who, when, the last message, how many unread. */
@Composable
private fun ChatRowView(row: ChatRow, waiting: Boolean, chosen: Boolean, onOpen: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val format = rememberFormat()
    val now = LocalGraph.current.chats.now()
    val isTeam = row.key.kind == ChatKey.Kind.TEAM
    val isUnread = row.unread > 0
    val last = row.last?.body?.ifBlank { null }
    Row(
        Modifier.background(if (chosen) colors.primaryContainer else colors.surfaceContainerLowest)
            .clickable(role = Role.Button, onClick = onOpen).fillMaxWidth().padding(horizontal = Space.l, vertical = Space.m),
        Arrangement.spacedBy(Space.m),
    ) {
        ChatAvatar(row.avatar, isTeam, ground = if (chosen) colors.surfaceContainerLowest else colors.primaryContainer)
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Row(Modifier, Arrangement.spacedBy(Space.s), Alignment.CenterVertically) {
                // In large letters the team's badge goes under its name.
                FlowRow(Modifier.weight(1f), Arrangement.spacedBy(Space.s), itemVerticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (row.key.kind == ChatKey.Kind.FRIEND && row.title == null) {
                            stringResource(R.string.chats_list_noName)
                        } else {
                            chatTitle(row.key, row.title)
                        },
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = if (isUnread) FontWeight.Bold else FontWeight.SemiBold,
                        maxLines = if (isTeam) 2 else 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (isTeam) Pill(stringResource(R.string.chats_team_badge), Tone.ACCENT)
                }
                row.lastAt?.let {
                    Text(
                        format.rowTime(it, now),
                        style = MaterialTheme.typography.labelMedium,
                        color = if (isUnread) colors.primary else colors.onSurfaceVariant,
                        maxLines = 1,
                    )
                }
            }
            row.subtitle?.ifBlank { null }?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.labelLarge,
                    color = colors.primary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Row(Modifier, Arrangement.spacedBy(Space.s), Alignment.CenterVertically) {
                Text(
                    when {
                        last != null -> (if (row.last.mine) stringResource(R.string.chats_list_you) else "") + last
                        isTeam -> stringResource(R.string.chats_team_rowHint)
                        else -> stringResource(R.string.chats_list_noMessages)
                    },
                    Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (isUnread) colors.onSurface else colors.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (isUnread) {
                    val spoken = words(R.string.chats_list_unread, "n" to row.unread)
                    Badge(Modifier.semantics { contentDescription = spoken }, containerColor = colors.primary, contentColor = colors.onPrimary) {
                        Text(badgeText(row.unread))
                    }
                }
            }
            if (waiting) {
                Text(
                    stringResource(R.string.chats_list_waiting),
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.primary,
                )
            }
        }
    }
}
