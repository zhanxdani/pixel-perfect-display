package com.tourricon.app.features.battle

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.TrendingUp
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.MilitaryTech
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.PollPlan
import com.tourricon.app.core.Polling
import com.tourricon.app.core.design.AlaToo
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.Confetti
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.NoticeCard
import com.tourricon.app.core.design.OfflineNote
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.isMotionAllowed
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.TourPhoto
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.photoUrl
import com.tourricon.app.features.tours.rememberFormat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** «Батл»: the season, one's own points, the race of the regions, what happens now. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BattleRoot() = Arena {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val section = graph.battle
    val model = viewModel { BattleHomeModel(section) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val user = session?.user?.id
    val scope = rememberCoroutineScope()
    val scroll = rememberScrollState()
    var refreshing by remember { mutableStateOf(false) }
    var joining by remember { mutableStateOf(false) }

    LaunchedEffect(user) { model.open(user) }
    Polling(PollPlan.FEED, section.changes, user, online) { model.ask() }
    val reselected = navigator.reselectCount(AppTab.BATTLE)
    LaunchedEffect(reselected) { if (reselected > 0) scroll.animateScrollTo(0) }

    BoxWithConstraints(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        val wide = maxWidth >= 760.dp
        PullToRefreshBox(
            refreshing,
            {
                scope.launch {
                    refreshing = true
                    model.ask(force = true)
                    refreshing = false
                }
            },
            Modifier.fillMaxSize(),
        ) {
            Box(Modifier.fillMaxSize().verticalScroll(scroll)) {
                Ridge()
                Column(
                    Modifier.align(Alignment.TopCenter)
                        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))
                        .widthIn(max = if (wide) ReadableWidth * 2 + Space.xl else ReadableWidth).fillMaxWidth()
                        .statusBarsPadding().navigationBarsPadding().padding(Space.l),
                    Arrangement.spacedBy(Space.l),
                ) {
                    val home = model.home
                    SeasonTitle(home?.battle)
                    if (home == null) {
                        val problem = model.problem
                        if (problem == null) {
                            LoadingState(Modifier.height(320.dp))
                        } else {
                            NoticeCard(
                                Icons.Rounded.CloudOff, stringResource(R.string.battle_home_failed), battleErrorText(problem),
                                stringResource(R.string.battle_action_retry),
                            ) { scope.launch { model.ask(force = true) } }
                            Links(user != null, isOpen = false)
                        }
                        return@Column
                    }
                    if (model.problem != null) OfflineNote(R.string.battle_kept)
                    val own = @Composable {
                        Mine(home, user != null, onJoin = { graph.gate.require { joining = true } })
                        Checkin(home.claimsOpen, user != null)
                        if (home.battle.running == null) Closed(home.battle)
                    }
                    val race = @Composable {
                        if (home.battle.running != null) {
                            Race(home.battle)
                            Top(home)
                            Live(model.feed)
                        }
                    }
                    if (wide) {
                        Row(horizontalArrangement = Arrangement.spacedBy(Space.xl)) {
                            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.l)) {
                                own()
                                home.contest?.let { ContestBanner(it) }
                                Links(user != null, isOpen = home.battle.open)
                            }
                            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.l)) { race() }
                        }
                    } else {
                        own()
                        race()
                        home.contest?.let { ContestBanner(it) }
                        Links(user != null, isOpen = home.battle.open)
                    }
                }
            }
        }
        LeagueUp(model)
    }

    if (joining) {
        JoinBattleSheet(
            knownNick = model.home?.battle?.me?.hasNick,
            onClose = { joining = false },
            onJoined = { scope.launch { model.ask(force = true) } },
        )
    }
}

/** The night mountains behind the title; they go up with the page. */
@Composable
private fun Ridge() {
    val ground = MaterialTheme.colorScheme.background
    AlaToo(
        Modifier.fillMaxWidth().height(260.dp).drawWithContent {
            drawContent()
            drawRect(Brush.verticalGradient(0.25f to Color.Transparent, 1f to ground))
        },
    )
}

@Composable
private fun SeasonTitle(battle: Battle?) = Column(
    Modifier.padding(start = Space.xs, top = Space.s, bottom = Space.xl), Arrangement.spacedBy(Space.xs),
) {
    val section = LocalGraph.current.battle
    Text(
        stringResource(R.string.battle_home_title),
        Modifier.semantics { heading() },
        style = MaterialTheme.typography.displaySmall,
        fontWeight = FontWeight.Black,
    )
    val season = battle?.running ?: return@Column
    val left = BattleRules.daysLeft(season.endsAt, section.now())
    Text(
        listOfNotNull(
            season.names.text(stringResource(R.string.language)),
            left?.let {
                if (it == 0) stringResource(R.string.battle_home_lastDay) else stringResource(R.string.battle_home_daysLeft, "$it")
            },
        ).joinToString(" · "),
        // The moon stands on the right.
        Modifier.fillMaxWidth(0.68f),
        style = MaterialTheme.typography.titleMedium,
    )
}

// «Мои очки»

@Composable
private fun Mine(home: BattleHome, signedIn: Boolean, onJoin: () -> Unit) {
    val navigator = LocalNavigator.current
    val format = rememberFormat()
    val colors = MaterialTheme.colorScheme
    if (!signedIn) {
        // No season, nothing to join: the screen says so below.
        if (home.battle.running == null) return
        ArenaCard(highlighted = true) {
            Offer(
                stringResource(R.string.battle_home_guest_title), stringResource(R.string.battle_home_guest_text),
                stringResource(R.string.battle_home_guest_cta), onJoin,
            )
        }
        return
    }
    if (!home.showsExperience) return
    val me = home.battle.me
    val xp = home.xp
    ArenaCard(highlighted = true, onClick = { navigator.push(Route.Xp) }) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.m)) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.xs)) {
                Text(stringResource(R.string.battle_home_my), style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant)
                if (xp == null) {
                    Quiet(stringResource(R.string.battle_home_my_none))
                    return@Column
                }
                AnimatedContent(xp.total, label = "xp") {
                    Text(xpText(it, format), style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
                }
                home.battle.standing?.let { mine ->
                    Text(
                        stringResource(R.string.battle_home_seasonPoints, format.number(mine.points)),
                        style = MaterialTheme.typography.bodyLarge,
                    )
                    if (mine.regionPlace != null) {
                        GoldPill(
                            stringResource(R.string.battle_home_place, "${mine.regionPlace}", regionShortTitle(mine.region)),
                            Modifier.padding(top = Space.xs),
                        )
                    }
                }
            }
            if (xp != null) XpRing(xp)
        }
        if (xp != null) Quiet(leagueLine(xp, home.catalog, format), Modifier.padding(top = Space.m))
    }
    if (home.battle.running == null || me?.joined == true) return
    ArenaCard {
        if (me?.bannedUntil != null) {
            Text(
                stringResource(R.string.battle_home_banned, format.long(me.bannedUntil.atZone(BISHKEK).toLocalDate())),
                style = MaterialTheme.typography.bodyLarge,
            )
        } else {
            Offer(
                stringResource(R.string.battle_home_join_title), stringResource(R.string.battle_home_join_text),
                stringResource(R.string.battle_home_join_cta), onJoin,
            )
        }
    }
}

@Composable
private fun Offer(title: String, text: String, action: String, onAction: () -> Unit) =
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        Quiet(text)
        AppButton(action, onAction, Modifier.padding(top = Space.s))
    }

/** «До лиги «Золото» — 250 XP», or the highest league. */
@Composable
fun leagueLine(xp: MyXp, catalog: XpCatalog, format: ToursFormat): String {
    val left = xp.left
    return if (left == null || xp.nextLeague == null) {
        stringResource(R.string.battle_xp_topLeague, catalog.leagueName(xp.league, format.language))
    } else {
        stringResource(R.string.battle_xp_toNext, catalog.leagueName(xp.nextLeague, format.language), format.number(left))
    }
}

/** The way to the next league as a gold ring around the league's medal; it fills when it comes into view. */
@Composable
private fun XpRing(xp: MyXp) {
    val shown = remember { Animatable(if (isMotionAllowed) 0f else xp.progress) }
    LaunchedEffect(xp.progress) { shown.animateTo(xp.progress, tween(1100, easing = FastOutSlowInEasing)) }
    val track = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f)
    Box(Modifier.size(104.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize().padding(5.dp)) {
            val line = Stroke(9.dp.toPx(), cap = StrokeCap.Round)
            drawArc(track, 0f, 360f, useCenter = false, style = line)
            if (shown.value > 0f) {
                drawArc(
                    Brush.sweepGradient(listOf(Gold, Color(0xFFFFF1B8), Gold)),
                    -90f, 360f * shown.value, useCenter = false, style = line,
                )
            }
        }
        MedalPicture(MedalStyle.league(xp.league), 68.dp)
    }
}

// «Отметить поход»

@Composable
private fun Checkin(isOpen: Boolean, signedIn: Boolean) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val pending by graph.battle.claims.pending.collectAsStateWithLifecycle()
    if (!isOpen && pending.isEmpty()) return
    val refused = pending.count { it.refusal != null }
    val waiting = pending.size - refused
    ArenaCard(padding = 0.dp) {
        if (isOpen) {
            Surface(
                { graph.gate.require(R.string.auth_reason_hike) { navigator.push(Route.Checkin) } },
                color = Color.Transparent,
            ) {
                Row(Modifier.padding(Space.l), Arrangement.spacedBy(Space.l), Alignment.CenterVertically) {
                    Box(Modifier.size(52.dp).background(Gold, CircleShape), contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.CameraAlt, null, Modifier.size(26.dp), tint = Color(0xFF231A02))
                    }
                    Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                        Text(
                            stringResource(R.string.battle_home_checkin_title),
                            style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
                        )
                        Quiet(stringResource(R.string.battle_home_checkin_text))
                    }
                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.outline)
                }
            }
        }
        if (signedIn) {
            ListRow(
                stringResource(R.string.battle_claims_title), Icons.Rounded.Inbox,
                value = when {
                    refused > 0 -> stringResource(R.string.battle_home_claims_refused, "$refused")
                    waiting > 0 -> stringResource(R.string.battle_home_claims_waiting, "$waiting")
                    else -> null
                },
            ) { navigator.push(Route.MyClaims) }
        }
    }
}

@Composable
private fun Closed(battle: Battle) = ArenaCard {
    val format = rememberFormat()
    Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        Text(
            stringResource(R.string.battle_home_closed_title), Modifier.semantics { heading() },
            style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
        )
        val next = battle.next
        Quiet(
            if (next == null) {
                stringResource(if (battle.open) R.string.battle_home_closed_text else R.string.battle_home_closed_soon)
            } else {
                stringResource(
                    R.string.battle_home_closed_next, next.names.text(format.language),
                    format.long(next.startsAt.atZone(BISHKEK).toLocalDate()),
                )
            },
        )
    }
}

// The race

@Composable
private fun Race(battle: Battle) {
    val regions = battle.regions.sortedBy { it.place }
    if (regions.isEmpty()) return
    val format = rememberFormat()
    val best = maxOf(1, regions.maxOf { it.points })
    Block(R.string.battle_home_race) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
            for (region in regions) {
                RaceRow(region, region.points.toFloat() / best, battle.me?.joined == true && battle.me.region == region.code, format)
            }
        }
    }
}

@Composable
private fun RaceRow(region: RegionScore, share: Float, mine: Boolean, format: ToursFormat) {
    val colors = MaterialTheme.colorScheme
    val name = region.names.text(format.language)
    val said = stringResource(R.string.battle_home_race_row, "${region.place}", name, format.number(region.points))
    val shown = remember { Animatable(if (isMotionAllowed) 0f else share) }
    LaunchedEffect(share) { shown.animateTo(share, tween(700, delayMillis = region.place * 40, easing = FastOutSlowInEasing)) }
    Column(Modifier.clearAndSetSemantics { contentDescription = said }, Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s)) {
            Place(region.place)
            Row(Modifier.weight(1f), Arrangement.spacedBy(Space.s), Alignment.CenterVertically) {
                Text(
                    name, Modifier.weight(1f, fill = false),
                    style = MaterialTheme.typography.bodyLarge, fontWeight = if (mine) FontWeight.Bold else FontWeight.Normal,
                )
                if (mine) GoldPill(stringResource(R.string.battle_home_mine))
            }
            Text(format.number(region.points), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
        }
        Box(
            Modifier.fillMaxWidth().height(8.dp).drawBehind {
                val round = CornerRadius(size.height / 2)
                drawRoundRect(Color.White.copy(alpha = 0.08f), cornerRadius = round)
                drawRoundRect(
                    if (mine) Gold else colors.primary,
                    size = Size(maxOf(size.height, size.width * shown.value), size.height), cornerRadius = round,
                )
            },
        )
    }
}

/** The first three places wear medals. */
@Composable
private fun Place(place: Int) = Box(Modifier.widthIn(min = 30.dp), contentAlignment = Alignment.CenterStart) {
    val metal = listOf(Metal.GOLD, Metal.SILVER, Metal.BRONZE).getOrNull(place - 1)
    if (metal == null) {
        Text(
            "$place", Modifier.widthIn(min = 26.dp).padding(start = Space.xs),
            style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return@Box
    }
    Box(
        Modifier.size(26.dp).background(Brush.linearGradient(listOf(metal.light, metal.body)), CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text("$place", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Black, color = Color(0xFF1B1405))
    }
}

@Composable
private fun Top(home: BattleHome) {
    if (home.battle.top.isEmpty()) return
    val format = rememberFormat()
    val colors = MaterialTheme.colorScheme
    Block(R.string.battle_home_top, Space.s) {
        for (row in home.battle.top) {
            val background = if (row.me) colors.primary.copy(alpha = 0.24f) else Color.Transparent
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(Radius.control)).background(background)
                    .heightIn(min = 52.dp).padding(horizontal = Space.s, vertical = Space.xs).semantics(mergeDescendants = true) {},
                Arrangement.spacedBy(Space.s),
                Alignment.CenterVertically,
            ) {
                Place(row.place)
                Column(Modifier.weight(1f)) {
                    Text(
                        when {
                            row.me -> stringResource(R.string.battle_home_you)
                            row.hidden || row.nick == null -> stringResource(R.string.battle_home_hidden)
                            else -> row.nick
                        },
                        style = MaterialTheme.typography.bodyLarge, fontWeight = if (row.me) FontWeight.Bold else FontWeight.Medium,
                    )
                    val league = row.league?.let { home.catalog.leagueName(it, format.language) }
                    Quiet(listOfNotNull(regionShortTitle(row.region), row.city, league).filter { it.isNotBlank() }.joinToString(" · "))
                }
                Text(format.number(row.points), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
            }
        }
    }
}

@Composable
private fun Live(feed: BattleFeed) {
    if (!feed.open || (feed.events.isEmpty() && feed.overtakes.isEmpty())) return
    val now = LocalGraph.current.battle.now()
    val format = rememberFormat()
    Block(R.string.battle_home_live) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
            for (event in feed.overtakes.take(2)) {
                val text = stringResource(
                    R.string.battle_live_overtake, regionTitle(event.region), regionTitle(event.passed), "${event.place}",
                )
                FeedRow(Icons.AutoMirrored.Rounded.TrendingUp, Gold, text, agoText(event.at, now))
            }
            for (event in feed.events.take(6)) {
                val text = stringResource(R.string.battle_live_event, event.nick, regionShortTitle(event.region), format.number(event.points))
                FeedRow(Icons.Rounded.Bolt, MaterialTheme.colorScheme.primary, text, agoText(event.at, now))
            }
        }
    }
}

@Composable
private fun FeedRow(icon: ImageVector, color: Color, text: String, ago: String) = Row(
    Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(Space.m),
) {
    Icon(icon, null, Modifier.size(20.dp), tint = color)
    Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
    Text(ago, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun Block(title: Int, padding: Dp = Space.l, content: @Composable () -> Unit) =
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        SectionHeader(stringResource(title))
        ArenaCard(padding = padding) { content() }
    }

/** The photo contest of the moment. */
@Composable
private fun ContestBanner(contest: ContestCard) {
    val navigator = LocalNavigator.current
    ArenaCard(padding = 0.dp, onClick = { navigator.push(Route.Contest(contest.slug)) }) {
        if (contest.cover != null) TourPhoto(photoUrl(contest.cover, 800), Modifier.fillMaxWidth().height(150.dp))
        Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.xs)) {
            Text(
                stringResource(R.string.battle_home_contest_kicker, contestStatus(contest.status)),
                style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = Gold,
            )
            Text(contest.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            contestLine(contest)?.let { Quiet(it) }
        }
    }
}

/** [isOpen]: the site has no page of the battle and nothing of experience while it is off. */
@Composable
private fun Links(signedIn: Boolean, isOpen: Boolean) {
    val navigator = LocalNavigator.current
    val experience: @Composable () -> Unit = {
        ListRow(stringResource(R.string.battle_xp_title), Icons.Rounded.MilitaryTech) { navigator.push(Route.Xp) }
    }
    val site: @Composable () -> Unit = {
        ListRow(stringResource(R.string.battle_home_site), Icons.Rounded.Map) { navigator.push(Route.Web(AppTab.BATTLE.rootPath)) }
    }
    RowGroup(
        listOfNotNull(
            { ListRow(stringResource(R.string.battle_contests_title), Icons.Rounded.PhotoLibrary) { navigator.push(Route.Contests) } },
            experience.takeIf { signedIn && isOpen },
            site.takeIf { isOpen },
        ),
    )
}

/** «Новая лига!»: confetti and the medal for four seconds, once. */
@Composable
private fun BoxScope.LeagueUp(model: BattleHomeModel) {
    val haptics = LocalHapticFeedback.current
    val league = model.newLeague
    var last by remember { mutableStateOf<League?>(null) }
    if (league != null) last = league
    LaunchedEffect(model.celebrations) {
        if (model.newLeague == null) return@LaunchedEffect
        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        delay(4_000)
        model.newLeague = null
    }
    Confetti(
        if (league != null) model.celebrations else 0,
        listOf(Gold, MaterialTheme.colorScheme.primary, Color.White, Color(0xFFC2473A)),
    )
    AnimatedVisibility(league != null, Modifier.align(Alignment.Center), scaleIn() + fadeIn(), scaleOut() + fadeOut()) {
        val shown = last ?: return@AnimatedVisibility
        Surface(
            shape = RoundedCornerShape(32.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh, shadowElevation = 12.dp,
        ) {
            Column(
                Modifier.padding(Space.xl).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Assertive },
                Arrangement.spacedBy(Space.s), Alignment.CenterHorizontally,
            ) {
                Medal(MedalStyle.league(shown.code), size = 150.dp, spinsIn = true)
                Text(
                    stringResource(R.string.battle_xp_leagueUp_title), Modifier.padding(top = Space.s),
                    style = MaterialTheme.typography.titleMedium, color = Gold,
                )
                Text(
                    shown.names.text(stringResource(R.string.language)),
                    style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold,
                )
            }
        }
    }
}
