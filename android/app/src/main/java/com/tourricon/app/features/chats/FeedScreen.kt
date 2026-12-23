package com.tourricon.app.features.chats

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.DoneAll
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.core.PollPlan
import com.tourricon.app.core.Polling
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.GroupGap
import com.tourricon.app.core.design.GroupPiece
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.OfflineNote
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.Space
import com.tourricon.app.features.tours.rememberFormat
import kotlinx.coroutines.launch

/** The bell on a screen of its own: a link to it leads here. */
@Composable
fun FeedScreen(onBack: () -> Unit) = Page(stringResource(R.string.chats_tab_notifications), onBack) { insets ->
    Box(Modifier.padding(insets)) { FeedList() }
}

/** The bell: friends, trips, free seats, the experience. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedList() {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val chats = graph.chats
    val model = viewModel { FeedModel(chats) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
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
        val items = model.items
        when {
            items == null -> LoadingState()
            items.isEmpty() -> ErrorState(
                if (model.isOffline) Icons.Rounded.CloudOff else Icons.Rounded.Notifications,
                stringResource(if (model.isOffline) R.string.chats_chat_offline_title else R.string.chats_feed_empty_title),
                stringResource(if (model.isOffline) R.string.chats_feed_offline_empty else R.string.chats_feed_empty),
            )
            else -> LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = listPadding(),
                verticalArrangement = Arrangement.spacedBy(GroupGap),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val piece = Modifier.widthIn(max = ReadableWidth)
                if (model.isOffline) item("offline") { OfflineNote(R.string.chats_feed_offline, piece.padding(bottom = Space.m)) }
                if (model.hasUnread) {
                    item("all") {
                        Box(piece.fillMaxWidth(), Alignment.CenterEnd) {
                            TextButton({ chats.scope.launch { model.markRead(null) } }) {
                                Icon(Icons.Rounded.DoneAll, null, Modifier.padding(end = Space.s).size(18.dp))
                                Text(stringResource(R.string.chats_feed_readAll))
                            }
                        }
                    }
                }
                itemsIndexed(items, key = { _, item -> item.id }) { index, item ->
                    GroupPiece(index, items.lastIndex, piece.animateItem()) {
                        FeedRow(item) {
                            if (item.readAt == null) chats.scope.launch { model.markRead(item) }
                            navigator.open(item.target)
                        }
                    }
                }
                if (model.next != null) {
                    item("more") {
                        AppButton(
                            stringResource(R.string.chats_feed_showMore),
                            { scope.launch { model.loadMore() } },
                            piece.padding(top = Space.m),
                            ButtonKind.SECONDARY,
                            enabled = !model.isLoadingMore,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun FeedRow(item: FeedItem, onOpen: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val context = LocalContext.current
    val format = rememberFormat()
    val isUnread = item.readAt == null
    Row(
        Modifier.background(if (isUnread) colors.primaryContainer.copy(alpha = 0.45f) else colors.surfaceContainerLowest)
            .clickable(role = Role.Button, onClick = onOpen).fillMaxWidth().padding(horizontal = Space.l, vertical = Space.m),
        Arrangement.spacedBy(Space.m),
    ) {
        ChatAvatar(
            item.actor?.avatar,
            icon = when (item.kind) {
                "xp" -> Icons.Rounded.EmojiEvents
                "seat_free" -> Icons.Rounded.EventAvailable
                else -> null
            },
        )
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(
                context.feedText(item),
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = if (isUnread) FontWeight.SemiBold else FontWeight.Normal,
            )
            Text(
                format.rowTime(item.at, LocalGraph.current.chats.now()),
                style = MaterialTheme.typography.labelMedium,
                color = colors.onSurfaceVariant,
            )
        }
        if (isUnread) {
            val spoken = stringResource(R.string.chats_feed_unread)
            Box(
                Modifier.padding(top = Space.s).size(8.dp).background(colors.primary, CircleShape)
                    .semantics { contentDescription = spoken },
            )
        }
    }
}
