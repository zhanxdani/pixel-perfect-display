package com.tourricon.app.core.backend

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.TextObfuscationMode
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.core.design.AlaToo
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.web.WebScreen
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Google's window did not bring an answer for this request. */
private class GoogleFailed : Exception()

/**
 * The sign-in screen: email and password and Google in the app itself;
 * Telegram, WhatsApp, a new account and a forgotten password on the site's
 * pages inside the app. Either way the app and the site's pages end up signed
 * in to the same account (WebBridge), and RootView closes the screen.
 */
@Composable
fun SignInScreen(request: SignInGate.Request, onClose: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var email by rememberSaveable { mutableStateOf("") }
    // Not saved with the screen: a password is not written to the phone.
    val password = remember { TextFieldState() }
    var busy by remember { mutableStateOf(false) }
    var problem by rememberSaveable { mutableStateOf<Int?>(null) }
    /** A page of the site opened over this screen. */
    var page by rememberSaveable { mutableStateOf<String?>(null) }

    fun run(work: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        focus.clearFocus()
        scope.launch {
            try {
                work()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                problem = message(e)
            } finally {
                busy = false
            }
        }
    }

    fun signIn() {
        if (email.isNotBlank() && password.text.isNotEmpty()) run {
            graph.sessions.signIn(email, password.text.toString())
        }
    }

    fun google() = run {
        val question = GoogleSignIn.Request()
        when (val outcome = graph.google.start(question.url)) {
            // The person closed Google's window: nothing to say.
            GoogleSignIn.Outcome.Cancelled -> Unit
            GoogleSignIn.Outcome.Failed -> throw GoogleFailed()
            is GoogleSignIn.Outcome.Returned -> {
                val token = question.idToken(outcome.address) ?: throw GoogleFailed()
                graph.sessions.signInWithGoogle(token, question.nonce)
            }
        }
    }

    BackHandler(onBack = onClose)
    // A surface: the text takes its colour, and a touch between the fields does
    // not reach the screen under this one.
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).navigationBarsPadding(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            AlaToo(
                Modifier.fillMaxWidth().height(196.dp)
                    .clip(RoundedCornerShape(bottomStart = Radius.card, bottomEnd = Radius.card)),
            )
            Column(
                Modifier.widthIn(max = 480.dp).padding(Space.xl),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(Space.m),
            ) {
                Text(
                    stringResource(R.string.auth_title),
                    Modifier.semantics { heading() },
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    stringResource(request.reason ?: R.string.auth_subtitle),
                    Modifier.padding(bottom = Space.s),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
                OutlinedTextField(
                    email,
                    { email = it },
                    // The phone's password manager fills the fields in and offers to save them.
                    Modifier.fillMaxWidth().semantics {
                        contentType = ContentType.Username + ContentType.EmailAddress
                    },
                    label = { Text(stringResource(R.string.auth_email)) },
                    singleLine = true,
                    shape = RoundedCornerShape(Radius.control),
                    keyboardOptions = KeyboardOptions(
                        autoCorrectEnabled = false, keyboardType = KeyboardType.Email, imeAction = ImeAction.Next,
                    ),
                )
                PasswordField(password, onDone = ::signIn)
                problem?.let {
                    Text(
                        stringResource(it),
                        Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
                AppButton(
                    stringResource(R.string.auth_submit), ::signIn, busy = busy,
                    enabled = email.isNotBlank() && password.text.isNotEmpty(),
                )
                TextButton({ page = "/forgot-password" }) { Text(stringResource(R.string.auth_forgot)) }
                Or()
                AppButton(
                    stringResource(R.string.auth_google), ::google, kind = ButtonKind.SECONDARY, enabled = !busy,
                )
                // The site's own sign-in page: Telegram starts at once, WhatsApp is a button on it.
                AppButton(
                    stringResource(R.string.auth_telegram), { page = "/login?telegram=1" },
                    kind = ButtonKind.SECONDARY, enabled = !busy,
                )
                AppButton(
                    stringResource(R.string.auth_whatsapp), { page = "/login" },
                    kind = ButtonKind.SECONDARY, enabled = !busy,
                )
                TextButton({ page = "/register" }) {
                    Text(stringResource(R.string.auth_register), fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Box(Modifier.fillMaxSize().safeDrawingPadding().padding(Space.s), contentAlignment = Alignment.TopEnd) {
            CloseButton(onClose)
        }
        AnimatedVisibility(page != null) {
            page?.let { SitePage(it, onClose = { page = null }) }
        }
    }
}

@Composable
private fun CloseButton(onClose: () -> Unit, modifier: Modifier = Modifier) {
    IconButton(onClose, modifier) {
        Box(
            Modifier.fillMaxSize().padding(Space.xs)
                .background(MaterialTheme.colorScheme.surfaceContainerLowest.copy(alpha = 0.85f), RoundedCornerShape(50)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.Close, stringResource(R.string.web_close))
        }
    }
}

/** A page of the site over the sign-in screen; its web view goes when it is closed. */
@Composable
private fun SitePage(path: String, onClose: () -> Unit) {
    val owner = remember(path) {
        object : ViewModelStoreOwner {
            override val viewModelStore = ViewModelStore()
        }
    }
    DisposableEffect(owner) { onDispose { owner.viewModelStore.clear() } }
    BackHandler(onBack = onClose)
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            CloseButton(onClose)
        }
        CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
            WebScreen(path, onClose = { onClose(); true })
        }
    }
}

@Composable
private fun Or() {
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.m),
    ) {
        HorizontalDivider(Modifier.weight(1f))
        Text(
            stringResource(R.string.auth_or),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        HorizontalDivider(Modifier.weight(1f))
    }
}

@Composable
private fun PasswordField(state: TextFieldState, onDone: () -> Unit) {
    var hidden by remember { mutableStateOf(true) }
    OutlinedSecureTextField(
        state,
        Modifier.fillMaxWidth().semantics { contentType = ContentType.Password },
        label = { Text(stringResource(R.string.auth_password)) },
        shape = RoundedCornerShape(Radius.control),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
        onKeyboardAction = { onDone() },
        textObfuscationMode = if (hidden) TextObfuscationMode.RevealLastTyped else TextObfuscationMode.Visible,
        trailingIcon = {
            IconButton({ hidden = !hidden }) {
                Icon(
                    if (hidden) Icons.Rounded.Visibility else Icons.Rounded.VisibilityOff,
                    stringResource(if (hidden) R.string.password_show else R.string.password_hide),
                )
            }
        },
    )
}

/** What went wrong, in the person's words. */
@StringRes
private fun message(error: Exception): Int = when (error) {
    is IOException -> R.string.auth_error_offline
    is GoogleFailed -> R.string.auth_error_google
    is AuthRejected -> when (error.code) {
        "invalid_credentials", "invalid_grant" -> R.string.auth_error_credentials
        "email_not_confirmed" -> R.string.auth_error_unconfirmed
        else -> R.string.auth_error_generic
    }
    else -> R.string.auth_error_generic
}
