package com.tourricon.app.features.battle

import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AddAPhoto
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.PersonPin
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.ChoiceChip
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.NoticeCard
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.design.sharedPhoto
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.TourPhoto
import com.tourricon.app.features.tours.photoUrl
import com.tourricon.app.features.tours.rememberFormat
import kotlinx.coroutines.launch

/** What a list asked of the server became. */
class Answer<T>(val found: T? = null, val problem: Throwable? = null)

/** A page of «Батл» that is a grid of blocks; pulled down, it asks the server again. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BlocksPage(
    title: String,
    onBack: () -> Unit,
    onRefresh: suspend () -> Unit,
    columns: GridCells = GridCells.Adaptive(300.dp),
    content: LazyGridScope.() -> Unit,
) = Arena {
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    Page(title, onBack) { insets ->
        PullToRefreshBox(
            refreshing,
            {
                scope.launch {
                    refreshing = true
                    onRefresh()
                    refreshing = false
                }
            },
            Modifier.fillMaxSize().padding(top = insets.calculateTopPadding())
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)),
        ) {
            LazyVerticalGrid(
                columns, Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Space.l, Space.s, Space.l, insets.calculateBottomPadding() + Space.l),
                horizontalArrangement = Arrangement.spacedBy(Space.m), verticalArrangement = Arrangement.spacedBy(Space.m),
                content = content,
            )
        }
    }
}

/** A block across the whole page, no wider than is good to read. */
private fun LazyGridScope.wide(key: String, content: @Composable () -> Unit) = item(key, { GridItemSpan(maxLineSpan) }) {
    Box { Box(Modifier.widthIn(max = ReadableWidth).fillMaxWidth()) { content() } }
}

// «Фотоконкурсы»

class ContestsModel(private val section: BattleSection) : ViewModel() {
    val lists = mutableStateMapOf<String, Answer<List<ContestCard>>>()

    suspend fun load(filter: String) {
        val answer = quietly { section.contestApi.list(filter, section.language) }
        lists[filter] = Answer(answer.getOrNull() ?: lists[filter]?.found, answer.exceptionOrNull())
    }
}

/** The contests by the site's three tabs, and one's own photos. Guests browse everything. */
@Composable
fun ContestsScreen(onBack: () -> Unit) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    val model = viewModel { ContestsModel(graph.battle) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    var filter by rememberSaveable { mutableStateOf(ContestRules.FILTERS.first()) }
    LaunchedEffect(filter) { model.load(filter) }
    val answer = model.lists[filter]

    BlocksPage(stringResource(R.string.battle_contests_title), onBack, { model.load(filter) }) {
        wide("filters") {
            Chips(ContestRules.FILTERS, filter, ::filterTitle) { filter = it }
        }
        if (session != null) {
            wide("mine") {
                RowGroup(
                    listOf { ListRow(stringResource(R.string.battle_entries_mine), Icons.Rounded.PersonPin) { navigator.push(Route.MyEntries) } },
                )
            }
        }
        val found = answer?.found
        when {
            answer == null -> wide("loading") { LoadingState(Modifier.padding(Space.xl)) }
            found == null -> wide("problem") {
                Failure(R.string.battle_contests_failed, answer.problem) { scope.launch { model.load(filter) } }
            }
            found.isEmpty() -> wide("empty") { NoticeCard(Icons.Rounded.PhotoLibrary, stringResource(filterEmpty(filter)), null) }
            else -> items(found, { it.id }) { contest -> ContestTile(contest) { navigator.push(Route.Contest(contest.slug)) } }
        }
    }
}

@Composable
private fun Chips(codes: List<String>, chosen: String, title: (String) -> Int, onChoose: (String) -> Unit) =
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
        for (code in codes) ChoiceChip(stringResource(title(code)), code == chosen) { onChoose(code) }
    }

@Composable
private fun Failure(@StringRes title: Int, problem: Throwable?, onAgain: () -> Unit) = NoticeCard(
    Icons.Rounded.CloudOff, stringResource(title), problem?.let { battleErrorText(it) },
    stringResource(R.string.battle_action_retry), onAction = onAgain,
)

@Composable
private fun ContestTile(contest: ContestCard, onOpen: () -> Unit) = ArenaCard(padding = 0.dp, onClick = onOpen) {
    if (contest.cover != null) TourPhoto(photoUrl(contest.cover, 800), Modifier.fillMaxWidth().aspectRatio(16 / 8f))
    Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.xs)) {
        GoldPill(contestStatus(contest.status))
        Text(contest.title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        if (!contest.summary.isNullOrBlank()) {
            Text(
                contest.summary, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 3, overflow = TextOverflow.Ellipsis,
            )
        }
        val count = contest.entriesCount ?: 0
        Quiet(
            listOfNotNull(
                contestLine(contest),
                if (count > 0) stringResource(R.string.battle_contest_entriesCount, rememberFormat().number(count)) else null,
            ).joinToString(" · "),
        )
    }
}

private fun filterTitle(code: String): Int = when (code) {
    "upcoming" -> R.string.battle_contests_filter_upcoming
    "finished" -> R.string.battle_contests_filter_finished
    else -> R.string.battle_contests_filter_active
}

private fun filterEmpty(code: String): Int = when (code) {
    "upcoming" -> R.string.battle_contests_empty_upcoming
    "finished" -> R.string.battle_contests_empty_finished
    else -> R.string.battle_contests_empty_active
}

// A contest

class ContestModel(private val section: BattleSection, private val slug: String) : ViewModel() {
    var page by mutableStateOf<Answer<ContestPage>?>(null)
        private set
    var sort by mutableStateOf(ContestRules.SORTS.first())
        private set
    var entries by mutableStateOf<List<ContestEntry>>(emptyList())
        private set
    var isLoading by mutableStateOf(false)
        private set
    var galleryFailed by mutableStateOf(false)
        private set
    private var total = 0
    private var reader: String? = null

    /** The page is asked again for another person, not every time one comes back from a photo. */
    suspend fun open(user: String?) {
        if (page?.found == null || reader != user) load()
        reader = user
    }

    suspend fun load() {
        val answer = quietly { section.contestApi.page(slug, section.language) }
        page = Answer(answer.getOrNull() ?: page?.found, answer.exceptionOrNull())
        if (answer.getOrNull() != null) more(fresh = true)
    }

    suspend fun arrange(sort: String) {
        this.sort = sort
        more(fresh = true)
    }

    /** The next photos of the gallery, or the first ones again. */
    suspend fun more(fresh: Boolean = false) {
        val contest = page?.found?.contest ?: return
        if (contest.status in setOf("announced", "cancelled")) return
        if (!fresh && (isLoading || galleryFailed || entries.size >= total)) return
        isLoading = true
        val asked = sort
        val from = if (fresh) emptyList() else entries
        val answer = quietly {
            section.contestApi.entries(contest.id, asked, section.seed(contest.id), from.size, section.language)
        }
        // Another order was chosen while this one was on its way.
        if (asked != sort) return
        isLoading = false
        galleryFailed = answer.isFailure
        answer.onSuccess { found ->
            if (fresh) found.entries.forEach { section.likes.remove(it.id) }
            entries = (from + found.entries).distinctBy { it.id }
            // An empty page ends the gallery even when the count says otherwise.
            total = if (found.entries.isEmpty()) entries.size else found.total
        }
    }
}

/** A contest: what it is about, the dates, the prizes and the rules, «Подать фото», the winners and the gallery. */
@Composable
fun ContestScreen(slug: String, onBack: () -> Unit) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val section = graph.battle
    val scope = rememberCoroutineScope()
    val model = viewModel(key = slug) { ContestModel(section, slug) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    LaunchedEffect(session?.user?.id) { model.open(session?.user?.id) }
    var submitting by rememberSaveable { mutableStateOf(false) }
    var instagram by rememberSaveable { mutableStateOf(false) }
    val answer = model.page
    val page = answer?.found
    if (submitting && page != null) {
        SubmitEntryScreen(page.contest, onSent = { scope.launch { model.load() } }) { submitting = false }
        return
    }

    BlocksPage(stringResource(R.string.battle_contests_one), onBack, model::load, GridCells.Adaptive(150.dp)) {
        if (page == null) {
            when {
                answer == null -> wide("loading") { LoadingState(Modifier.padding(Space.xl)) }
                answer.problem == null -> wide("none") {
                    NoticeCard(Icons.Rounded.PhotoLibrary, stringResource(R.string.battle_contest_notFound), null)
                }
                else -> wide("problem") { Failure(R.string.battle_contest_failed, answer.problem) { scope.launch { model.load() } } }
            }
            return@BlocksPage
        }
        val contest = page.contest
        wide("head") { Head(contest) }
        wide("submit") {
            Submit(
                page,
                onSubmit = { graph.gate.require { submitting = true } },
                onInstagram = { instagram = true },
            )
        }
        val winners = page.winners.orEmpty()
        if (winners.isNotEmpty()) {
            wide("winners") {
                Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
                    SectionHeader(stringResource(R.string.battle_contest_winners))
                    for (entry in winners) Winner(entry) { navigator.push(Route.ContestEntry(slug, entry.id)) }
                }
            }
        }
        (contest.prizes ?: contest.prizesSummary)?.takeIf { it.isNotBlank() }?.let { prizes ->
            wide("prizes") {
                ArenaCard {
                    Text(
                        stringResource(R.string.battle_contest_prizes), Modifier.padding(bottom = Space.s).semantics { heading() },
                        style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
                    )
                    Text(prizes, style = MaterialTheme.typography.bodyLarge)
                }
            }
        }
        if (!contest.rules.isNullOrBlank()) wide("rules") { Rules(contest.rules) }
        if (contest.status in setOf("announced", "cancelled")) return@BlocksPage
        wide("gallery") {
            Column {
                SectionHeader(stringResource(R.string.battle_contest_gallery))
                Chips(ContestRules.SORTS, model.sort, ::sortTitle) { scope.launch { model.arrange(it) } }
                if (model.entries.isEmpty() && !model.isLoading) {
                    Quiet(
                        stringResource(if (model.galleryFailed) R.string.battle_contest_gallery_failed else R.string.battle_contest_gallery_empty),
                        Modifier.padding(top = Space.m),
                    )
                }
            }
        }
        items(model.entries, { it.id }) { entry ->
            if (entry.id == model.entries.last().id) LaunchedEffect(entry.id) { scope.launch { model.more() } }
            EntryTile(section.likes[entry.id] ?: entry) {
                navigator.push(Route.ContestEntry(slug, entry.id, model.sort, section.seed(contest.id)))
            }
        }
        if (model.isLoading) {
            wide("more") { Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator() } }
        }
    }
    if (instagram) {
        InstagramSheet(page?.me?.instagram, onSaved = { scope.launch { model.load() } }) { instagram = false }
    }
}

@Composable
private fun Head(contest: ContestCard) = Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
    if (contest.cover != null) {
        TourPhoto(photoUrl(contest.cover, 1200), Modifier.fillMaxWidth().aspectRatio(16 / 9f).clip(RoundedCornerShape(Radius.card)))
    }
    GoldPill(contestStatus(contest.status), Modifier.padding(top = Space.s))
    Text(
        contest.title, Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold,
    )
    contestLine(contest)?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Gold) }
    if (!contest.summary.isNullOrBlank()) Text(contest.summary, style = MaterialTheme.typography.bodyLarge)
}

/** «Участвовать в конкурсе», or why it is not possible: the server's reason. */
@Composable
private fun Submit(page: ContestPage, onSubmit: () -> Unit, onInstagram: () -> Unit) {
    val me = page.me
    val contest = page.contest
    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
        if (contest.entriesOpen || contest.status == "accepting") {
            ArenaCard(highlighted = true) {
                Text(
                    stringResource(R.string.battle_contest_submit_title), Modifier.padding(bottom = Space.s).semantics { heading() },
                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold,
                )
                val reason = me.submitReason
                if (me.canSubmit || !me.signedIn) {
                    Quiet(stringResource(R.string.battle_contest_submit_text))
                    AppButton(
                        stringResource(R.string.battle_contest_submit_cta), onSubmit, Modifier.padding(top = Space.m),
                        icon = Icons.Rounded.AddAPhoto,
                    )
                } else if (reason != null) {
                    Text(submitReason(reason)?.let { stringResource(it) } ?: reason, style = MaterialTheme.typography.bodyLarge)
                    if (reason == INSTAGRAM_NEEDED) {
                        AppButton(stringResource(R.string.battle_instagram_cta), onInstagram, Modifier.padding(top = Space.m))
                    }
                }
            }
        }
        if (contest.votingOpen && me.likesLeft != null) Quiet(stringResource(R.string.battle_contest_likesLeft, "${me.likesLeft}"))
    }
}

/** The database asks for the Instagram handle: before a photo, a like or a comment. */
const val INSTAGRAM_NEEDED = "contest_instagram_required"

@Composable
private fun Winner(entry: ContestEntry, onOpen: () -> Unit) = ArenaCard(padding = Space.m, onClick = onOpen) {
    val api = LocalGraph.current.battle.contestApi
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.m)) {
        TourPhoto(photoUrl(api.photo(entry), 200), Modifier.size(76.dp).clip(RoundedCornerShape(Radius.control)))
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Awards(entry)
            Text(
                entry.title ?: stringResource(R.string.battle_entry_untitled),
                style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
            )
            entry.author?.name?.let { Quiet(it) }
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.outline)
    }
}

/** «1-е место», «Приз зрительских симпатий». */
@Composable
fun Awards(entry: ContestEntry) {
    val awards = listOfNotNull(
        entry.place?.let { stringResource(R.string.battle_entry_place, "$it") },
        if (entry.isAudienceAward) stringResource(R.string.battle_entry_audienceAward) else null,
    )
    if (awards.isNotEmpty()) {
        Text(awards.joinToString(" · "), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold, color = Gold)
    }
}

@Composable
private fun Rules(text: String) {
    var open by rememberSaveable { mutableStateOf(false) }
    ArenaCard(padding = 0.dp, onClick = { open = !open }) {
        Row(Modifier.padding(Space.l), verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(R.string.battle_contest_rules), Modifier.weight(1f),
                style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
            )
            Icon(if (open) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, null)
        }
        AnimatedVisibility(open) {
            Text(text, Modifier.padding(start = Space.l, end = Space.l, bottom = Space.l), style = MaterialTheme.typography.bodyLarge)
        }
    }
}

@Composable
private fun EntryTile(entry: ContestEntry, onOpen: () -> Unit) {
    val api = LocalGraph.current.battle.contestApi
    val format = rememberFormat()
    val said = listOfNotNull(
        entry.title, entry.author?.name, entry.likes?.let { stringResource(R.string.battle_entry_likes, format.number(it)) },
    ).joinToString(", ")
    Surface(
        onOpen, Modifier.semantics { contentDescription = said }, shape = RoundedCornerShape(Radius.control), color = Color.Transparent,
    ) {
        Column(Modifier.clearAndSetSemantics {}) {
            TourPhoto(
                photoUrl(api.photo(entry), 500),
                Modifier.sharedPhoto(entryKey(entry.id)).fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(Radius.control)),
            )
            Row(
                Modifier.padding(Space.xs, 6.dp), Arrangement.spacedBy(Space.xs), Alignment.CenterVertically,
            ) {
                Text(
                    entry.title ?: entry.author?.name.orEmpty(), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                if (entry.likes != null) {
                    val color = if (entry.isLiked) Gold else MaterialTheme.colorScheme.onSurfaceVariant
                    Icon(if (entry.isLiked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, null, Modifier.size(16.dp), tint = color)
                    Text(format.number(entry.likes), style = MaterialTheme.typography.labelLarge, color = color)
                }
            }
        }
    }
}

/** The photo of the gallery and of its page is one photo. */
fun entryKey(id: String) = "contest-entry-$id"

private fun sortTitle(code: String): Int = when (code) {
    "popular" -> R.string.battle_contest_sort_popular
    "new" -> R.string.battle_contest_sort_new
    else -> R.string.battle_contest_sort_random
}

// «Мои работы»

class MyEntriesModel(private val section: BattleSection) : ViewModel() {
    var entries by mutableStateOf<Answer<List<ContestEntry>>?>(null)
        private set
    var problem by mutableStateOf<Throwable?>(null)
        private set

    suspend fun load() {
        val answer = quietly { section.contestApi.mine(section.language) }
        entries = Answer(answer.getOrNull() ?: entries?.found, answer.exceptionOrNull())
    }

    suspend fun withdraw(entry: ContestEntry) {
        problem = quietly { section.contestApi.withdraw(entry.id) }.exceptionOrNull()
        load()
    }
}

/** One's photos in every contest: the status, the moderator's reason and the withdrawal. */
@Composable
fun MyEntriesScreen(onBack: () -> Unit) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    val model = viewModel { MyEntriesModel(graph.battle) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    var withdrawing by remember { mutableStateOf<ContestEntry?>(null) }
    LaunchedEffect(session?.user?.id) { model.load() }
    val answer = model.entries
    val found = answer?.found

    BlocksPage(stringResource(R.string.battle_entries_mine), onBack, model::load) {
        model.problem?.let { problem -> wide("refusal") { Problem(battleErrorText(problem)) } }
        when {
            answer == null -> wide("loading") { LoadingState(Modifier.padding(Space.xl)) }
            found == null -> wide("problem") { Failure(R.string.battle_entries_failed, answer.problem) { scope.launch { model.load() } } }
            found.isEmpty() -> wide("empty") {
                NoticeCard(
                    Icons.Rounded.PhotoLibrary, stringResource(R.string.battle_entries_empty_title), stringResource(R.string.battle_entries_empty_text),
                )
            }
            else -> items(found, { it.id }) { entry ->
                MyEntry(
                    entry,
                    onOpen = { navigator.push(Route.ContestEntry(entry.contest?.slug.orEmpty(), entry.id, "new")) },
                    onWithdraw = { withdrawing = entry },
                )
            }
        }
    }
    withdrawing?.let { entry ->
        AlertDialog(
            { withdrawing = null },
            confirmButton = {
                TextButton({
                    withdrawing = null
                    graph.scope.launch { model.withdraw(entry) }
                }) { Text(stringResource(R.string.battle_entries_withdraw), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton({ withdrawing = null }) { Text(stringResource(R.string.battle_action_cancel)) } },
            title = { Text(stringResource(R.string.battle_entries_withdraw_ask)) },
            text = { Text(stringResource(R.string.battle_entries_withdraw_text)) },
        )
    }
}

@Composable
private fun MyEntry(entry: ContestEntry, onOpen: () -> Unit, onWithdraw: () -> Unit) = ArenaCard {
    val api = LocalGraph.current.battle.contestApi
    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
            TourPhoto(photoUrl(api.photo(entry), 300), Modifier.size(92.dp).clip(RoundedCornerShape(Radius.control)))
            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.xs)) {
                Text(
                    entry.title ?: stringResource(R.string.battle_entry_untitled),
                    style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
                )
                Quiet(entry.contest?.title.orEmpty())
                val (title, tone) = entryStatus(entry.status)
                Pill(stringResource(title), tone)
                Awards(entry)
            }
        }
        if (!entry.rejection.isNullOrBlank()) {
            Text(stringResource(R.string.battle_entry_reason, entry.rejection), style = MaterialTheme.typography.bodyMedium)
        }
        if (entry.status == "approved") {
            AppButton(stringResource(R.string.battle_entry_open), onOpen, kind = ButtonKind.SECONDARY)
        }
        if (entry.canWithdraw) AppButton(stringResource(R.string.battle_entries_withdraw), onWithdraw, kind = ButtonKind.SECONDARY)
    }
}

private fun entryStatus(code: String): Pair<Int, Tone> = when (code) {
    "approved" -> R.string.battle_entry_status_approved to Tone.GOOD
    "rejected" -> R.string.battle_entry_status_rejected to Tone.BAD
    "disqualified" -> R.string.battle_entry_status_disqualified to Tone.BAD
    "withdrawn" -> R.string.battle_entry_status_withdrawn to Tone.NEUTRAL
    else -> R.string.battle_entry_status_pending to Tone.WARNING
}
