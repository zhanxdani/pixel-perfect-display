package com.tourricon.app.features.battle

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Terrain
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.text.font.FontWeight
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
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.Note
import com.tourricon.app.core.design.NoticeCard
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.TourPhoto
import com.tourricon.app.features.tours.rememberFormat
import kotlinx.coroutines.launch

class MyClaimsModel(private val section: BattleSection) : ViewModel() {
    var claims by mutableStateOf<List<MyClaim>?>(null)
        private set
    var problem by mutableStateOf<Throwable?>(null)
        private set

    suspend fun load() {
        quietly { section.claimApi.mine() }.fold(
            {
                claims = it
                problem = null
            },
            { problem = it },
        )
    }
}

/** «Мои отметки»: the hikes still in the phone, and what the moderator said about the sent ones. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MyClaimsScreen(onBack: () -> Unit) = Arena {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val section = graph.battle
    val scope = rememberCoroutineScope()
    val model = viewModel { MyClaimsModel(section) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val pending by section.claims.pending.collectAsStateWithLifecycle()
    var refreshing by remember { mutableStateOf(false) }
    // A hike that has left the phone appears among the sent ones.
    LaunchedEffect(session?.user?.id, online, pending.size) { model.load() }

    Page(stringResource(R.string.battle_claims_title), onBack) { insets ->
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
                Column(Modifier.widthIn(max = ReadableWidth).fillMaxWidth(), Arrangement.spacedBy(Space.m)) {
                    if (pending.isNotEmpty()) {
                        SectionHeader(stringResource(R.string.battle_claims_inPhone))
                        for (claim in pending) Waiting(claim, online)
                        if (online && pending.any { it.refusal == null }) {
                            AppButton(
                                stringResource(R.string.battle_claims_sendNow), { scope.launch { section.claims.sendNow() } },
                                kind = ButtonKind.SECONDARY,
                            )
                        }
                    }
                    val claims = model.claims
                    val problem = model.problem
                    when {
                        problem != null && claims == null -> NoticeCard(
                            Icons.Rounded.CloudOff, stringResource(R.string.battle_claims_failed), battleErrorText(problem),
                            stringResource(R.string.battle_action_retry),
                        ) { scope.launch { model.load() } }

                        claims == null -> LoadingState(Modifier.padding(Space.xl))
                        claims.isEmpty() -> if (pending.isEmpty()) {
                            NoticeCard(
                                Icons.Rounded.Terrain, stringResource(R.string.battle_claims_empty_title),
                                stringResource(R.string.battle_claims_empty_text), stringResource(R.string.battle_capture_title),
                            ) { graph.gate.require(R.string.auth_reason_hike) { navigator.push(Route.Checkin) } }
                        }
                        else -> {
                            SectionHeader(stringResource(R.string.battle_claims_sent))
                            for (claim in claims) Sent(claim) { scope.launch { model.load() } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Waiting(claim: PendingClaim, online: Boolean) = ArenaCard {
    val section = LocalGraph.current.battle
    val scope = rememberCoroutineScope()
    val format = rememberFormat()
    var asking by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
        Column {
            Text(
                claim.draft?.form?.place?.trim() ?: stringResource(R.string.battle_claims_unknown),
                style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
            )
            Quiet(format.moment(claim.draft?.stamp?.at ?: claim.at))
        }
        DeliveryNote(Delivery.of(claim, online))
        val estimate = claim.draft?.estimate ?: 0
        if (claim.refusal == null && estimate > 0) {
            Estimate(stringResource(R.string.battle_saved_estimate_short, format.number(estimate)))
        }
        if (claim.afterRefusal == Refusal.FOR_NOW) {
            AppButton(stringResource(R.string.battle_claims_sendAgain), { scope.launch { section.claims.sendAgain(claim) } })
        }
        // One that may still be taken is not thrown away by one tap.
        val isOver = claim.afterRefusal == Refusal.FINAL
        AppButton(
            stringResource(if (isOver) R.string.battle_claims_dismiss else R.string.battle_claims_delete),
            { if (isOver) scope.launch { section.claims.remove(claim) } else asking = true },
            kind = ButtonKind.SECONDARY,
        )
    }
    if (asking) {
        AlertDialog(
            { asking = false },
            confirmButton = {
                TextButton({
                    asking = false
                    scope.launch { section.claims.remove(claim) }
                }) { Text(stringResource(R.string.battle_claims_delete), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton({ asking = false }) { Text(stringResource(R.string.battle_action_cancel)) } },
            text = { Text(stringResource(R.string.battle_claims_delete_ask)) },
        )
    }
}

@Composable
private fun Sent(claim: MyClaim, onAnswered: () -> Unit) = ArenaCard {
    val section = LocalGraph.current.battle
    val format = rememberFormat()
    // The bucket is closed: the photo has an address for an hour.
    val photo by produceState<String?>(null, claim.id) {
        value = claim.photos.firstOrNull()?.let { quietly { section.claimApi.photoUrl(it.path) }.getOrNull() }
    }
    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
            if (claim.photos.isNotEmpty()) TourPhoto(photo, Modifier.size(76.dp).clip(RoundedCornerShape(Radius.control)))
            Column(Modifier.weight(1f), Arrangement.spacedBy(Space.xs)) {
                Text(claim.place, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Quiet(
                    listOfNotNull(
                        HikeKind.of(claim.kind)?.let { stringResource(it.title) }, format.long(claim.date),
                        claim.altitude?.let { stringResource(R.string.battle_claim_metres, format.number(it)) },
                    ).joinToString(" · "),
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                    val (title, tone) = status(claim.status)
                    Pill(stringResource(title), tone)
                    if (claim.status == "approved" && (claim.awarded ?: 0) > 0) {
                        GoldPill(stringResource(R.string.battle_claims_awarded, format.number(claim.awarded ?: 0)))
                    }
                }
            }
        }
        if (claim.status == "rejected") Quiet(stringResource(R.string.battle_claims_reason, stringResource(reason(claim.reason))))
        if (claim.question != null) Note(claim.question, tone = Tone.WARNING, title = stringResource(R.string.battle_claims_question))
        if (claim.status == "info_requested") {
            Answer(claim.id, onAnswered)
        } else if (!claim.answer.isNullOrBlank()) {
            Note(claim.answer, title = stringResource(R.string.battle_claims_answer_sent))
        }
    }
}

@Composable
private fun Answer(claim: String, onAnswered: () -> Unit) {
    val api = LocalGraph.current.battle.claimApi
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var text by rememberSaveable(claim) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    FormField(
        stringResource(R.string.battle_claims_answer), text, { text = it.take(ClaimLimits.TEXT_MAX) },
        hint = stringResource(R.string.battle_claims_answer_hint), lines = 2..6,
    )
    Problem(problem)
    AppButton(
        stringResource(R.string.battle_claims_answer_send),
        {
            scope.launch {
                busy = true
                problem = null
                quietly { api.answer(claim, text.trim()) }.fold({ onAnswered() }, { problem = context.battleError(it) })
                busy = false
            }
        },
        enabled = text.isNotBlank(), busy = busy,
    )
}

private fun status(code: String): Pair<Int, Tone> = when (code) {
    "approved" -> R.string.battle_claim_status_approved to Tone.GOOD
    "rejected" -> R.string.battle_claim_status_rejected to Tone.BAD
    "info_requested" -> R.string.battle_claim_status_info_requested to Tone.WARNING
    else -> R.string.battle_claim_status_pending to Tone.ACCENT
}

@StringRes
private fun reason(code: String?): Int = when (code) {
    "duplicate" -> R.string.battle_claim_reason_duplicate
    "insufficient" -> R.string.battle_claim_reason_insufficient
    "not_own" -> R.string.battle_claim_reason_not_own
    "photo_mismatch" -> R.string.battle_claim_reason_photo_mismatch
    "place_mismatch" -> R.string.battle_claim_reason_place_mismatch
    "rules_violation" -> R.string.battle_claim_reason_rules_violation
    else -> R.string.battle_claim_reason_other
}
