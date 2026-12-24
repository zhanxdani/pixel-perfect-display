package com.tourricon.app.features.battle

import androidx.annotation.StringRes
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.Route
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.NoticeCard
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.PickField
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.isMotionAllowed
import com.tourricon.app.core.design.sharedPhoto
import com.tourricon.app.core.tell
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.TourPhoto
import com.tourricon.app.features.tours.photoUrl
import com.tourricon.app.features.tours.rememberFormat
import kotlinx.coroutines.launch

class EntryModel(private val section: BattleSection, private val route: Route.ContestEntry) : ViewModel() {
    private val api = section.contestApi

    /** The photo on the screen: its neighbours of the gallery open in its place. */
    var id by mutableStateOf(route.id)
        private set
    var page by mutableStateOf<Answer<ContestEntryPage>?>(null)
        private set
    var comments by mutableStateOf<List<ContestComment>>(emptyList())
        private set
    var commentsTotal by mutableIntStateOf(0)
        private set
    var problem by mutableStateOf<Throwable?>(null)
        private set
    var isSending by mutableStateOf(false)
        private set
    private var isLiking = false

    val needsInstagram get() = (problem as? DatabaseError)?.word == INSTAGRAM_NEEDED

    fun turnTo(id: String) {
        this.id = id
        page = null
        comments = emptyList()
        commentsTotal = 0
        problem = null
        viewModelScope.launch { load() }
    }

    suspend fun load() {
        val asked = id
        val answer = quietly { api.entry(asked, route.sort, route.seed, section.language) }
        if (asked != id) return
        page = Answer(answer.getOrNull() ?: page?.found, answer.exceptionOrNull())
        if (answer.getOrNull()?.contest?.hasComments == true) loadComments(fresh = true)
    }

    suspend fun loadComments(fresh: Boolean) {
        val asked = id
        val from = if (fresh) emptyList() else comments
        val found = quietly { api.comments(asked, from.size) }.getOrNull() ?: return
        if (asked != id) return
        comments = (from + found.comments).distinctBy { it.id }
        commentsTotal = found.total
    }

    /** Shown at once, put back if the database says no. In the app's scope: it goes on when the page is left. */
    fun like() {
        val before = page?.found ?: return
        if (isLiking) return
        isLiking = true
        problem = null
        show(before.copy(entry = before.entry.toggled()))
        section.scope.launch {
            quietly { api.like(before.entry.id) }
                .onSuccess {
                    val entry = before.entry.copy(isLiked = it.liked, likes = it.likes ?: before.entry.toggled().likes)
                    section.likes[entry.id] = entry
                    show(before.copy(entry = entry))
                }
                .onFailure {
                    show(before)
                    if (id == before.entry.id) problem = it
                }
            isLiking = false
        }
    }

    private fun show(found: ContestEntryPage) {
        if (id == found.entry.id) page = Answer(found)
    }

    fun comment(text: String, onSent: () -> Unit) = act(onSent) { api.comment(id, text.trim()) }

    fun delete(comment: ContestComment) = act({}) { api.deleteComment(comment.id) }

    private fun act(onDone: () -> Unit, work: suspend () -> Unit) {
        if (isSending) return
        isSending = true
        problem = null
        section.scope.launch {
            quietly { work() }
                .onSuccess {
                    onDone()
                    loadComments(fresh = true)
                }
                .onFailure { problem = it }
            isSending = false
        }
    }
}

/** What a report is about. */
private data class ReportTarget(val type: String, val id: String)

/**
 * A photo of a contest: the author, the story, the like, the comments and
 * «Пожаловаться». Guests see everything; a like, a comment or a report asks to
 * sign in. Whether one may vote is the database's answer, shown as it came.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EntryScreen(route: Route.ContestEntry, onBack: () -> Unit) = Arena {
    val graph = LocalGraph.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val model = viewModel(key = route.id) { EntryModel(graph.battle, route) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    LaunchedEffect(session?.user?.id) { model.load() }
    var refreshing by remember { mutableStateOf(false) }
    var report by remember { mutableStateOf<ReportTarget?>(null) }
    var editing by remember { mutableStateOf<ContestComment?>(null) }
    var instagram by rememberSaveable { mutableStateOf(false) }
    val answer = model.page
    val page = answer?.found
    fun complain(type: String, id: String) = graph.gate.require { report = ReportTarget(type, id) }

    Page(
        stringResource(R.string.battle_contests_one), onBack,
        actions = {
            if (page != null && !page.entry.isMine) {
                IconButton({ complain("entry", page.entry.id) }) { Icon(Icons.Rounded.Flag, stringResource(R.string.battle_report_title)) }
            }
        },
    ) { insets ->
        PullToRefreshBox(
            refreshing,
            {
                scope.launch {
                    refreshing = true
                    model.load()
                    refreshing = false
                }
            },
            Modifier.fillMaxSize().padding(top = insets.calculateTopPadding()),
        ) {
            Column(
                Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(Space.l),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Column(Modifier.widthIn(max = ReadableWidth).fillMaxWidth(), Arrangement.spacedBy(Space.l)) {
                    when {
                        page != null -> {
                            Photo(page.entry)
                            About(page)
                            LikeRow(page, model::like)
                            model.problem?.let { Problem(battleErrorText(it)) }
                            if (model.needsInstagram) {
                                AppButton(stringResource(R.string.battle_instagram_cta), { instagram = true }, kind = ButtonKind.SECONDARY)
                            }
                            if (!page.entry.story.isNullOrBlank()) Text(page.entry.story, style = MaterialTheme.typography.bodyLarge)
                            Neighbours(page, model::turnTo)
                            if (page.contest.hasComments) {
                                Comments(
                                    page, model,
                                    onEdit = { editing = it },
                                    onReport = { complain("comment", it.id) },
                                )
                            }
                        }

                        answer == null -> LoadingState(Modifier.padding(Space.xl))
                        answer.problem == null -> NoticeCard(Icons.Rounded.PhotoLibrary, stringResource(R.string.battle_entry_notFound), null)
                        else -> NoticeCard(
                            Icons.Rounded.CloudOff, stringResource(R.string.battle_entry_failed), battleErrorText(answer.problem),
                            stringResource(R.string.battle_action_retry),
                        ) { scope.launch { model.load() } }
                    }
                }
            }
        }
    }
    report?.let { target ->
        ReportSheet(target, onSent = { context.tell(R.string.battle_report_sent) }) { report = null }
    }
    editing?.let { comment ->
        EditCommentSheet(comment, onSaved = { scope.launch { model.loadComments(fresh = true) } }) { editing = null }
    }
    if (instagram) InstagramSheet(null, onSaved = {}) { instagram = false }
}

@Composable
private fun Photo(entry: ContestEntry) {
    val said = entry.title ?: stringResource(R.string.battle_photo_label)
    val address = LocalGraph.current.battle.contestApi.photo(entry)
    TourPhoto(
        photoUrl(address, 1200),
        Modifier.sharedPhoto(entryKey(entry.id)).fillMaxWidth().aspectRatio(entry.aspect).clip(RoundedCornerShape(Radius.card))
            .semantics { contentDescription = said },
        under = photoUrl(address, 500),
    )
}

@Composable
private fun About(page: ContestEntryPage) = Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    val entry = page.entry
    Awards(entry)
    Text(
        entry.title ?: stringResource(R.string.battle_entry_untitled), Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold,
    )
    Quiet(listOfNotNull(entry.author?.name, entry.instagram?.let { "@$it" }, entry.location?.name).joinToString(" · "))
    Quiet(page.contest.title)
}

@Composable
private fun LikeRow(page: ContestEntryPage, onLike: () -> Unit) {
    val graph = LocalGraph.current
    val haptics = LocalHapticFeedback.current
    val entry = page.entry
    val count = entry.likes?.let { rememberFormat().number(it) }
    if (entry.isMine || !page.contest.votingOpen) {
        // One's own photo and a contest that is not voted in: the count only.
        if (count != null) {
            val said = stringResource(R.string.battle_entry_likes, count)
            Row(
                Modifier.semantics(mergeDescendants = true) { contentDescription = said },
                Arrangement.spacedBy(Space.s), Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.FavoriteBorder, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(count, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (entry.isMine && page.contest.votingOpen) Quiet(stringResource(R.string.battle_entry_own))
        return
    }
    val beat = remember { Animatable(1f) }
    val isLively = isMotionAllowed
    LaunchedEffect(entry.isLiked) {
        if (!entry.isLiked || !isLively) return@LaunchedEffect
        beat.snapTo(0.6f)
        beat.animateTo(1f, spring(Spring.DampingRatioHighBouncy, Spring.StiffnessMedium))
    }
    val said = stringResource(if (entry.isLiked) R.string.battle_entry_unlike else R.string.battle_entry_like)
    Surface(
        {
            graph.gate.require(R.string.auth_reason_vote) {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onLike()
            }
        },
        Modifier.semantics { contentDescription = said; stateDescription = count.orEmpty() },
        shape = CircleShape,
        color = if (entry.isLiked) Gold else MaterialTheme.colorScheme.surfaceContainerHigh,
        contentColor = if (entry.isLiked) Color(0xFF231A02) else MaterialTheme.colorScheme.onSurface,
    ) {
        Row(
            Modifier.heightIn(min = 52.dp).padding(horizontal = Space.xl), Arrangement.spacedBy(Space.s), Alignment.CenterVertically,
        ) {
            Icon(
                if (entry.isLiked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, null,
                Modifier.graphicsLayer { scaleX = beat.value; scaleY = beat.value },
            )
            Text(
                count ?: stringResource(R.string.battle_entry_like),
                style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
private fun Neighbours(page: ContestEntryPage, onOpen: (String) -> Unit) = Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
    Box {
        page.previous?.let { id ->
            TextButton({ onOpen(id) }) {
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, null)
                Text(stringResource(R.string.battle_entry_prev))
            }
        }
    }
    page.next?.let { id ->
        TextButton({ onOpen(id) }) {
            Text(stringResource(R.string.battle_entry_next))
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null)
        }
    }
}

// The comments

@Composable
private fun Comments(
    page: ContestEntryPage,
    model: EntryModel,
    onEdit: (ContestComment) -> Unit,
    onReport: (ContestComment) -> Unit,
) = Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var draft by rememberSaveable(page.entry.id) { mutableStateOf("") }
    SectionHeader(stringResource(R.string.battle_comments_title))
    if (!page.contest.isOver) {
        FormField(
            stringResource(R.string.battle_comments_add), draft, { draft = it.take(ContestRules.COMMENT_MAX) },
            hint = stringResource(R.string.battle_comments_placeholder), lines = 1..5,
            keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Quiet(stringResource(R.string.battle_comments_hint))
        AppButton(
            stringResource(R.string.battle_comments_send),
            {
                graph.gate.require {
                    focus.clearFocus()
                    model.comment(draft) { draft = "" }
                }
            },
            kind = ButtonKind.SECONDARY, enabled = draft.isNotBlank(), busy = model.isSending,
        )
    }
    if (model.comments.isEmpty()) Quiet(stringResource(R.string.battle_comments_empty))
    for (comment in model.comments) {
        CommentCard(comment, { onEdit(comment) }, { model.delete(comment) }, { onReport(comment) })
    }
    if (model.comments.size < model.commentsTotal) {
        TextButton({ scope.launch { model.loadComments(fresh = false) } }, Modifier.align(Alignment.CenterHorizontally)) {
            Text(stringResource(R.string.battle_comments_more))
        }
    }
}

@Composable
private fun CommentCard(comment: ContestComment, onEdit: () -> Unit, onDelete: () -> Unit, onReport: () -> Unit) {
    val section = LocalGraph.current.battle
    var open by remember { mutableStateOf(false) }
    val actions = buildList<Pair<Int, () -> Unit>> {
        if (comment.canEdit) add(R.string.battle_comments_edit to onEdit)
        if (comment.isMine) add(R.string.battle_comments_delete to onDelete)
        if (!comment.isMine && comment.status == "published") add(R.string.battle_report_title to onReport)
    }
    ArenaCard(padding = Space.m) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s)) {
            Column(Modifier.weight(1f)) {
                Text(
                    comment.author?.name ?: stringResource(R.string.battle_comments_anonymous),
                    style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold,
                )
                Quiet(
                    listOfNotNull(
                        agoText(comment.at, section.now()),
                        if (comment.editedAt != null) stringResource(R.string.battle_comments_edited) else null,
                    ).joinToString(" · "),
                )
            }
            if (comment.status == "pending") GoldPill(stringResource(R.string.battle_comments_pending))
            if (actions.isNotEmpty()) {
                Box {
                    IconButton({ open = true }) { Icon(Icons.Rounded.MoreVert, stringResource(R.string.battle_comments_actions)) }
                    DropdownMenu(open, { open = false }) {
                        for ((title, action) in actions) {
                            DropdownMenuItem({ Text(stringResource(title)) }, {
                                open = false
                                action()
                            })
                        }
                    }
                }
            }
        }
        Text(comment.text, Modifier.padding(top = Space.xs), style = MaterialTheme.typography.bodyLarge)
    }
}

// The sheets

/** A sheet with one question to the server: its failure is said over the button, its success closes the sheet. */
@Composable
private fun AskingSheet(
    @StringRes title: Int,
    @StringRes action: Int,
    enabled: Boolean,
    onClose: () -> Unit,
    onDone: () -> Unit,
    ask: suspend () -> Unit,
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    AppSheet(onClose) { slideAway ->
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = Space.xl).padding(bottom = Space.xl),
            Arrangement.spacedBy(Space.l),
        ) {
            SheetTitle(stringResource(title))
            content()
            Problem(problem)
            AppButton(
                stringResource(action),
                {
                    scope.launch {
                        busy = true
                        problem = null
                        quietly { ask() }.fold(
                            {
                                onDone()
                                slideAway()
                            },
                            { problem = context.battleError(it) },
                        )
                        busy = false
                    }
                },
                enabled = enabled, busy = busy,
            )
        }
    }
}

@Composable
private fun EditCommentSheet(comment: ContestComment, onSaved: () -> Unit, onClose: () -> Unit) {
    val api = LocalGraph.current.battle.contestApi
    var text by rememberSaveable { mutableStateOf(comment.text) }
    AskingSheet(
        R.string.battle_comments_edit, R.string.battle_comments_save, text.isNotBlank(), onClose, onSaved,
        { api.editComment(comment.id, text.trim()) },
    ) {
        FormField(
            stringResource(R.string.battle_comments_add), text, { text = it.take(ContestRules.COMMENT_MAX) }, lines = 3..8,
            keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
    }
}

@Composable
private fun ReportSheet(target: ReportTarget, onSent: () -> Unit, onClose: () -> Unit) {
    val api = LocalGraph.current.battle.contestApi
    var reason by rememberSaveable { mutableStateOf(ContestRules.REPORT_REASONS.first()) }
    var comment by rememberSaveable { mutableStateOf("") }
    AskingSheet(
        R.string.battle_report_title, R.string.battle_report_send, true, onClose, onSent,
        { api.report(target.type, target.id, reason, comment.trim().ifEmpty { null }) },
    ) {
        PickField(
            stringResource(R.string.battle_report_reason), reason, ContestRules.REPORT_REASONS, { stringResource(reportReason(it)) },
        ) { reason = it }
        FormField(
            stringResource(R.string.battle_report_comment), comment, { comment = it.take(ContestRules.REPORT_MAX) }, lines = 2..6,
            keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
    }
}

private fun reportReason(code: String): Int = when (code) {
    "spam" -> R.string.battle_report_reason_spam
    "offensive" -> R.string.battle_report_reason_offensive
    "stolen_photo" -> R.string.battle_report_reason_stolen_photo
    "fake_votes" -> R.string.battle_report_reason_fake_votes
    else -> R.string.battle_report_reason_other
}

/** The Instagram handle a contest asks for. */
@Composable
fun InstagramSheet(current: String?, onSaved: () -> Unit, onClose: () -> Unit) {
    val api = LocalGraph.current.battle.contestApi
    var typed by rememberSaveable { mutableStateOf(current?.let { "@$it" }.orEmpty()) }
    val handle = ContestRules.instagramHandle(typed)
    AskingSheet(
        R.string.battle_instagram_title, R.string.battle_instagram_save, handle != null, onClose, onSaved,
        { api.setInstagram(handle.orEmpty()) },
    ) {
        Quiet(stringResource(R.string.battle_instagram_text))
        FormField(
            stringResource(R.string.battle_instagram_label), typed, { typed = it.take(120) }, hint = "@name",
            problem = if (typed.isNotBlank() && handle == null) stringResource(R.string.battle_instagram_invalid) else null,
            keyboard = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Email),
        )
    }
}
