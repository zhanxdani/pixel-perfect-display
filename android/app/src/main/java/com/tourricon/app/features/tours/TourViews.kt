package com.tourricon.app.features.tours

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Landscape
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.Route
import com.tourricon.app.app.routeBeside
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.Pill
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.design.openBorder
import com.tourricon.app.core.design.sharedPhoto
import com.tourricon.app.core.tell
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlinx.coroutines.launch

/** The stars and what is running out. */
val Amber = Color(0xFFE8960C)

/** The pixels of a photo on a card and on a page. */
const val CARD_PHOTO = 800
const val PAGE_PHOTO = 1200

/**
 * A photo that fills its place: an address or a file. [under] is a smaller
 * copy that is already on the phone, shown until this one has come.
 */
@Composable
fun TourPhoto(photo: Any?, modifier: Modifier = Modifier, under: String? = null) {
    val colors = MaterialTheme.colorScheme
    Box(modifier.background(colors.primaryContainer).clipToBounds(), contentAlignment = Alignment.Center) {
        Icon(Icons.Rounded.Landscape, null, Modifier.size(44.dp), tint = colors.onPrimaryContainer.copy(alpha = 0.35f))
        for (picture in listOfNotNull(under, photo).distinct()) {
            AsyncImage(picture, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
    }
}

/** «★ 4,8 (12)», or «Новый» while there are no reviews. */
@Composable
fun Rating(rating: Double, reviews: Int, format: ToursFormat, modifier: Modifier = Modifier) {
    if (reviews <= 0) return Pill(stringResource(R.string.catalog_newTour), Tone.ACCENT, modifier)
    val label = words(R.string.app_rating_label, "rating" to format.rating(rating), "count" to format.number(reviews))
    Row(
        modifier.clearAndSetSemantics { contentDescription = label },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Icon(Icons.Rounded.Star, null, Modifier.size(18.dp), tint = Amber)
        Text(format.rating(rating), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
        Text(
            "(${format.number(reviews)})",
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** «Иссык-Куль · 3 дня · Групповой». */
@Composable
fun facts(tour: CatalogTour, format: ToursFormat): String = listOfNotNull(
    tour.regionName?.takeIf { it.isNotEmpty() },
    tour.durationHours?.takeIf { it > 0 }?.let(format::duration),
    stringResource(formatName(tour.format)),
).joinToString(" · ")

/** A tour of the catalogue: the cover, the title, where and how long, the price and «Сохранить». */
@Composable
fun TourCard(tour: CatalogTour, format: ToursFormat, modifier: Modifier = Modifier, onOpen: () -> Unit) {
    val rates = LocalGraph.current.tours.rates
    TourCardFrame(photoUrl(tour.photos.firstOrNull(), CARD_PHOTO), tour.slug, tour.id, modifier, onOpen, tour.isPromoted) {
        CardTitle(tour.title, facts(tour, format))
        Row(Modifier.fillMaxWidth().padding(top = Space.xs), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
                    Text(
                        priceText(tour.price, format),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                    if (tour.price > 0) Quiet(stringResource(R.string.catalog_perPersonShort))
                }
                rates.approximate(tour.price, format)?.let { Quiet(it) }
            }
            Rating(tour.rating, tour.reviews, format)
        }
    }
}

@Composable
fun CardTitle(title: String, facts: String) {
    Text(
        title,
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.SemiBold,
        maxLines = 3,
        overflow = TextOverflow.Ellipsis,
    )
    Quiet(facts)
}

/** The words that stand beside the main ones. */
@Composable
fun Quiet(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

/** What every card of a tour is: its photo, which opens into the page, the bookmark and the words under it. */
@Composable
fun TourCardFrame(
    photo: Any?,
    slug: String,
    id: String,
    modifier: Modifier = Modifier,
    onOpen: () -> Unit,
    promoted: Boolean = false,
    words: @Composable () -> Unit,
) {
    val isBeside = (routeBeside() as? Route.Tour)?.slug == slug
    Box(modifier) {
        Surface(
            onOpen, Modifier.fillMaxWidth().semantics { if (isBeside) selected = true },
            shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.surfaceContainerLowest,
            shadowElevation = 1.dp,
            border = openBorder(isBeside),
        ) {
            Column {
                Box {
                    TourPhoto(photo, Modifier.sharedPhoto(photoKey(slug)).fillMaxWidth().aspectRatio(16 / 10f))
                    if (promoted) {
                        Pill(stringResource(R.string.catalog_promoted), Tone.ACCENT, Modifier.padding(Space.m))
                    }
                }
                Column(Modifier.padding(Space.l), verticalArrangement = Arrangement.spacedBy(Space.xs)) { words() }
            }
        }
        SaveButton(id, slug, Modifier.align(Alignment.TopEnd).padding(Space.s))
    }
}

fun photoKey(slug: String) = "tour-$slug"

/** «Сохранить»: keeps the tour on the phone, or takes the copy away. */
@Composable
fun SaveButton(id: String, slug: String, modifier: Modifier = Modifier, copy: SavedCopy? = null) {
    val saved = LocalGraph.current.tours.saved
    val tours by saved.tours.collectAsStateWithLifecycle()
    val isSaved = tours.any { it.copy.page.tour.id == id }
    val language = stringResource(R.string.language)
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val burst = remember { Animatable(1f) }
    val size = remember { Animatable(1f) }
    Box(modifier, contentAlignment = Alignment.Center) {
        PhotoButton(
            onClick = {
                scope.launch {
                    if (!saved.toggle(id, slug, language, copy)) {
                        context.tell(R.string.app_save_failed)
                    } else if (!isSaved) {
                        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                        launch {
                            burst.snapTo(0f)
                            burst.animateTo(1f, tween(520, easing = FastOutSlowInEasing))
                        }
                        size.snapTo(0.6f)
                        size.animateTo(1f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMediumLow))
                    }
                }
            },
            label = stringResource(if (isSaved) R.string.app_save_remove else R.string.app_save_add),
        ) {
            if (id in saved.busy) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            } else {
                Icon(
                    if (isSaved) Icons.Rounded.Bookmark else Icons.Outlined.BookmarkBorder, null,
                    Modifier.graphicsLayer {
                        scaleX = size.value
                        scaleY = size.value
                    },
                    tint = if (isSaved) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                )
            }
        }
        Burst(burst.value)
    }
}

/** The dots that fly out of a bookmark. */
@Composable
private fun Burst(progress: Float) {
    if (progress >= 1f) return
    val colors = listOf(MaterialTheme.colorScheme.primary, Amber)
    Canvas(Modifier.size(48.dp)) {
        repeat(DOTS) { index ->
            val angle = 2 * PI * index / DOTS
            val distance = size.minDimension * (0.35f + 0.4f * progress)
            drawCircle(
                colors[index % colors.size].copy(alpha = 1 - progress),
                radius = 3.dp.toPx() * (1 - progress / 2),
                center = center + Offset((cos(angle) * distance).toFloat(), (sin(angle) * distance).toFloat()),
            )
        }
    }
}

private const val DOTS = 10

/** A round button that stands on a photo. */
@Composable
fun PhotoButton(
    onClick: () -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    Surface(
        onClick, modifier.size(48.dp).padding(2.dp),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerLowest.copy(alpha = 0.92f),
        contentColor = MaterialTheme.colorScheme.onSurface,
    ) {
        Box(Modifier.clearAndSetSemantics { contentDescription = label }, contentAlignment = Alignment.Center) { content() }
    }
}

/** A screen whose request failed: no network, or the server is at fault. */
@Composable
fun FailedState(
    failure: Phase.Failed,
    modifier: Modifier = Modifier,
    more: String? = null,
    onMore: () -> Unit = {},
    onRetry: () -> Unit,
) = ErrorState(
    if (failure.offline) Icons.Rounded.WifiOff else Icons.Rounded.ErrorOutline,
    stringResource(if (failure.offline) R.string.app_offline_title else R.string.app_loadError_title),
    stringResource(if (failure.offline) R.string.app_offline_text else R.string.app_loadError_text),
    modifier,
    action = stringResource(R.string.state_retry),
    onAction = onRetry,
    more = more,
    onMore = onMore,
)
