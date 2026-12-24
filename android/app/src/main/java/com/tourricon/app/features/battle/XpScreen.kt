package com.tourricon.app.features.battle

import android.net.Uri
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MilitaryTech
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.OfflineNote
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.shareText
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.rememberFormat
import java.time.Instant
import kotlinx.coroutines.launch

/**
 * «Опыт и награды»: the league's medal, the total, the way to the next league,
 * the achievements and how experience is earned — the site's /account/xp.
 * Discounts and eSIM rewards are the site's: the app sells nothing.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun XpScreen(onBack: () -> Unit) = Arena {
    val graph = LocalGraph.current
    val model = viewModel { BattleHomeModel(graph.battle, celebrates = false) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val user = session?.user?.id
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    // Not known without a network: the link then leads to the home page.
    val nick by produceState<String?>(null, user, online) {
        if (user != null) quietly { graph.battle.api.nick(user) }.onSuccess { value = it }
    }
    LaunchedEffect(user, online) {
        model.open(user)
        model.ask(force = true)
    }
    Page(stringResource(R.string.battle_xp_title), onBack) { insets ->
        val home = model.home
        val xp = home?.xp
        val problem = model.problem
        when {
            // The site has no such page until the battle is open to the person.
            home != null && !home.showsExperience -> ErrorState(
                Icons.Rounded.MilitaryTech, stringResource(R.string.battle_home_closed_title),
                stringResource(R.string.battle_home_closed_soon), Modifier.padding(insets),
            )

            xp != null -> PullToRefreshBox(
                refreshing,
                {
                    scope.launch {
                        refreshing = true
                        model.ask(force = true)
                        refreshing = false
                    }
                },
                Modifier.fillMaxSize().padding(top = insets.calculateTopPadding()),
            ) { Experience(xp, home.catalog, home.claimsOpen, nick, isOld = problem != null) }

            problem == null && (home == null || user == null) -> LoadingState(Modifier.padding(insets))
            else -> ErrorState(
                Icons.Rounded.CloudOff, stringResource(R.string.battle_xp_failed),
                problem?.let { battleErrorText(it) } ?: stringResource(R.string.battle_error_generic),
                Modifier.padding(insets), stringResource(R.string.battle_action_retry), { scope.launch { model.ask(force = true) } },
            )
        }
    }
}

@Composable
private fun Experience(xp: MyXp, catalog: XpCatalog, claimsOpen: Boolean, nick: String?, isOld: Boolean) {
    val navigator = LocalNavigator.current
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    val open: (Achievement) -> Unit = { opened = it.code }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 760.dp
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(Space.l),
            Arrangement.spacedBy(Space.l), Alignment.CenterHorizontally,
        ) {
            val piece = Modifier.widthIn(max = if (wide) ReadableWidth * 2 + Space.xl else ReadableWidth)
            if (isOld) OfflineNote(R.string.battle_kept, piece)
            val summary = @Composable {
                LeagueShowcase(xp, catalog)
                Total(xp, catalog, nick)
            }
            val claims = @Composable {
                if (claimsOpen) {
                    ArenaCard(padding = 0.dp) {
                        ListRow(stringResource(R.string.battle_claims_title), Icons.Rounded.Inbox) { navigator.push(Route.MyClaims) }
                    }
                }
            }
            if (wide) {
                Row(piece, Arrangement.spacedBy(Space.xl)) {
                    Column(Modifier.weight(1f), Arrangement.spacedBy(Space.l)) {
                        summary()
                        Earn(catalog.rules, claimsOpen)
                        claims()
                    }
                    Column(Modifier.weight(1f), Arrangement.spacedBy(Space.s)) { Achievements(xp, catalog, open) }
                }
            } else {
                Column(piece, Arrangement.spacedBy(Space.l)) {
                    summary()
                    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) { Achievements(xp, catalog, open) }
                    Earn(catalog.rules, claimsOpen)
                    claims()
                }
            }
        }
    }
    catalog.achievements.firstOrNull { it.code == opened }?.let { item ->
        AchievementSheet(item, xp.achievements.firstOrNull { it.code == item.code }?.at, nick) { opened = null }
    }
}

/** The big medal of a league and the leagues under it: a tap on one shows its medal. */
@Composable
private fun LeagueShowcase(xp: MyXp, catalog: XpCatalog) {
    val language = stringResource(R.string.language)
    val format = rememberFormat()
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    val shown = catalog.leagues.firstOrNull { it.code == (chosen ?: xp.league) } ?: catalog.leagues.firstOrNull() ?: return
    val list = rememberLazyListState(maxOf(0, catalog.leagues.indexOfFirst { it.code == xp.league } - 1))
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(Space.m), Alignment.CenterHorizontally) {
        AnimatedContent(
            shown, transitionSpec = { (scaleIn(initialScale = 0.85f) + fadeIn()) togetherWith fadeOut() }, label = "medal",
        ) { league ->
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                val name = league.names.text(language)
                Medal(MedalStyle.league(league.code), Modifier.padding(vertical = Space.m), 220.dp, back = name, spinsIn = true)
                Column(
                    Modifier.fillMaxWidth().semantics(mergeDescendants = true) {},
                    Arrangement.spacedBy(Space.xs), Alignment.CenterHorizontally,
                ) {
                    Text(name, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                    if (league.code == xp.league) {
                        GoldPill(stringResource(R.string.battle_xp_here))
                    } else {
                        Quiet(stringResource(R.string.battle_xp_from, format.number(league.threshold)))
                    }
                }
            }
        }
        LazyRow(state = list, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            items(catalog.leagues, key = { it.code }) { league ->
                val isShown = league.code == shown.code
                val said = "${league.names.text(language)}, ${stringResource(R.string.battle_xp_from, format.number(league.threshold))}"
                Column(
                    Modifier.width(88.dp).clip(RoundedCornerShape(Radius.control))
                        .background(MaterialTheme.colorScheme.surfaceContainerLowest.copy(alpha = if (isShown) 1f else 0f))
                        .selectable(isShown, role = Role.Tab) { chosen = league.code }
                        .padding(vertical = Space.s, horizontal = Space.xs)
                        .clearAndSetSemantics { contentDescription = said },
                    Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally,
                ) {
                    MedalPicture(MedalStyle.league(league.code), 44.dp)
                    Text(
                        league.names.text(language),
                        style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.Center,
                        minLines = 2, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        color = with(MaterialTheme.colorScheme) { if (isShown) onSurface else onSurfaceVariant },
                    )
                }
            }
        }
    }
}

@Composable
private fun Total(xp: MyXp, catalog: XpCatalog, nick: String?) = ArenaCard(highlighted = true) {
    val context = LocalContext.current
    val format = rememberFormat()
    val boast = stringResource(R.string.battle_xp_share_league, catalog.leagueName(xp.league, format.language))
    val way = stringResource(R.string.battle_xp_progress)
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(R.string.battle_xp_total), Modifier.weight(1f),
                style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            GoldPill(catalog.leagueName(xp.league, format.language))
        }
        Text(xpText(xp.total, format), style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
        LinearProgressIndicator(
            { xp.progress }, Modifier.fillMaxWidth().semantics { contentDescription = way },
            color = Gold, trackColor = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f),
        )
        Quiet(
            if (xp.left == null) stringResource(R.string.battle_xp_topLeague_short) else leagueLine(xp, catalog, format),
        )
        AppButton(
            stringResource(R.string.battle_xp_share), { context.shareText("$boast\n${inviteUrl(nick, format.language)}") },
            Modifier.padding(top = Space.s), ButtonKind.SECONDARY, Icons.Rounded.Share,
        )
    }
}

/**
 * What a friend opens from a shared medal (the site's xpInviteUrl): the
 * person's page, which counts the invitation; without a nick, the home page.
 */
private fun inviteUrl(nick: String?, language: String) =
    AppConfig.siteUrl(if (nick == null) "/" else "/u/${Uri.encode(nick)}?ref=1", language)

@Composable
private fun Achievements(xp: MyXp, catalog: XpCatalog, onOpen: (Achievement) -> Unit) {
    if (catalog.achievements.isEmpty()) return
    val format = rememberFormat()
    val earned = xp.achievements.associate { it.code to it.at }
    Row(verticalAlignment = Alignment.CenterVertically) {
        SectionHeader(stringResource(R.string.battle_xp_achievements), Modifier.weight(1f))
        Quiet(
            stringResource(R.string.battle_xp_achievements_count, "${earned.size}", "${catalog.achievements.size}"),
            Modifier.padding(end = Space.l),
        )
    }
    ArenaCard(padding = Space.xs) {
        for (item in BattleRules.sorted(catalog.achievements, earned.keys)) AchievementRow(item, earned[item.code], format) { onOpen(item) }
    }
}

@Composable
private fun AchievementRow(item: Achievement, at: Instant?, format: ToursFormat, onClick: () -> Unit) {
    val locked = stringResource(R.string.battle_xp_locked)
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Radius.control)).clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 68.dp).padding(Space.s)
            .semantics(mergeDescendants = true) { if (at == null) stateDescription = locked },
        Arrangement.spacedBy(Space.m), Alignment.CenterVertically,
    ) {
        MedalPicture(MedalStyle.achievement(item.code, item.rarity, at != null), 52.dp)
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(
                item.names.text(format.language), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold,
                color = if (at == null) colors.onSurfaceVariant else colors.onSurface,
            )
            Quiet(
                if (at == null) item.descriptions.text(format.language) else stringResource(R.string.battle_xp_unlockedOn, day(at, format)),
            )
        }
        Icon(
            if (at == null) Icons.Rounded.Lock else Icons.AutoMirrored.Rounded.KeyboardArrowRight, null,
            Modifier.size(20.dp), tint = colors.outline,
        )
    }
}

private fun day(at: Instant, format: ToursFormat) = format.long(at.atZone(BISHKEK).toLocalDate())

/** An achievement up close: its medal to turn, what it is for and when it was earned. */
@Composable
private fun AchievementSheet(item: Achievement, at: Instant?, nick: String?, onClose: () -> Unit) = AppSheet(onClose) { _ ->
    val context = LocalContext.current
    val format = rememberFormat()
    val name = item.names.text(format.language)
    val text = item.shareTexts?.text(format.language)?.ifBlank { null } ?: stringResource(R.string.battle_xp_share_achievement, name)
    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(Space.xl),
        Arrangement.spacedBy(Space.m), Alignment.CenterHorizontally,
    ) {
        Medal(
            MedalStyle.achievement(item.code, item.rarity, at != null), Modifier.padding(bottom = Space.m), 210.dp,
            back = at?.let { day(it, format) }.orEmpty(), spinsIn = at != null,
        )
        SheetTitle(name)
        Text(
            item.descriptions.text(format.language), style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
        )
        if (at == null) {
            Quiet(stringResource(R.string.battle_xp_locked))
        } else {
            Quiet(stringResource(R.string.battle_xp_unlockedOn, day(at, format)))
            AppButton(
                stringResource(R.string.battle_xp_share), { context.shareText("$text\n${inviteUrl(nick, format.language)}") },
                Modifier.padding(top = Space.s), icon = Icons.Rounded.Share,
            )
        }
    }
}

/** «Как заработать опыт»: only what this version has words for. */
@Composable
private fun Earn(rules: List<XpRule>, claimsOpen: Boolean) {
    val known = rules.filter { ruleText(it.code) != null }
    val groups = listOf(
        R.string.battle_xp_earn_auto to known.filter { it.kind == "earn" },
        R.string.battle_xp_earn_claims to known.filter { it.kind == "claim" && claimsOpen },
    ).filter { it.second.isNotEmpty() }
    if (groups.isEmpty()) return
    val format = rememberFormat()
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        SectionHeader(stringResource(R.string.battle_xp_earn))
        ArenaCard {
            Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
                for ((title, list) in groups) {
                    Text(
                        stringResource(title), Modifier.semantics { heading() },
                        style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    for (rule in list) {
                        Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(Space.m)) {
                            Text(ruleWords(rule), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                            Text(
                                stringResource(R.string.battle_xp_plus, format.number(rule.amount)),
                                style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = Gold,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** The text of a rule with its numbers: «Поход на 3000+ м». */
@Composable
private fun ruleWords(rule: XpRule): String {
    val text = stringResource(ruleText(rule.code) ?: return "")
    return rule.params.entries.fold(text) { filled, (name, value) -> filled.replace("{$name}", value) }
}
