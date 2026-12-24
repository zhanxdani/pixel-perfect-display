package com.tourricon.app.features.battle

import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import coil3.compose.AsyncImage
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.CheckLine
import com.tourricon.app.core.design.ChoiceChip
import com.tourricon.app.core.design.DayDialog
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.Note
import com.tourricon.app.core.design.OpeningField
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.PickField
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.rememberFormat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** «Отметить поход»: the photo, the form filled from it, and where the claim is after that. */
class CheckinModel(private val section: BattleSection) : ViewModel() {
    var shot by mutableStateOf<HikeShot?>(null)
        private set
    var form by mutableStateOf(ClaimForm())
        private set
    var help by mutableStateOf(ClaimHelp())
        private set
    var problem by mutableStateOf<Int?>(null)
        private set
    var busy by mutableStateOf(false)
        private set

    /** The claim that is in the queue: its place there and what it says. */
    var saved by mutableStateOf<Pair<String, ClaimDraft>?>(null)
        private set

    init {
        viewModelScope.launch {
            help = section.keptHelp()
            help = section.freshHelp()
        }
    }

    val xp get() = ClaimXp(help.rules)
    val estimate get() = xp.estimate(form.altitude.toIntOrNull(), form.days.toIntOrNull(), form.day)
    val suggestions
        get() = if (form.placeId == null) HikePlace.suggest(help.places, form.place, section.language) else emptyList()

    fun take(shot: HikeShot) {
        this.shot = shot
        problem = null
        // A second photo of the same hike keeps what was already written.
        val fresh = ClaimForm.of(shot.stamp)
        form = if (form == ClaimForm()) fresh else form.copy(date = fresh.date, altitude = fresh.altitude.ifEmpty { form.altitude })
    }

    fun retake() {
        shot = null
        problem = null
    }

    fun another() {
        shot = null
        saved = null
        form = ClaimForm()
    }

    fun edit(form: ClaimForm) {
        this.form = form
        problem = null
    }

    /** A name of the catalogue links the claim to its place; any other text is a free place. */
    fun type(place: String) = edit(
        form.copy(
            place = place.take(ClaimLimits.PLACE_MAX),
            placeId = help.places.firstOrNull { it.isCalled(place, section.language) }?.id,
        ),
    )

    fun choose(place: HikePlace) = edit(form.copy(place = place.name(section.language), placeId = place.id))

    fun send() {
        val shot = shot ?: return
        if (busy) return
        form.problems(section.now(), xp.winterMonths).firstOrNull()?.let {
            problem = it.text
            return
        }
        val user = section.user
        if (user == null) {
            problem = R.string.battle_error_signedOut
            return
        }
        val draft = ClaimDraft(user, form, shot.stamp, shot.sha256, PhotoExif.of(shot.stamp, PHONE), estimate)
        busy = true
        viewModelScope.launch {
            try {
                saved = section.claims.add(draft, shot.jpeg) to draft
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // No room on the phone.
                problem = R.string.battle_claim_saveFailed
            }
            busy = false
        }
    }

    private companion object {
        val PHONE = "${Build.MANUFACTURER} ${Build.MODEL}".trim().replaceFirstChar(Char::uppercaseChar)
    }
}

@Composable
fun CheckinScreen(onBack: () -> Unit) = Arena {
    val section = LocalGraph.current.battle
    val model = viewModel { CheckinModel(section) }
    val shot = model.shot
    val saved = model.saved
    when {
        saved != null -> SavedStep(saved.first, saved.second, model::another, onBack)
        shot != null -> {
            BackHandler(onBack = model::retake)
            FormStep(model, shot)
        }
        else -> CaptureScreen(model::take, onBack)
    }
}

@Composable
private fun Steps(insets: PaddingValues, content: @Composable () -> Unit) = Column(
    Modifier.fillMaxSize().padding(insets).imePadding().verticalScroll(rememberScrollState()).padding(Space.l),
    horizontalAlignment = Alignment.CenterHorizontally,
) {
    Column(Modifier.widthIn(max = ReadableWidth).fillMaxWidth(), Arrangement.spacedBy(Space.l)) { content() }
}

// The form (the site's /account/xp/claim)

@Composable
private fun FormStep(model: CheckinModel, shot: HikeShot) {
    val focus = LocalFocusManager.current
    val gate = LocalGraph.current.gate
    Page(stringResource(R.string.battle_claim_form_title), model::retake) { insets ->
        Steps(insets) {
            ArenaCard {
                Row(horizontalArrangement = Arrangement.spacedBy(Space.l)) {
                    AsyncImage(
                        shot.jpeg, stringResource(R.string.battle_claim_photo),
                        Modifier.size(104.dp, 138.dp).clip(RoundedCornerShape(Radius.control)), contentScale = ContentScale.Crop,
                    )
                    StampList(shot.stamp, Modifier.weight(1f))
                }
                AppButton(
                    stringResource(R.string.battle_claim_retake), model::retake, Modifier.padding(top = Space.m), ButtonKind.SECONDARY,
                )
            }
            ArenaCard { Fields(model) }
            ArenaCard { Consent(model) }
            Problem(model.problem?.let { stringResource(it) })
            AppButton(
                stringResource(R.string.battle_claim_send),
                {
                    focus.clearFocus()
                    gate.require(R.string.auth_reason_hike) { model.send() }
                },
                enabled = model.form.truth, busy = model.busy,
            )
        }
    }
}

@Composable
private fun Fields(model: CheckinModel) = Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
    val section = LocalGraph.current.battle
    val format = rememberFormat()
    val form = model.form
    Text(stringResource(R.string.battle_claim_kind), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
        for (kind in HikeKind.entries) ChoiceChip(stringResource(kind.title), form.kind == kind) { model.edit(form.copy(kind = kind)) }
    }
    FormField(
        stringResource(R.string.battle_claim_place), form.place, model::type, hint = stringResource(R.string.battle_claim_place_hint),
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
    )
    val focus = LocalFocusManager.current
    val suggestions = model.suggestions
    if (suggestions.isNotEmpty()) {
        Column {
            for (place in suggestions) ListRow(place.name(section.language), Icons.Rounded.LocationOn, opens = false) {
                focus.clearFocus()
                model.choose(place)
            }
        }
    }
    if (form.placeId == null) {
        PickField(
            stringResource(R.string.battle_claim_region), form.region, BattleRules.REGIONS, { regionTitle(it) },
            hint = stringResource(R.string.battle_claim_region_pick),
        ) { model.edit(form.copy(region = it)) }
    }
    var picking by remember { mutableStateOf(false) }
    OpeningField(
        stringResource(R.string.battle_claim_date), form.day?.let(format::long).orEmpty(), Icons.Rounded.CalendarMonth,
        note = stringResource(if (form.kind == HikeKind.WINTER) R.string.battle_claim_date_winter else R.string.battle_claim_date_hint),
    ) { picking = true }
    if (picking) {
        val range = remember { ClaimForm.range(section.now()) }
        DayDialog(
            form.day, range.start.year..range.endInclusive.year, { it in range }, { picking = false },
        ) {
            picking = false
            model.edit(form.copy(date = it.toString()))
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
        val numbers = KeyboardOptions(keyboardType = KeyboardType.Number)
        FormField(
            stringResource(R.string.battle_claim_altitude), form.altitude,
            { model.edit(form.copy(altitude = ClaimForm.digits(it, 4))) }, Modifier.weight(1f), keyboard = numbers,
        )
        FormField(
            stringResource(R.string.battle_claim_days), form.days,
            { model.edit(form.copy(days = ClaimForm.digits(it, 2).trimStart('0'))) }, Modifier.weight(1f), keyboard = numbers,
        )
    }
    Quiet(stringResource(R.string.battle_claim_altitude_hint))
    FormField(
        stringResource(R.string.battle_claim_description), form.text, { model.edit(form.copy(text = it.take(ClaimLimits.TEXT_MAX))) },
        hint = stringResource(R.string.battle_claim_description_hint), lines = 3..8,
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
    )
}

@Composable
private fun Consent(model: CheckinModel) = Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
    val format = rememberFormat()
    if (model.estimate > 0) Estimate(stringResource(R.string.battle_claim_xpPreview, format.number(model.estimate)))
    Quiet(stringResource(R.string.battle_claim_rules))
    Note(stringResource(R.string.battle_claim_warning), tone = Tone.WARNING)
    CheckLine(stringResource(R.string.battle_claim_truth), model.form.truth) { model.edit(model.form.copy(truth = it)) }
}

/** The experience a claim may give, never as granted. */
@Composable
fun Estimate(text: String, modifier: Modifier = Modifier) = Row(modifier, Arrangement.spacedBy(Space.s)) {
    Icon(Icons.Rounded.AutoAwesome, null, Modifier.size(20.dp), tint = Gold)
    Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = Gold)
}

/** What is attached to a photo. */
@Composable
fun StampList(stamp: HikeStamp, modifier: Modifier = Modifier) = Column(modifier, Arrangement.spacedBy(Space.s)) {
    val format = rememberFormat()
    StampRow(R.string.battle_stamp_place, stamp.place ?: stringResource(R.string.battle_stamp_place_none))
    if (stamp.accuracy != null) StampRow(R.string.battle_stamp_accuracy, stringResource(R.string.battle_capture_accuracy, "${stamp.accuracy}"))
    StampRow(
        R.string.battle_stamp_altitude,
        stamp.altitude?.let { stringResource(R.string.battle_claim_metres, format.number(it)) } ?: stringResource(R.string.battle_stamp_altitude_none),
    )
    StampRow(R.string.battle_stamp_time, format.moment(stamp.at))
}

@Composable
private fun StampRow(@StringRes title: Int, value: String) = Column(Modifier.semantics(mergeDescendants = true) {}) {
    Text(stringResource(title), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    Text(value, style = MaterialTheme.typography.bodyMedium)
}

// «Отметка сохранена»

/** Where a hike of the queue is. */
sealed interface Delivery {
    /** In the phone, and there is no network. */
    data object Waits : Delivery

    /** Being sent, or waiting for the next try. */
    data object Sending : Delivery

    /** The server has it: it is the moderator's turn. */
    data object Sent : Delivery

    /** The server refused it. */
    data class Refused(val reason: String) : Delivery

    companion object {
        fun of(claim: PendingClaim, online: Boolean): Delivery = when {
            claim.refusal != null -> Refused(claim.refusal)
            online -> Sending
            else -> Waits
        }
    }
}

@Composable
private fun SavedStep(id: String, draft: ClaimDraft, onAnother: () -> Unit, onDone: () -> Unit) {
    val graph = LocalGraph.current
    val format = rememberFormat()
    val pending by graph.battle.claims.pending.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val claim = pending.firstOrNull { it.id == id }
    // The list is told of a new hike a moment later than the queue: whether it has left is asked there.
    val hasLeft by produceState(false, claim) { value = claim == null && !graph.battle.claims.has(id) }
    val state = when {
        claim != null -> Delivery.of(claim, online)
        hasLeft -> Delivery.Sent
        else -> Delivery.Sending
    }
    Page(stringResource(R.string.battle_claims_title), onDone) { insets ->
        Steps(insets) {
            Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                Text(
                    stringResource(
                        when (state) {
                            Delivery.Sent -> R.string.battle_saved_title_sent
                            is Delivery.Refused -> R.string.battle_saved_title_refused
                            else -> R.string.battle_saved_title
                        },
                    ),
                    Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite },
                    style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold,
                )
                Text(draft.form.place.trim(), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            DeliveryNote(state)
            ArenaCard {
                Text(
                    stringResource(R.string.battle_saved_attached), Modifier.padding(bottom = Space.m),
                    style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
                )
                StampList(draft.stamp)
            }
            if (state !is Delivery.Refused && draft.estimate > 0) {
                Estimate(stringResource(R.string.battle_saved_estimate, format.number(draft.estimate)))
            }
            AppButton(stringResource(R.string.battle_action_done), onDone)
            AppButton(stringResource(R.string.battle_saved_another), onAnother, kind = ButtonKind.SECONDARY)
        }
    }
}

@Composable
fun DeliveryNote(state: Delivery, modifier: Modifier = Modifier) = when (state) {
    Delivery.Waits -> Note(
        stringResource(R.string.battle_saved_waits_text), modifier, Tone.WARNING,
        stringResource(R.string.battle_saved_waits_title), Icons.Rounded.CloudOff,
    )
    Delivery.Sending -> Note(
        stringResource(R.string.battle_saved_sending_text), modifier, Tone.ACCENT,
        stringResource(R.string.battle_saved_sending_title), Icons.Rounded.CloudUpload,
    )
    Delivery.Sent -> Note(
        stringResource(R.string.battle_saved_sent_text), modifier, Tone.GOOD,
        stringResource(R.string.battle_saved_sent_title), Icons.Rounded.CheckCircle,
    )
    is Delivery.Refused -> Note(
        listOfNotNull(
            LocalContext.current.battleError(state.reason),
            stringResource(R.string.battle_claims_kept).takeIf { Refusal.of(state.reason) == Refusal.FOR_NOW },
        ).joinToString("\n"),
        modifier, Tone.BAD, stringResource(R.string.battle_saved_refused_title),
    )
}
