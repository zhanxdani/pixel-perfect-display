package com.tourricon.app.features.tours

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.rounded.Backpack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.RemoveCircleOutline
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.Terrain
import androidx.compose.material.icons.rounded.Tour
import androidx.compose.material.icons.rounded.Translate
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.design.colors
import com.tourricon.app.core.openOutside
import com.tourricon.app.core.tell

/** Everything the page says under its photos. */
@Composable
fun TourSections(model: TourPageModel, page: TourPage, address: String, onBook: (String?) -> Unit) {
    val format = rememberFormat()
    val tour = page.tour
    TourHead(model, page, format)
    if (model.isSavedCopy) Note(Icons.Rounded.WifiOff, stringResource(R.string.app_saved_offlineNote))
    tour.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyLarge) }
    Facts(tour, format)
    if (page.isGroup && model.departures.departures.isNotEmpty()) Departures(model, format, onBook)
    if (page.days.isNotEmpty()) Programme(page.days)
    Bullets(R.string.tourPage_included, tour.included, Icons.Rounded.CheckCircle, MaterialTheme.colorScheme.primary)
    Bullets(
        R.string.tourPage_notIncluded, tour.notIncluded, Icons.Rounded.RemoveCircleOutline,
        MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Bullets(R.string.tourPage_whatToBring, tour.whatToBring, Icons.Rounded.Backpack, MaterialTheme.colorScheme.primary)
    tour.requirements?.takeIf { it.isNotBlank() }?.let {
        Block(R.string.tourPage_requirements) { Text(it, style = MaterialTheme.typography.bodyLarge) }
    }
    if (!model.isSavedCopy) Reviews(model.reviews, format)
    page.organizer?.takeIf { it.name.isNotEmpty() }?.let { Organizer(model, it, tour, address, format) }
}

/** The title and the line under it. */
@Composable
fun Head(title: String, line: String) = Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    Text(
        title,
        Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineMedium,
        fontWeight = FontWeight.Bold,
    )
    Text(line, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun TourHead(model: TourPageModel, page: TourPage, format: ToursFormat) {
    val tour = page.tour
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        Head(
            tour.title,
            listOfNotNull(page.regionName, tour.durationHours?.takeIf { it > 0 }?.let(format::duration)).joinToString(" · "),
        )
        // The tour's own rating, from its reviews.
        val reviews = model.reviews
        if (reviews.isNotEmpty()) Rating(reviews.map { it.rating }.average(), reviews.size, format)
        translationNote(tour, model.language)?.let { note ->
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Translate, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Quiet(note)
            }
        }
        tour.summary?.takeIf { it.isNotBlank() }?.let {
            Text(it, Modifier.padding(top = Space.xs), style = MaterialTheme.typography.titleMedium)
        }
    }
}

/** «Переведено автоматически», or that the text is still in its own language. */
@Composable
private fun translationNote(tour: TourPage.Tour, language: String): String? {
    if (tour.originalLanguage == language) return null
    if (tour.isTranslated) {
        return if (tour.translationSource == "auto") stringResource(R.string.tourPage_translatedAuto) else null
    }
    val original = languageName(tour.originalLanguage) ?: return null
    return words(R.string.tourPage_originalNote, "lang" to stringResource(original))
}

@Composable
private fun Note(icon: ImageVector, text: String) {
    val (background, ink) = Tone.WARNING.colors()
    Surface(shape = RoundedCornerShape(Radius.control), color = background, contentColor = ink) {
        Row(
            Modifier.fillMaxWidth().padding(Space.l),
            Arrangement.spacedBy(Space.m), Alignment.CenterVertically,
        ) {
            Icon(icon, null)
            Text(text, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun Block(title: Int, content: @Composable () -> Unit) = Column(
    Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.m),
) {
    Text(
        stringResource(title),
        Modifier.semantics { heading() },
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.Bold,
    )
    content()
}

// What the tour is

private class Fact(val icon: ImageVector, val name: Int, val value: String)

@Composable
private fun facts(tour: TourPage.Tour, format: ToursFormat): List<Fact> = buildList {
    tour.durationHours?.takeIf { it > 0 }?.let {
        add(Fact(Icons.Rounded.Schedule, R.string.tourPage_facts_duration, format.duration(it)))
    }
    tour.maxParticipants?.takeIf { it > 0 }?.let { max ->
        val min = tour.minParticipants ?: 0
        val text = if (min in 2..<max) {
            words(R.string.tourPage_facts_groupRange, "min" to min, "max" to max)
        } else {
            words(R.string.tourPage_facts_groupMax, "max" to max)
        }
        add(Fact(Icons.Rounded.Groups, R.string.tourPage_facts_group, text))
    }
    add(Fact(Icons.Rounded.Terrain, R.string.tourPage_facts_difficulty, stringResource(difficultyName(tour.difficulty))))
    add(Fact(Icons.Rounded.Tour, R.string.tourPage_facts_format, stringResource(formatName(tour.format))))
    tour.minAge?.takeIf { it > 0 }?.let {
        add(Fact(Icons.Rounded.Person, R.string.tourPage_facts_age, words(R.string.tourPage_facts_ageFrom, "age" to it)))
    }
    tour.startPoint?.takeIf { it.isNotBlank() }?.let { add(Fact(Icons.Rounded.Place, R.string.tourPage_facts_start, it)) }
    tour.endPoint?.takeIf { it.isNotBlank() }?.let { add(Fact(Icons.Rounded.Flag, R.string.tourPage_facts_end, it)) }
}

/** «Длительность», «Группа», «Сложность», … as tiles, two in a row, or one under another with large text. */
@Composable
private fun Facts(tour: TourPage.Tour, format: ToursFormat) {
    val columns = if (LocalDensity.current.fontScale > 1.3f) 1 else 2
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
        facts(tour, format).chunked(columns).forEach { row ->
            Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(Space.s)) {
                row.forEach { FactTile(it, Modifier.weight(1f).fillMaxHeight()) }
                if (row.size < columns) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun FactTile(fact: Fact, modifier: Modifier) = Surface(
    modifier,
    shape = RoundedCornerShape(Radius.control),
    color = MaterialTheme.colorScheme.surfaceContainerLowest,
) {
    Row(
        Modifier.padding(Space.m).semantics(mergeDescendants = true) {},
        Arrangement.spacedBy(Space.m), Alignment.CenterVertically,
    ) {
        Icon(fact.icon, null, tint = MaterialTheme.colorScheme.primary)
        Column {
            Text(
                stringResource(fact.name),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(fact.value, style = MaterialTheme.typography.titleSmall)
        }
    }
}

@Composable
private fun Programme(days: List<TourPage.Day>) = Block(R.string.tourPage_program) {
    Column {
        days.forEachIndexed { index, day ->
            Row(
                Modifier.height(IntrinsicSize.Min).semantics(mergeDescendants = true) {},
                Arrangement.spacedBy(Space.l),
            ) {
                // The days are threaded on a line, like stops of a route.
                Column(Modifier.width(36.dp).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(
                        Modifier.size(36.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            "${day.number}",
                            Modifier.clearAndSetSemantics {},
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.onPrimaryContainer,
                        )
                    }
                    if (index < days.lastIndex) {
                        Box(Modifier.width(2.dp).weight(1f).background(MaterialTheme.colorScheme.outlineVariant))
                    }
                }
                Column(
                    Modifier.weight(1f).padding(bottom = if (index < days.lastIndex) Space.xl else Space.xs),
                    verticalArrangement = Arrangement.spacedBy(Space.xs),
                ) {
                    Text(
                        words(R.string.tourPage_day, "n" to day.number),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    day.title?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    }
                    day.description?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable
private fun Bullets(title: Int, items: List<String>, icon: ImageVector, tint: Color) {
    if (items.isEmpty()) return
    Block(title) {
        items.forEach { item ->
            Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
                Icon(icon, null, Modifier.size(24.dp), tint = tint)
                Text(item, style = MaterialTheme.typography.bodyLarge)
            }
        }
    }
}

// Dates

/** Departures shown before «Все даты». */
private const val FIRST_DATES = 4

/** From this many seats down the number is highlighted. */
private const val FEW_SEATS = 3

@Composable
private fun Departures(model: TourPageModel, format: ToursFormat, onBook: (String?) -> Unit) {
    val all = model.departures.departures
    var open by rememberSaveable { mutableStateOf(false) }
    val gate = LocalGraph.current.gate
    val context = LocalContext.current
    Block(R.string.booking_departures_title) {
        Column(Modifier.animateContentSize(), verticalArrangement = Arrangement.spacedBy(Space.s)) {
            (if (open) all else all.take(FIRST_DATES)).forEach { departure ->
                Departure(
                    departure, format,
                    action = when {
                        model.isSavedCopy -> null
                        departure.isOpen -> DateAction.BOOK
                        departure.isFull -> DateAction.WAIT
                        else -> null
                    },
                    busy = departure.id in model.waitlistBusy,
                    onBook = { onBook(departure.id) },
                    onWait = { gate.require { model.toggleWaiting(departure, context::tell) } },
                )
            }
        }
        if (all.any { it.waiting }) Quiet(stringResource(R.string.booking_departures_waitlistOn))
        if (all.size > FIRST_DATES) {
            TextButton({ open = !open }) {
                Text(
                    if (open) {
                        stringResource(R.string.booking_departures_less)
                    } else {
                        words(R.string.booking_departures_more, "count" to all.size)
                    },
                )
            }
        }
    }
}

private enum class DateAction { BOOK, WAIT }

/** «осталось 3 места», «Мест нет», «Запись закрыта». */
@Composable
fun seatsText(departure: TourDeparture, format: ToursFormat): String = when {
    departure.isOpen ->
        words(R.string.booking_departures_seatsLeft, "seats" to format.count(departure.seatsLeft, CountUnit.SEAT))
    departure.isFull -> stringResource(R.string.booking_departures_full)
    else -> stringResource(R.string.booking_departures_closed)
}

@Composable
fun seatsColor(departure: TourDeparture): Color =
    if (departure.isOpen && departure.seatsLeft <= FEW_SEATS) {
        Tone.WARNING.colors().second
    } else {
        MaterialTheme.colorScheme.onSurfaceVariant
    }

@Composable
private fun Departure(
    departure: TourDeparture,
    format: ToursFormat,
    action: DateAction?,
    busy: Boolean,
    onBook: () -> Unit,
    onWait: () -> Unit,
) {
    Surface(shape = RoundedCornerShape(Radius.control), color = MaterialTheme.colorScheme.surfaceContainerLowest) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 68.dp).padding(start = Space.l, end = Space.s),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f).padding(vertical = Space.m).semantics(mergeDescendants = true) {}) {
                Text(
                    format.departure(departure.startsOn),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    seatsText(departure, format),
                    style = MaterialTheme.typography.bodyMedium,
                    color = seatsColor(departure),
                )
            }
            when (action) {
                DateAction.BOOK -> TextButton(onBook) { Text(stringResource(R.string.booking_cta)) }
                DateAction.WAIT -> TextButton(onWait, Modifier.weight(1f, fill = false), enabled = !busy) {
                    if (busy) {
                        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    } else {
                        Text(
                            stringResource(
                                if (departure.waiting) R.string.booking_departures_waiting else R.string.booking_departures_waitlist,
                            ),
                        )
                    }
                }
                null -> {}
            }
        }
    }
}

// Reviews

private const val FIRST_REVIEWS = 3

@Composable
private fun Reviews(reviews: List<TourReview>, format: ToursFormat) = Block(R.string.reviews_sectionTitle) {
    var open by rememberSaveable { mutableStateOf(false) }
    if (reviews.isEmpty()) Quiet(stringResource(R.string.reviews_sectionEmpty))
    (if (open) reviews else reviews.take(FIRST_REVIEWS)).forEach { Review(it, format) }
    if (!open && reviews.size > FIRST_REVIEWS) {
        TextButton({ open = true }) { Text(words(R.string.app_reviews_all, "count" to reviews.size)) }
    }
}

@Composable
private fun Review(review: TourReview, format: ToursFormat) = AppCard {
    Column(Modifier.padding(Space.l), verticalArrangement = Arrangement.spacedBy(Space.s)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                review.author?.takeIf { it.isNotBlank() } ?: stringResource(R.string.reviews_anonymous),
                Modifier.weight(1f),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Quiet(format.long(review.createdAt))
        }
        val stars = words(R.string.app_review_stars, "n" to review.rating)
        Row(Modifier.clearAndSetSemantics { contentDescription = stars }) {
            for (star in 1..5) {
                Icon(
                    if (star <= review.rating) Icons.Rounded.Star else Icons.Rounded.StarOutline, null,
                    Modifier.size(18.dp), tint = Amber,
                )
            }
        }
        review.text?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyLarge) }
        languageName(review.language)?.takeIf { review.language != format.language }?.let {
            Quiet(words(R.string.reviews_inLanguage, "lang" to stringResource(it)))
        }
        review.reply?.takeIf { it.isNotBlank() }?.let { reply ->
            Surface(shape = RoundedCornerShape(Radius.control), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                Column(Modifier.fillMaxWidth().padding(Space.m)) {
                    Text(stringResource(R.string.reviews_reply), style = MaterialTheme.typography.labelLarge)
                    Text(reply, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}

// The organizer

@Composable
private fun Organizer(
    model: TourPageModel,
    organizer: TourPage.Organizer,
    tour: TourPage.Tour,
    address: String,
    format: ToursFormat,
) = Block(R.string.tourPage_organizer) {
    val context = LocalContext.current
    val navigator = LocalNavigator.current
    AppCard {
        Column(Modifier.padding(Space.l), verticalArrangement = Arrangement.spacedBy(Space.m)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.m), verticalAlignment = Alignment.CenterVertically) {
                TourPhoto(photoUrl(organizer.logo, 160), Modifier.size(56.dp).clip(CircleShape))
                Column {
                    Text(organizer.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    if (organizer.reviews > 0) Rating(organizer.rating, organizer.reviews, format)
                }
            }
            tour.whatsapp?.takeIf { digits -> digits.any { it.isDigit() } }?.let { number ->
                val message = words(R.string.tourPage_whatsappMessage, "title" to tour.title, "url" to address)
                AppButton(
                    stringResource(R.string.tourPage_whatsapp),
                    {
                        if (!model.isSavedCopy) model.track("whatsapp")
                        context.openOutside(whatsAppUrl(number, message).toUri())
                    },
                    kind = ButtonKind.SECONDARY,
                    icon = Icons.AutoMirrored.Rounded.Chat,
                )
            }
            if (!model.isSavedCopy && organizer.slug.isNotEmpty()) {
                TextButton({ navigator.push(Route.Web("/organizers/${organizer.slug}")) }) {
                    Text(stringResource(R.string.tourPage_organizerLink))
                }
            }
        }
    }
}
