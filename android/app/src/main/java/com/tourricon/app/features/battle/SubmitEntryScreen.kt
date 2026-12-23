package com.tourricon.app.features.battle

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import coil3.compose.AsyncImage
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.Jpeg
import com.tourricon.app.core.Photos
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.isOffline
import com.tourricon.app.core.backend.quietly
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.CheckLine
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.NoticeCard
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.PickField
import com.tourricon.app.core.design.Problem
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.Space
import com.tourricon.app.features.tours.Quiet
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val FormSaver = Saver<EntryForm, String>(
    { BackendJson.encodeToString(EntryForm.serializer(), it) },
    { BackendJson.decodeFromString(EntryForm.serializer(), it) },
)

/**
 * «Подать фото» (the site's /contests/<slug>/submit): a photo from the phone's
 * own camera app — it is the best this phone has — or from the gallery, the
 * name, the story, the place, the Instagram post and the consents. The file goes
 * to the site's bucket, then the database checks every rule again.
 */
@Composable
fun SubmitEntryScreen(contest: ContestCard, onSent: () -> Unit, onClose: () -> Unit) = Arena {
    val graph = LocalGraph.current
    val section = graph.battle
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    val session = graph.sessions.session
    var form by rememberSaveable(stateSaver = FormSaver) { mutableStateOf(EntryForm()) }
    var photo by remember { mutableStateOf<Jpeg?>(null) }
    var help by remember { mutableStateOf(ClaimHelp()) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var done by rememberSaveable { mutableStateOf(false) }
    val minWidth = contest.minPhotoWidth ?: 0
    BackHandler(onBack = onClose)
    LaunchedEffect(Unit) {
        help = section.keptHelp()
        help = section.freshHelp()
    }

    fun use(address: Uri) = scope.launch {
        val ready = withContext(Dispatchers.IO) { context.bytes(address) }
            ?.let { Photos.prepare(it, LONG_SIDE, listOf(90, 80, 65), ContestRules.PHOTO_MAX_BYTES) }
        problem = when {
            ready == null -> resources.getString(R.string.battle_submit_photo_unreadable)
            ready.width < minWidth -> resources.getString(R.string.battle_submit_photo_small, "${ready.width}", "$minWidth")
            else -> null
        }
        photo = ready?.takeIf { problem == null }
    }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { it?.let(::use) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { if (it) use(context.shotAddress()) }
    fun shoot() = try {
        camera.launch(context.shotAddress())
    } catch (_: ActivityNotFoundException) {
        problem = resources.getString(R.string.battle_capture_camera_none)
    }
    // The app has a camera of its own, so the system lets it open another one only with the same permission.
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        if (allowed) shoot() else problem = resources.getString(R.string.battle_capture_camera_denied_title)
    }

    fun send() {
        val ready = photo
        problem = if (ready == null) {
            resources.getString(R.string.battle_submit_photo_required)
        } else {
            when (form.problem(contest)) {
                EntryForm.Problem.TITLE -> resources.getString(R.string.battle_submit_title_required)
                EntryForm.Problem.POST -> resources.getString(R.string.battle_submit_post_invalid)
                EntryForm.Problem.CONSENT -> resources.getString(R.string.battle_submit_consent_required)
                null -> null
            }
        }
        val user = session.value?.user?.id
        if (problem != null || ready == null || user == null || busy) return
        busy = true
        scope.launch {
            val api = section.contestApi
            val path = "${contest.id}/$user/${UUID.randomUUID()}.jpg"
            val refusal = quietly { api.upload(path, ready.bytes) }.exceptionOrNull()
            if (refusal != null) {
                problem = resources.getString(if (refusal.isOffline) R.string.battle_error_offline else R.string.battle_submit_upload_failed)
            } else {
                quietly { api.submit(contest, path, ready.width, ready.height, form) }.fold(
                    {
                        done = true
                        onSent()
                    },
                    {
                        // A file whose entry was not made is taken back, as on the site.
                        quietly { api.remove(path) }
                        problem = context.battleError(it)
                    },
                )
            }
            busy = false
        }
    }

    Page(stringResource(R.string.battle_contest_submit_title), onClose) { insets ->
        Column(
            Modifier.fillMaxSize().padding(insets).imePadding().verticalScroll(rememberScrollState()).padding(Space.l),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = ReadableWidth).fillMaxWidth(), Arrangement.spacedBy(Space.l)) {
                if (done) {
                    NoticeCard(
                        Icons.Rounded.CheckCircle, stringResource(R.string.battle_submit_done_title),
                        stringResource(if (contest.isPremoderated) R.string.battle_submit_done_moderation else R.string.battle_submit_done_text),
                        stringResource(R.string.battle_action_done), onAction = onClose,
                    )
                    return@Column
                }
                ArenaCard {
                    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
                        photo?.let {
                            AsyncImage(
                                it.bytes, stringResource(R.string.battle_submit_photo),
                                Modifier.fillMaxWidth().heightIn(max = 300.dp).clip(RoundedCornerShape(Radius.control)),
                                contentScale = ContentScale.Fit,
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
                            AppButton(
                                stringResource(R.string.battle_submit_camera),
                                { if (context.mayShoot()) shoot() else permission.launch(Manifest.permission.CAMERA) },
                                Modifier.weight(1f), ButtonKind.SECONDARY, Icons.Rounded.CameraAlt,
                            )
                            AppButton(
                                stringResource(R.string.battle_submit_gallery),
                                { gallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                                Modifier.weight(1f), ButtonKind.SECONDARY, Icons.Rounded.PhotoLibrary,
                            )
                        }
                        if (minWidth > 0) Quiet(stringResource(R.string.battle_submit_photo_hint, "$minWidth"))
                    }
                }
                ArenaCard { Fields(form, contest, help.places) { form = it } }
                ArenaCard {
                    CheckLine(stringResource(R.string.battle_submit_acceptRules), form.rules) { form = form.copy(rules = it) }
                    CheckLine(stringResource(R.string.battle_submit_acceptLicense), form.license) { form = form.copy(license = it) }
                    if (contest.needsAdult) {
                        CheckLine(stringResource(R.string.battle_submit_adult), form.adult) { form = form.copy(adult = it) }
                    }
                }
                Problem(problem)
                AppButton(
                    stringResource(R.string.battle_submit_send),
                    {
                        focus.clearFocus()
                        send()
                    },
                    busy = busy,
                )
            }
        }
    }
}

@Composable
private fun Fields(form: EntryForm, contest: ContestCard, places: List<HikePlace>, onChange: (EntryForm) -> Unit) =
    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
        val language = LocalGraph.current.battle.language
        val sentences = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)
        FormField(
            stringResource(R.string.battle_submit_title), form.title, { onChange(form.copy(title = it.take(ContestRules.TITLE_MAX))) },
            keyboard = sentences,
        )
        FormField(
            stringResource(R.string.battle_submit_story), form.story, { onChange(form.copy(story = it.take(ContestRules.STORY_MAX))) },
            lines = 3..8, keyboard = sentences,
        )
        if (places.isNotEmpty()) {
            val none = stringResource(R.string.battle_submit_place_none)
            val sorted = remember(places, language) { listOf<HikePlace?>(null) + places.sortedBy { it.name(language) } }
            PickField(
                stringResource(R.string.battle_submit_place), sorted.firstOrNull { it?.id == form.place }, sorted,
                { it?.name(language) ?: none }, hint = none,
            ) { onChange(form.copy(place = it?.id)) }
        }
        FormField(
            stringResource(R.string.battle_submit_post), form.post, { onChange(form.copy(post = it.take(300))) }, hint = "instagram.com/p/…",
            keyboard = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Uri),
        )
        Quiet(stringResource(if (contest.needsPost) R.string.battle_submit_post_required else R.string.battle_submit_post_optional))
    }

/** Longer than any screen, and still in the memory of a simple phone. */
private const val LONG_SIDE = 4096

private fun Context.mayShoot() = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/** Where the phone's camera puts the shot; the next one takes its place. */
private fun Context.shotAddress(): Uri {
    val file = File(cacheDir, "photos/contest.jpg").apply { parentFile?.mkdirs() }
    return FileProvider.getUriForFile(this, "$packageName.files", file)
}

private fun Context.bytes(address: Uri): ByteArray? = try {
    contentResolver.openInputStream(address)?.use { it.readBytes() }
} catch (_: IOException) {
    null
} catch (_: SecurityException) {
    null
}
