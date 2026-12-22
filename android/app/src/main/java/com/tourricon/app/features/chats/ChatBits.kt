package com.tourricon.app.features.chats

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Landscape
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.tourricon.app.R
import com.tourricon.app.app.Route
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.design.colors
import com.tourricon.app.features.tours.ToursFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** The other side's photo; the team has the app's mountains. */
@Composable
fun ChatAvatar(
    address: String?,
    isTeam: Boolean = false,
    size: Dp = 48.dp,
    icon: ImageVector? = null,
    ground: Color = MaterialTheme.colorScheme.primaryContainer,
) {
    val colors = MaterialTheme.colorScheme
    Box(
        Modifier.size(size).clip(CircleShape).background(if (isTeam) colors.primary else ground),
        Alignment.Center,
    ) {
        Icon(
            icon ?: if (isTeam) Icons.Rounded.Landscape else Icons.Rounded.Person,
            null,
            Modifier.size(size * 0.5f),
            tint = if (isTeam) colors.onPrimary else colors.onPrimaryContainer,
        )
        AppConfig.mediaUrl(address)?.let {
            AsyncImage(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
    }
}

/** A line the app says by itself in the middle of a conversation or a list. */
@Composable
fun ChatNote(text: String, modifier: Modifier = Modifier, tone: Tone = Tone.NEUTRAL, title: String? = null, icon: ImageVector? = null) {
    val (background, ink) = tone.colors()
    Surface(modifier.fillMaxWidth(), shape = RoundedCornerShape(Radius.control), color = background, contentColor = ink) {
        Row(Modifier.padding(Space.m), Arrangement.spacedBy(Space.m)) {
            Icon(
                icon ?: when (tone) {
                    Tone.WARNING -> Icons.Rounded.Shield
                    Tone.BAD -> Icons.Rounded.ErrorOutline
                    else -> Icons.Rounded.Info
                },
                null,
                Modifier.size(20.dp),
            )
            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                if (title != null) Text(title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                Text(text, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@Composable
fun OfflineNote(text: Int, modifier: Modifier = Modifier) =
    ChatNote(stringResource(text), modifier, icon = Icons.Rounded.CloudOff)

/** Where a conversation opens. */
fun ChatKey.route(organizerSide: Boolean): Route = when (kind) {
    ChatKey.Kind.BOOKING -> Route.BookingChat(ref, organizerSide)
    ChatKey.Kind.FRIEND, ChatKey.Kind.TEAM -> Route.Chat(ref)
}

/** Who is on the other side, before and after the conversation is read. */
@Composable
fun chatTitle(key: ChatKey, name: String?): String = when {
    key.kind == ChatKey.Kind.TEAM -> stringResource(R.string.chats_team_name)
    !name.isNullOrBlank() -> name
    key.kind == ChatKey.Kind.BOOKING -> stringResource(R.string.chats_chat_title_booking)
    else -> "@${key.ref}"
}

/** The hour today, «вчера», the weekday of the last days, then the date. */
fun ToursFormat.rowTime(at: Instant, now: Instant, yesterday: String): String {
    val day = at.atZone(ZoneId.systemDefault()).toLocalDate()
    val today = now.atZone(ZoneId.systemDefault()).toLocalDate()
    return when {
        day >= today -> clock(at)
        day == today.minusDays(1) -> yesterday
        day > today.minusDays(7) -> weekday(day)
        day.year == today.year -> shortDay(day)
        else -> numbers(day)
    }
}

@Composable
fun ToursFormat.rowTime(at: Instant, now: Instant): String = rowTime(at, now, stringResource(R.string.chats_time_yesterday))

/** Over the messages of one day: «Сегодня», «Вчера», «5 декабря». */
@Composable
fun ToursFormat.dayTitle(day: LocalDate, today: LocalDate): String = when {
    day == today -> stringResource(R.string.chats_time_today)
    day == today.minusDays(1) -> stringResource(R.string.chats_time_yesterdayTitle)
    day.year == today.year -> dayAndMonth(day)
    else -> long(day)
}
