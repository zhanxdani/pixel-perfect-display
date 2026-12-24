package com.tourricon.app.features.updates

import android.text.format.Formatter
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.tourricon.app.BuildConfig
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.AlaToo
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.launchOutside
import com.tourricon.app.core.tell
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.words
import kotlinx.coroutines.launch

/** «Есть новая версия»: over any screen but the camera and the sign-in. */
@Composable
fun UpdateOffer() {
    val graph = LocalGraph.current
    val updates = graph.updates
    val release = updates.release
    if (!updates.isAsking || release == null || graph.gate.request != null || LocalNavigator.current.top == Route.Checkin) return
    AppSheet(updates::later) { slideAway -> UpdateSheet(updates, release, slideAway) }
}

@Composable
private fun UpdateSheet(updates: Updates, release: Release, onLater: () -> Unit) {
    val context = LocalContext.current
    val fetching = updates.fetching
    val size = { bytes: Long -> Formatter.formatShortFileSize(context, bytes) }
    // The installer opens by itself, once the file is here.
    var pressed by remember { mutableStateOf(false) }
    LaunchedEffect(fetching) {
        if (pressed && fetching is Fetching.Done) {
            pressed = false
            context.launchOutside(updates.installer(fetching.file))
        }
    }
    Column(
        Modifier.verticalScroll(rememberScrollState()).padding(horizontal = Space.l).padding(bottom = Space.l).navigationBarsPadding(),
        Arrangement.spacedBy(Space.l),
    ) {
        AlaToo(Modifier.fillMaxWidth().height(120.dp).clip(MaterialTheme.shapes.large))
        Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
            SheetTitle(stringResource(R.string.update_title))
            Quiet("${release.versionName} · ${size(release.size)}")
        }
        val news = release.notes(stringResource(R.string.language))
        if (news.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
                Text(
                    stringResource(R.string.update_news),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                news.forEach { line ->
                    Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
                        Icon(Icons.Rounded.Check, null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.primary)
                        Text(line, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        }
        if (updates.needsPermission) Quiet(stringResource(R.string.update_permission))
        when (fetching) {
            is Fetching.Going -> Column(Modifier.padding(vertical = Space.s), Arrangement.spacedBy(Space.s)) {
                LinearProgressIndicator({ fetching.part }, Modifier.fillMaxWidth())
                Quiet(
                    words(
                        R.string.update_loading,
                        "done" to size((fetching.part * release.size).toLong()),
                        "all" to size(release.size),
                    ),
                )
            }
            is Fetching.Done -> AppButton(
                stringResource(R.string.update_install), { context.launchOutside(updates.installer(fetching.file)) },
                icon = Icons.Rounded.SystemUpdate,
            )
            is Fetching.Failed, Fetching.No -> {
                if (fetching is Fetching.Failed) {
                    Problem(stringResource(if (fetching.broken) R.string.update_broken else R.string.update_failed))
                }
                AppButton(
                    stringResource(if (fetching is Fetching.Failed) R.string.offline_retry else R.string.update_get),
                    {
                        pressed = true
                        updates.fetch()
                    },
                    icon = Icons.Rounded.SystemUpdate,
                )
            }
        }
        TextButton(onLater, Modifier.fillMaxWidth()) { Text(stringResource(R.string.update_later)) }
    }
}

/** In «Профиль», while a newer version waits. */
@Composable
fun UpdateRow() {
    val updates = LocalGraph.current.updates
    val release = updates.release ?: return
    ListRow(
        stringResource(R.string.update_title), Icons.Rounded.SystemUpdate,
        value = release.versionName, opens = false, onClick = updates::ask,
    )
}

/** Under «Профиль»: which version this is, and a way to ask for a newer one. */
@Composable
fun VersionLine() {
    val updates = LocalGraph.current.updates
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Quiet("Tourricon ${BuildConfig.VERSION_NAME}")
        if (updates.isHere) {
            TextButton(
                {
                    scope.launch {
                        busy = true
                        val answered = updates.check(asked = true)
                        busy = false
                        if (!answered) context.tell(R.string.update_failed) else if (updates.release == null) context.tell(R.string.update_none)
                    }
                },
                enabled = !busy,
            ) { Text(stringResource(R.string.update_check)) }
        }
    }
}
