package com.tourricon.app.features.battle

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.CheckLine
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.NoticeCard
import com.tourricon.app.core.design.PickField
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.features.tours.Quiet
import kotlinx.coroutines.launch

/**
 * «Выход на батл»: the region, the town and what the others see — the site's
 * JoinBattleDialog. The region is changed, and the battle is left, on the
 * site's page.
 */
@Composable
fun JoinBattleSheet(
    /** Null: a guest has just signed in, and the battle was not read for them yet. */
    knownNick: Boolean?,
    onClose: () -> Unit,
    onJoined: () -> Unit,
) = AppSheet(onClose) { slideAway ->
    val api = LocalGraph.current.battle.api
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var hasNick by remember { mutableStateOf(knownNick) }
    var region by rememberSaveable { mutableStateOf<String?>(null) }
    var city by rememberSaveable { mutableStateOf("") }
    var showCity by rememberSaveable { mutableStateOf(false) }
    var showInRanking by rememberSaveable { mutableStateOf(true) }
    var accepts by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    // Without a nick the database refuses: said before the form is filled in.
    LaunchedEffect(Unit) { if (hasNick != true) quietly { api.battle() }.onSuccess { hasNick = it.me?.hasNick } }

    Column(
        Modifier.verticalScroll(rememberScrollState()).padding(horizontal = Space.l).padding(bottom = Space.l).navigationBarsPadding(),
        Arrangement.spacedBy(Space.m),
    ) {
        SheetTitle(stringResource(R.string.battle_join_title))
        if (hasNick == false) {
            NoticeCard(
                Icons.Rounded.Badge, stringResource(R.string.battle_join_nick_title), stringResource(R.string.battle_join_nick_text),
                stringResource(R.string.battle_join_nick_cta),
            ) {
                slideAway()
                navigator.show(AppTab.PROFILE)
            }
            return@Column
        }
        Quiet(stringResource(R.string.battle_join_text))
        PickField(
            stringResource(R.string.battle_join_region), region, BattleRules.REGIONS, { regionTitle(it) },
            hint = stringResource(R.string.battle_claim_region_pick), note = stringResource(R.string.battle_join_region_hint),
        ) { region = it }
        FormField(
            stringResource(R.string.battle_join_city), city, { city = it.take(BattleRules.CITY_MAX) },
            keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        CheckLine(stringResource(R.string.battle_join_showCity), showCity) { showCity = it }
        CheckLine(stringResource(R.string.battle_join_showInRanking), showInRanking) { showInRanking = it }
        Quiet(stringResource(R.string.battle_join_rules))
        CheckLine(stringResource(R.string.battle_join_accept), accepts) { accepts = it }
        Problem(problem)
        AppButton(
            stringResource(R.string.battle_join_cta),
            onClick = {
                val chosen = region ?: return@AppButton
                scope.launch {
                    busy = true
                    problem = null
                    val town = city.trim().ifEmpty { null }
                    quietly { api.join(chosen, town, showCity && town != null, showInRanking) }.fold(
                        {
                            onJoined()
                            slideAway()
                        },
                        { problem = context.battleError(it) },
                    )
                    busy = false
                }
            },
            enabled = region != null && accepts,
            busy = busy,
        )
    }
}
