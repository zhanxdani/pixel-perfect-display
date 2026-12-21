package com.tourricon.app.core.web

import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.LoadingState

/** Keeps the web view for as long as its screen is open, on any tab. */
private class WebHolder(val model: WebModel) : ViewModel() {
    override fun onCleared() = model.destroy()
}

/**
 * A page of the site inside the app: the stand-in for every screen that is not
 * written in Kotlin yet (docs/android-native-plan.md).
 *
 *     WebScreen("/account/reviews", onClose = { navigator.close(screen) })
 *
 * The path is the site's, without a language prefix: the page opens in the
 * app's language and keeps its own header. The site draws no tab bar inside
 * the app, and the account is the app's (WebBridge). The page is light in both
 * themes; the strip under the status bar is the app's own background.
 */
@Composable
fun WebScreen(
    path: String,
    modifier: Modifier = Modifier,
    /** Changes when the person taps the tab this screen is the start of. */
    returnSignal: Int = 0,
    /** Closes the screen; false when it is a tab's own. */
    onClose: () -> Boolean = { false },
) {
    Box(
        modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .safeDrawingPadding(),
    ) {
        val context = LocalContext.current.applicationContext
        val graph = LocalGraph.current
        val url = AppConfig.siteUrl(path, AppConfig.language(LocalContext.current))
        val model = viewModel { WebHolder(WebModel(context, url, graph.sessions, graph.google)) }.model
        Page(model, onClose)

        var returned by rememberSaveable { mutableIntStateOf(returnSignal) }
        LaunchedEffect(returnSignal) {
            if (returnSignal != returned) {
                returned = returnSignal
                model.returnToStart()
            }
        }
    }
}

@Composable
private fun Page(model: WebModel, onClose: () -> Boolean) {
    val activity = LocalActivity.current ?: return
    val close by rememberUpdatedState(onClose)
    val picker = rememberLauncherForActivityResult(StartActivityForResult()) {
        model.filesChosen(it.resultCode, it.data)
    }
    DisposableEffect(model, picker) {
        model.onClose = { close() }
        model.filePicker = picker
        onDispose { model.detach() }
    }
    // The phone's «Назад» goes back in the page first, then closes the screen.
    BackHandler(enabled = model.canGoBack && model.phase == WebModel.Phase.READY) { model.goBack() }

    BackHandler(enabled = model.fullscreen != null) { model.closeFullscreen() }

    when (model.phase) {
        WebModel.Phase.OUTDATED -> ErrorState(
            icon = Icons.Rounded.SystemUpdate,
            title = stringResource(R.string.web_outdated_title),
            text = stringResource(R.string.web_outdated_text),
        )
        else -> {
            key(model.generation) {
                AndroidView(
                    factory = { model.attach(activity) ?: android.view.View(activity) },
                    modifier = Modifier.fillMaxSize(),
                )
            }
            when (model.phase) {
                WebModel.Phase.LOADING -> LoadingState(Modifier.background(MaterialTheme.colorScheme.background))
                WebModel.Phase.OFFLINE -> ErrorState(
                    icon = Icons.Rounded.WifiOff,
                    title = stringResource(R.string.offline_title),
                    text = stringResource(R.string.offline_text),
                    action = stringResource(R.string.offline_retry),
                    onAction = model::retry,
                    modifier = Modifier.background(MaterialTheme.colorScheme.background),
                )
                else -> Unit
            }
        }
    }
}
