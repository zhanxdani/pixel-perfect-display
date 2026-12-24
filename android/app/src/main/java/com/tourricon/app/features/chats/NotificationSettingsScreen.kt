package com.tourricon.app.features.chats

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.NotificationAccess
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.Note
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.openNotificationSettings
import com.tourricon.app.core.rememberNotificationAccess
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.words
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * «Уведомления»: whether they come to this phone and what about (docs/push.md,
 * «Договор с приложением»). The switches of the kinds are the account's: the
 * same on every phone of the person.
 */
@Composable
fun NotificationSettingsScreen(onBack: () -> Unit) {
    val push = LocalGraph.current.push
    // The app's own: a switch turned right before leaving is still sent.
    val scope = LocalGraph.current.scope
    val access = rememberNotificationAccess()
    var problem by remember { mutableStateOf<Int?>(null) }
    var note by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(false) }
    val works = access.isAllowed && !push.isOffHere

    /** One thing at a time; [failed] says that it did not work out. */
    fun ask(failed: Int, done: Int? = null, action: suspend () -> Throwable?) {
        if (busy) return
        busy = true
        problem = null
        note = null
        scope.launch {
            val failure = action()
            if (failure == null) note = done else problem = if (failure.isOffline) R.string.chats_error_offline else failed
            busy = false
        }
    }

    LaunchedEffect(Unit) { ask(R.string.chats_settings_unavailable) { push.sync() } }

    Page(stringResource(R.string.chats_settings_title), onBack) { insets ->
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(insets).padding(Space.l),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = ReadableWidth), Arrangement.spacedBy(Space.xl)) {
                Column(Modifier, Arrangement.spacedBy(Space.s)) {
                    SectionHeader(stringResource(R.string.chats_settings_device))
                    AppCard {
                        Column(Modifier.padding(Space.l), Arrangement.spacedBy(Space.m)) {
                            Text(stringResource(R.string.chats_settings_intro), style = MaterialTheme.typography.bodyLarge)
                            when {
                                works -> Works(push, busy, onTest = {
                                    ask(R.string.chats_settings_testFailed, R.string.chats_settings_testSent) { push.test() }
                                }, onTurnOff = {
                                    // Off for this phone at once; the server hears of it when it can.
                                    ask(R.string.chats_settings_saveFailed) {
                                        push.turn(false)
                                        null
                                    }
                                })
                                access.isRefused -> Refused()
                                else -> AppButton(
                                    stringResource(R.string.chats_settings_turnOn),
                                    { turnOn(access, push, scope) },
                                    icon = Icons.Rounded.NotificationsActive,
                                )
                            }
                            note?.let { Note(stringResource(it), tone = Tone.GOOD, icon = Icons.Rounded.NotificationsActive) }
                            problem?.let { Note(stringResource(it), tone = Tone.BAD) }
                        }
                    }
                }
                if (works) {
                    Kinds(push.status, isLoading = busy && push.status == null) { kind, on ->
                        ask(R.string.chats_settings_saveFailed) { push.switch(kind, on) }
                    }
                }
            }
        }
    }
}

@Composable
private fun Works(push: PhonePush, busy: Boolean, onTest: () -> Unit, onTurnOff: () -> Unit) {
    Pill(stringResource(R.string.chats_settings_on), Tone.GOOD)
    val devices = push.status?.devices ?: 0
    if (!push.isInstant) {
        Quiet(stringResource(R.string.push_slow))
    } else if (devices > 0) {
        Quiet(words(R.string.chats_settings_devices, "n" to devices))
    }
    AppButton(stringResource(R.string.chats_settings_test), onTest, kind = ButtonKind.SECONDARY, enabled = !busy)
    TextButton(onTurnOff, Modifier.fillMaxWidth(), enabled = !busy) {
        Text(stringResource(R.string.chats_settings_turnOff), color = MaterialTheme.colorScheme.error)
    }
}

/** The phone asks once or twice; after a no only its own settings can allow. */
@Composable
private fun Refused() {
    val context = LocalContext.current
    Note(stringResource(R.string.chats_settings_denied), tone = Tone.WARNING, icon = Icons.Rounded.NotificationsOff)
    AppButton(stringResource(R.string.chats_settings_openSystem), { context.openNotificationSettings() })
}

/** «О чём сообщать». */
@Composable
private fun Kinds(status: PushStatus?, isLoading: Boolean, onSwitch: (NewsKind, Boolean) -> Unit) {
    Column(Modifier, Arrangement.spacedBy(Space.s)) {
        SectionHeader(stringResource(R.string.chats_settings_kinds))
        if (isLoading) {
            CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally).padding(Space.xl))
            return@Column
        }
        val shown = NewsKind.shown(status)
        val isXpOff = status?.xpMaster == false
        RowGroup(
            shown.map { kind ->
                {
                    val enabled = status != null && !(kind == NewsKind.XP && isXpOff)
                    val on = kind.isOn(status)
                    Row(
                        Modifier.fillMaxWidth().toggleable(on, enabled, Role.Switch) { onSwitch(kind, it) }
                            .heightIn(min = 60.dp).padding(horizontal = Space.l, vertical = Space.m)
                            .alpha(if (enabled) 1f else 0.5f),
                        Arrangement.spacedBy(Space.l),
                        Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(kind.title), style = MaterialTheme.typography.bodyLarge)
                            Quiet(stringResource(kind.text))
                        }
                        Switch(on, onCheckedChange = null, enabled = enabled)
                    }
                }
            },
        )
        if (NewsKind.XP in shown && isXpOff) {
            Quiet(stringResource(R.string.chats_settings_xpMaster), Modifier.padding(horizontal = Space.l))
        }
    }
}

/** On for this phone, and the phone's own question when it is not answered yet; its answer brings a [PhonePush.sync]. */
private fun turnOn(access: NotificationAccess, push: PhonePush, scope: CoroutineScope) {
    access.turnOn()
    if (push.isOffHere) scope.launch { push.turn(true) }
}

/**
 * «Сообщить, когда организатор ответит?»: asked once, after the person did
 * something they wait an answer to, before the phone's own question.
 */
@Composable
fun PushOffer(visible: Boolean) {
    val push = LocalGraph.current.push
    val scope = rememberCoroutineScope()
    // Outside the card: the answer to the phone's question comes when the card is gone.
    val access = rememberNotificationAccess()
    if (!visible || push.wasOffered || (access.isAllowed && !push.isOffHere)) return
    val (background, ink) = MaterialTheme.colorScheme.run { primaryContainer to onPrimaryContainer }
    Surface(shape = MaterialTheme.shapes.large, color = background, contentColor = ink) {
        Column(Modifier.fillMaxWidth().padding(Space.l, Space.l, Space.l, Space.s), Arrangement.spacedBy(Space.xs)) {
            Text(stringResource(R.string.chats_push_offer_title), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.chats_push_offer_text), style = MaterialTheme.typography.bodyMedium)
            Row(Modifier.align(Alignment.End)) {
                TextButton(push::offered) { Text(stringResource(R.string.chats_push_offer_later)) }
                TextButton({
                    push.offered()
                    turnOn(access, push, scope)
                }) { Text(stringResource(R.string.chats_push_offer_enable)) }
            }
        }
    }
}
