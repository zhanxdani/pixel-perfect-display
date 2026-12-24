package com.tourricon.app.features.profile

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.BusinessCenter
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Contrast
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil3.compose.AsyncImage
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.OrganizerPart
import com.tourricon.app.app.Route
import com.tourricon.app.app.routeBeside
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.design.AlaToo
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.Appearance
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.ListRow
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.Space
import com.tourricon.app.features.updates.UpdateRow
import com.tourricon.app.features.updates.VersionLine
import kotlinx.coroutines.launch

/**
 * The «Профиль» tab: the app's own screen. A guest is offered to sign in; a
 * signed-in person sees who they are and the sections of their cabinet, which
 * for now open as the site's pages.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileRoot() {
    val graph = LocalGraph.current
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val model = viewModel { ProfileModel(graph.backend) }
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    val userId = session?.user?.id
    LaunchedEffect(userId) { model.load(userId) }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            scope.launch {
                refreshing = true
                model.load(userId, force = true)
                refreshing = false
            }
        },
        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(Space.l),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = ReadableWidth), verticalArrangement = Arrangement.spacedBy(Space.xl)) {
                Text(
                    stringResource(R.string.profile_title),
                    Modifier.padding(horizontal = Space.xs).semantics { heading() },
                    style = MaterialTheme.typography.headlineLarge,
                    fontWeight = FontWeight.Bold,
                )
                if (LocalGraph.current.updates.release != null) RowGroup(listOf({ UpdateRow() }))
                when (val own = session) {
                    null -> Guest()
                    else -> Person(own, model)
                }
                VersionLine()
            }
        }
    }
}

@Composable
private fun Guest() {
    val gate = LocalGraph.current.gate
    AppCard {
        AlaToo(Modifier.fillMaxWidth().height(176.dp))
        Column(
            Modifier.padding(Space.xl),
            verticalArrangement = Arrangement.spacedBy(Space.m),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                stringResource(R.string.profile_guest_title),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
            )
            Text(
                stringResource(R.string.profile_guest_text),
                Modifier.padding(bottom = Space.s),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            AppButton(stringResource(R.string.profile_guest_signIn), { gate.signIn() })
        }
    }
    RowGroup(listOf({ AppearanceRow() }))
}

@Composable
private fun Person(session: Session, model: ProfileModel) {
    val navigator = LocalNavigator.current
    Header(session, model.profile) { navigator.open(Route.Web("/account/profile")) }
    Section(R.string.profile_section_travel) {
        RowGroup(
            listOf(
                { Row(R.string.profile_row_passport, Icons.AutoMirrored.Rounded.MenuBook, Route.Passport) },
                { Row(R.string.profile_row_bookings, Icons.Rounded.ConfirmationNumber, Route.MyBookings) },
                { Row(R.string.profile_row_reviews, Icons.Rounded.Star, Route.Web("/account/reviews")) },
                { Row(R.string.profile_row_friends, Icons.Rounded.Group, Route.Web("/account/friends")) },
            ),
        )
    }
    if (model.isOrganizer) {
        Section(R.string.profile_section_business) {
            RowGroup(
                listOf({
                    Row(
                        R.string.profile_row_organizer, Icons.Rounded.BusinessCenter,
                        Route.Organizer(OrganizerPart.Dashboard),
                    )
                }),
            )
        }
    }
    RowGroup(
        listOf(
            { Row(R.string.profile_row_notifications, Icons.Rounded.Notifications, Route.NotificationSettings) },
            { Row(R.string.profile_row_settings, Icons.Rounded.Settings, Route.Web("/account/settings")) },
            { AppearanceRow() },
        ),
    )
    SignOut()
}

@Composable
private fun Section(title: Int, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        SectionHeader(stringResource(title))
        content()
    }
}

@Composable
private fun Row(title: Int, icon: ImageVector, route: Route) {
    val navigator = LocalNavigator.current
    ListRow(stringResource(title), icon, isOpen = routeBeside() == route) { navigator.push(route) }
}

/** The ridge, the person's photo on its edge, and who they are. */
@Composable
private fun Header(session: Session, profile: ProfileSummary?, onClick: () -> Unit) {
    AppCard(Modifier.clip(MaterialTheme.shapes.large).clickable(role = Role.Button, onClick = onClick)) {
        Box {
            // The photo stands on the edge of the picture: half of it is below.
            AlaToo(Modifier.fillMaxWidth().padding(bottom = 40.dp).height(132.dp))
            Avatar(profile?.avatarUrl, Modifier.align(Alignment.BottomStart).padding(start = Space.xl))
        }
        Column(Modifier.padding(start = Space.xl, end = Space.xl, bottom = Space.xl)) {
            Text(
                profile?.displayName ?: stringResource(R.string.profile_noName),
                Modifier.padding(top = Space.m),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
            )
            contact(session, profile)?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** «@name», or the email, but not the service address of a Telegram or WhatsApp account (isServiceEmail on the site). */
private fun contact(session: Session, profile: ProfileSummary?): String? =
    profile?.username?.takeIf { it.isNotBlank() }?.let { "@$it" }
        ?: session.user.email?.takeIf { it.isNotBlank() && !it.endsWith("@users.tourricon.app") }

@Composable
private fun Avatar(address: String?, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Box(
        modifier.size(80.dp).clip(CircleShape).background(colors.primaryContainer)
            .border(4.dp, colors.surfaceContainerLowest, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(Icons.Rounded.Person, null, Modifier.size(40.dp), tint = colors.onPrimaryContainer)
        AppConfig.mediaUrl(address)?.let {
            AsyncImage(it, null, Modifier.fillMaxSize().padding(4.dp).clip(CircleShape), contentScale = ContentScale.Crop)
        }
    }
}

/** «Оформление»: as the phone, light or dark, for guests too. */
@Composable
private fun AppearanceRow() {
    val store = LocalGraph.current.appearance
    var open by remember { mutableStateOf(false) }
    Box {
        ListRow(
            stringResource(R.string.profile_appearance),
            store.current.icon,
            value = stringResource(store.current.title),
            opens = false,
        ) { open = true }
        Box(Modifier.align(Alignment.BottomEnd)) {
            DropdownMenu(open, onDismissRequest = { open = false }) {
                Appearance.entries.forEach { choice ->
                    DropdownMenuItem(
                        text = { Text(stringResource(choice.title)) },
                        leadingIcon = { Icon(choice.icon, null) },
                        trailingIcon = { if (choice == store.current) Icon(Icons.Rounded.Check, null) },
                        onClick = {
                            open = false
                            store.choose(choice)
                        },
                    )
                }
            }
        }
    }
}

private val Appearance.icon: ImageVector
    get() = when (this) {
        Appearance.SYSTEM -> Icons.Rounded.Contrast
        Appearance.LIGHT -> Icons.Rounded.LightMode
        Appearance.DARK -> Icons.Rounded.DarkMode
    }

@Composable
private fun SignOut() {
    val graph = LocalGraph.current
    var asking by remember { mutableStateOf(false) }
    AppButton(stringResource(R.string.profile_signOut), { asking = true }, kind = ButtonKind.DANGER)
    if (!asking) return
    AlertDialog(
        onDismissRequest = { asking = false },
        title = { Text(stringResource(R.string.profile_signOut_question)) },
        confirmButton = {
            TextButton({
                asking = false
                // In the app's scope: the screen changes to the guest's meanwhile.
                graph.scope.launch { graph.sessions.signOut() }
            }) { Text(stringResource(R.string.profile_signOut), color = MaterialTheme.colorScheme.error) }
        },
        dismissButton = {
            TextButton({ asking = false }) { Text(stringResource(R.string.dialog_cancel)) }
        },
    )
}
