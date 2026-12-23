package com.tourricon.app.features.battle

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Terrain
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.Photos
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.openAppSettings
import com.tourricon.app.core.openLocationSettings
import com.tourricon.app.features.tours.rememberFormat
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** A photo made on the camera screen, with what was attached to it. */
class HikeShot(
    /** What is uploaded: at most 2048 pixels long. */
    val jpeg: ByteArray,
    /** The fingerprint of the file as the camera made it. */
    val sha256: String,
    val stamp: HikeStamp,
)

private enum class CameraState { ASKING, READY, DENIED, NONE }

/**
 * «Отметить поход», the first step: the camera, and over it the place, the
 * altitude and the time that go with the photo. The camera and the place are
 * asked for here and nowhere earlier; both stop when the screen is not seen.
 */
@Composable
fun CaptureScreen(onShot: (HikeShot) -> Unit, onClose: () -> Unit) {
    val section = LocalGraph.current.battle
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val camera = remember { section.camera(context) }
    val location = remember { HikeLocation(context.applicationContext, scope, section.now) }
    fun mayShoot() = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    var state by remember { mutableStateOf(CameraState.ASKING) }
    // The phone's question is asked once for a visit, not again after every answer.
    var asked by rememberSaveable { mutableStateOf(false) }
    var answered by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }

    fun begin() {
        location.start(wasAsked = answered)
        if (!mayShoot()) {
            if (answered) state = CameraState.DENIED
            return
        }
        scope.launch { state = if (camera.open(owner)) CameraState.READY else CameraState.NONE }
    }
    val question = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        answered = true
        begin()
    }
    LaunchedEffect(Unit) {
        val missing = listOf(Manifest.permission.CAMERA).filter { !mayShoot() } +
            HikeLocation.PERMISSIONS.filter { !location.isGranted }
        if (missing.isEmpty()) answered = true
        if (missing.isNotEmpty() && !asked) {
            asked = true
            question.launch(missing.toTypedArray())
        }
    }
    // Also the way back from the phone's settings.
    LifecycleStartEffect(Unit) {
        begin()
        onStopOrDispose {
            camera.close()
            location.stop()
        }
    }

    fun shoot() {
        if (busy) return
        scope.launch {
            busy = true
            failed = false
            val fix = location.fresh()
            val at = section.now()
            val original = camera.shoot()
            val ready = original?.let { Photos.prepare(it, LONG_SIDE) }
            if (ready == null) {
                failed = true
            } else {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onShot(
                    HikeShot(
                        ready.bytes,
                        Photos.sha256(original),
                        HikeStamp(at, fix?.lat, fix?.lng, fix?.accuracy?.metres(), fix?.altitude?.metres()),
                    ),
                )
            }
            busy = false
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
        val wide = maxWidth > maxHeight
        if (state == CameraState.READY) {
            val said = stringResource(R.string.battle_capture_preview)
            camera.Finder(Modifier.fillMaxSize().semantics { contentDescription = said })
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = 0.6f), 0.25f to Color.Transparent,
                        0.6f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.7f),
                    ),
                ),
            )
        }
        Column(Modifier.fillMaxSize().safeDrawingPadding().padding(Space.l), Arrangement.spacedBy(Space.m)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s)) {
                IconButton(
                    onClose,
                    colors = IconButtonDefaults.iconButtonColors(containerColor = Glass, contentColor = Color.White),
                ) { Icon(Icons.Rounded.Close, stringResource(R.string.battle_action_cancel)) }
                Text(
                    stringResource(R.string.battle_capture_title), Modifier.weight(1f).semantics { heading() },
                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White,
                )
            }
            when (state) {
                CameraState.ASKING -> Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }

                CameraState.READY -> Box(Modifier.weight(1f).fillMaxWidth()) {
                    Column(
                        Modifier.align(if (wide) Alignment.CenterEnd else Alignment.Center)
                            .widthIn(max = if (wide) 340.dp else 460.dp).fillMaxHeight().fillMaxWidth()
                            .then(if (wide) Modifier.verticalScroll(rememberScrollState()) else Modifier),
                        Arrangement.spacedBy(Space.m), Alignment.CenterHorizontally,
                    ) {
                        Hints()
                        if (!wide) Box(Modifier.weight(1f))
                        Stamp(location, section.now)
                        Problem(if (failed) stringResource(R.string.battle_capture_failed) else null)
                        Shutter(busy, ::shoot)
                        Text(
                            stringResource(R.string.battle_capture_note), style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.85f), textAlign = TextAlign.Center,
                        )
                    }
                }

                CameraState.DENIED -> NoCamera(
                    stringResource(R.string.battle_capture_camera_denied_title), stringResource(R.string.battle_capture_camera_denied_text),
                    stringResource(R.string.battle_action_openSettings), context::openAppSettings, onClose,
                )

                CameraState.NONE -> NoCamera(stringResource(R.string.battle_capture_camera_none), null, null, {}, onClose)
            }
        }
    }
}

/** The longest side of a photo that is sent. */
private const val LONG_SIDE = 2048
private val Glass = Color.Black.copy(alpha = 0.55f)

@Composable
private fun Hints() {
    val online by LocalGraph.current.network.isOnline.collectAsStateWithLifecycle()
    if (!online) {
        Surface(shape = CircleShape, color = Glass, contentColor = Color.White) {
            Row(
                Modifier.padding(horizontal = Space.m, vertical = Space.s),
                Arrangement.spacedBy(Space.s), Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.CloudOff, null, Modifier.size(18.dp))
                Text(stringResource(R.string.battle_capture_offline), style = MaterialTheme.typography.labelLarge)
            }
        }
    }
    Text(
        stringResource(R.string.battle_capture_hint), style = MaterialTheme.typography.titleMedium,
        color = Color.White, textAlign = TextAlign.Center,
    )
}

/** What the photo will carry, read out as one thing; it follows the phone every second. */
@Composable
private fun Stamp(location: HikeLocation, now: () -> Instant) {
    val context = LocalContext.current
    val format = rememberFormat()
    val moment by produceState(now()) {
        while (true) {
            delay(1_000)
            value = now()
        }
    }
    val fix = location.fresh()
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(Radius.control), color = Glass, contentColor = Color.White) {
        Column(Modifier.padding(Space.m).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(Space.s)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.l), verticalArrangement = Arrangement.spacedBy(Space.s)) {
                val place = fix?.let { HikeStamp(moment, it.lat, it.lng).place } ?: stringResource(
                    when (location.access) {
                        HikeLocation.Access.DENIED, HikeLocation.Access.OFF -> R.string.battle_capture_location_none
                        else -> R.string.battle_capture_location_searching
                    },
                )
                StampPart(Icons.Rounded.LocationOn, place)
                StampPart(
                    Icons.Rounded.Terrain,
                    fix?.altitude?.metres()?.let { stringResource(R.string.battle_claim_metres, format.number(it)) }
                        ?: stringResource(R.string.battle_capture_altitude_none),
                )
                StampPart(Icons.Rounded.Schedule, format.clock(moment))
                fix?.accuracy?.metres()?.let { StampPart(Icons.Rounded.MyLocation, stringResource(R.string.battle_capture_accuracy, "$it")) }
            }
            if (location.access == HikeLocation.Access.DENIED || location.access == HikeLocation.Access.OFF) {
                Text(stringResource(R.string.battle_capture_location_denied), style = MaterialTheme.typography.bodySmall)
                TextButton(
                    { if (location.access == HikeLocation.Access.OFF) context.openLocationSettings() else context.openAppSettings() },
                    contentPadding = PaddingValues(),
                ) { Text(stringResource(R.string.battle_action_openSettings)) }
            }
        }
    }
}

@Composable
private fun StampPart(icon: ImageVector, text: String) =
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(icon, null, Modifier.size(18.dp), tint = Gold)
        Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }

@Composable
private fun Shutter(busy: Boolean, onShoot: () -> Unit) {
    val said = stringResource(R.string.battle_capture_shoot)
    Box(
        Modifier.size(88.dp).clip(CircleShape).clickable(!busy, role = Role.Button, onClick = onShoot)
            .semantics { contentDescription = said }.border(4.dp, Color.White, CircleShape).padding(9.dp)
            .background(Color.White, CircleShape),
        contentAlignment = Alignment.Center,
    ) { if (busy) CircularProgressIndicator(Modifier.size(32.dp), color = Color.Black) }
}

@Composable
private fun NoCamera(title: String, text: String?, action: String?, onAction: () -> Unit, onClose: () -> Unit) = Column(
    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Space.l),
    Arrangement.spacedBy(Space.l, Alignment.CenterVertically), Alignment.CenterHorizontally,
) {
    Icon(Icons.Rounded.CameraAlt, null, Modifier.size(48.dp), tint = Gold)
    Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold, color = Color.White, textAlign = TextAlign.Center)
    if (text != null) {
        Text(
            text, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
    Column(Modifier.widthIn(max = 420.dp).heightIn(min = 56.dp), Arrangement.spacedBy(Space.m)) {
        if (action != null) AppButton(action, onAction)
        AppButton(stringResource(R.string.battle_action_cancel), onClose, kind = ButtonKind.SECONDARY)
    }
}
