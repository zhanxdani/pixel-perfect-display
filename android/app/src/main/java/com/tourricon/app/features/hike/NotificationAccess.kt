package com.tourricon.app.features.hike

import android.Manifest
import android.os.Build
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.openNotificationSettings
import kotlinx.coroutines.launch

/** Whether the phone lets the app show notifications, and how to ask for it. */
class NotificationAccess(val isAllowed: Boolean, private val ask: (openSettings: Boolean) -> Unit) {
    /** Asks once more, in passing: the person did something a reminder belongs to. */
    fun offer() {
        if (!isAllowed) ask(false)
    }

    /** The person wants them on: where the phone does not ask any more, its settings open. */
    fun turnOn() {
        if (!isAllowed) ask(true)
    }
}

@Composable
fun rememberNotificationAccess(): NotificationAccess {
    val context = LocalContext.current
    val activity by rememberUpdatedState(LocalActivity.current)
    val hike = LocalGraph.current.hike
    val manager = remember(context) { NotificationManagerCompat.from(context) }
    var allowed by remember { mutableStateOf(manager.areNotificationsEnabled()) }
    var openSettings by remember { mutableStateOf(false) }
    fun look() {
        val now = manager.areNotificationsEnabled()
        if (now != allowed) {
            allowed = now
            hike.scope.launch { hike.showDay() }
        }
    }
    // Back from the phone's settings.
    LifecycleResumeEffect(Unit) {
        look()
        onPauseOrDispose {}
    }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        look()
        val refusedForGood = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && activity?.let {
            !ActivityCompat.shouldShowRequestPermissionRationale(it, Manifest.permission.POST_NOTIFICATIONS)
        } == true
        if (!granted && openSettings && refusedForGood) context.openNotificationSettings()
    }
    return NotificationAccess(allowed) { settings ->
        openSettings = settings
        when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ->
                launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
            // Before Android 13 there is nothing to ask: they were turned off by hand.
            settings -> context.openNotificationSettings()
        }
    }
}
