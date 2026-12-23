package com.tourricon.app.features.tours

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.outlined.ThumbUp
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.ThumbUp
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.sharedPhoto
import com.tourricon.app.core.shareText
import com.tourricon.app.core.tell
import kotlinx.coroutines.launch

/**
 * A tour's page: the photos, what the tour is, its dates, the programme, the
 * reviews, the organizer, and at the bottom the price with «Оставить заявку».
 */
@Composable
fun TourPageScreen(slug: String, departure: String?, onBack: () -> Unit) {
    val graph = LocalGraph.current
    val navigator = LocalNavigator.current
    val language = stringResource(R.string.language)
    val model = viewModel(key = "$slug-$language") { TourPageModel(graph.tours, slug, language) }
    val session by graph.sessions.session.collectAsStateWithLifecycle()
    val online by graph.network.isOnline.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    // «Освободилось место» leads to the form at once, and only once.
    var asked by rememberSaveable { mutableStateOf(departure) }
    LaunchedEffect(model.page != null) {
        val wanted = asked.takeIf { model.page != null && !model.isSavedCopy } ?: return@LaunchedEffect
        asked = null
        graph.gate.require(R.string.auth_reason_booking) { model.startBooking(wanted) }
    }
    LaunchedEffect(session?.user?.id, online) {
        model.load(session?.user)
        graph.tours.rates.load(language)
    }

    val page = model.page
    val card = model.card
    when (val phase = model.phase) {
        Phase.Ready -> if (page != null) {
            Loaded(model, page, onBack)
        } else {
            Page("", onBack) {
                ErrorState(
                    Icons.Rounded.Map,
                    stringResource(R.string.app_tour_missing_title),
                    stringResource(R.string.app_tour_missing_text),
                    action = stringResource(R.string.catalog_allTours),
                    onAction = { navigator.show(AppTab.TOURS) },
                )
            }
        }
        is Phase.Failed -> Page("", onBack) {
            FailedState(phase) { scope.launch { model.load(session?.user) } }
        }
        Phase.Loading -> if (card != null) {
            Frame(slug, card.title, listOf(photoUrl(card.photos.firstOrNull(), CARD_PHOTO)), null, onBack) {
                Head(card.title, facts(card, rememberFormat()))
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        } else {
            Page("", onBack) { LoadingState() }
        }
    }
}

@Composable
private fun Loaded(model: TourPageModel, page: TourPage, onBack: () -> Unit) {
    val graph = LocalGraph.current
    val context = LocalContext.current
    val tour = page.tour
    val address = AppConfig.siteUrl("/tours/${tour.slug}", model.language)
    val photos = model.savedPhotos ?: page.photos.map { photoUrl(it, PAGE_PHOTO) }
    val book = { departure: String? ->
        graph.gate.require(R.string.auth_reason_booking) { model.startBooking(departure) }
    }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Frame(
            model.slug, tour.title, photos, photoUrl(model.card?.photos?.firstOrNull(), CARD_PHOTO), onBack,
            Modifier.weight(1f),
            actions = {
                model.like?.takeUnless { model.isSavedCopy }?.let { like ->
                    LikeButton(like) { graph.gate.require { model.toggleLike(context::tell) } }
                }
                SaveButton(tour.id, tour.slug, copy = model.copy)
                PhotoButton({ context.shareText(address, tour.title) }, stringResource(R.string.app_share)) {
                    Icon(Icons.Rounded.Share, null)
                }
            },
        ) { TourSections(model, page, address, book) }
        if (!model.isSavedCopy) PriceBar(tour.price) { book(null) }
    }
    BookingSheet(model)
}

/** The photos, the words that slide over them, and the buttons that stay in place. */
@Composable
private fun Frame(
    slug: String,
    title: String,
    photos: List<Any?>,
    under: String?,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    actions: @Composable () -> Unit = {},
    content: @Composable () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val scroll = rememberScrollState()
    val edge = with(LocalDensity.current) { (PHOTO_HEIGHT - 120.dp).toPx() }
    val past by remember(edge) { derivedStateOf { scroll.value > edge } }
    Box(modifier.fillMaxSize().background(colors.background)) {
        Column(Modifier.verticalScroll(scroll)) {
            // The photo moves slower than the page.
            Gallery(photos, under, Modifier.sharedPhoto(photoKey(slug)).graphicsLayer { translationY = scroll.value * 0.4f })
            Surface(
                Modifier.fillMaxWidth().offset(y = -OVERLAP),
                shape = RoundedCornerShape(topStart = OVERLAP, topEnd = OVERLAP),
                color = colors.background,
            ) {
                Box(Modifier.navigationBarsPadding(), contentAlignment = Alignment.TopCenter) {
                    Column(
                        Modifier.widthIn(max = ReadableWidth + 120.dp).fillMaxWidth().padding(Space.l).padding(top = Space.s),
                        verticalArrangement = Arrangement.spacedBy(Space.xl),
                    ) { content() }
                }
            }
        }
        Row(
            Modifier.fillMaxWidth()
                .background(
                    if (past) {
                        Brush.verticalGradient(listOf(colors.surfaceContainerLowest, colors.surfaceContainerLowest))
                    } else {
                        Brush.verticalGradient(listOf(colors.background.copy(alpha = 0.6f), Color.Transparent))
                    },
                )
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
                .padding(Space.s),
            Arrangement.spacedBy(Space.xs), Alignment.CenterVertically,
        ) {
            PhotoButton(onBack, stringResource(R.string.back)) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, null) }
            Text(
                if (past) title else "",
                Modifier.weight(1f).padding(horizontal = Space.xs).clearAndSetSemantics {},
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            actions()
        }
    }
}

private val PHOTO_HEIGHT = 340.dp
private val OVERLAP = 28.dp

/** The photos of a tour, swiped sideways. */
@Composable
private fun Gallery(photos: List<Any?>, under: String?, modifier: Modifier) {
    val pager = rememberPagerState { photos.size }
    val label = words(R.string.app_gallery_photo, "n" to pager.currentPage + 1, "count" to photos.size)
    Box(modifier.fillMaxWidth().height(PHOTO_HEIGHT)) {
        if (photos.isEmpty()) {
            TourPhoto(under, Modifier.fillMaxSize())
            return@Box
        }
        HorizontalPager(pager, Modifier.fillMaxSize().semantics { contentDescription = label }) { index ->
            TourPhoto(photos[index], Modifier.fillMaxSize(), under.takeIf { index == 0 })
        }
        if (photos.size > 1) {
            Text(
                "${pager.currentPage + 1}/${photos.size}",
                Modifier.align(Alignment.BottomEnd).padding(end = Space.l, bottom = OVERLAP + Space.m)
                    .background(Color.Black.copy(alpha = 0.55f), CircleShape)
                    .padding(horizontal = Space.m, vertical = Space.xs).clearAndSetSemantics {},
                style = MaterialTheme.typography.labelLarge,
                color = Color.White,
            )
        }
    }
}

@Composable
private fun LikeButton(like: TourLike, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val label = stringResource(if (like.liked) R.string.likes_unlike else R.string.likes_like) + ". " +
        words(R.string.likes_count, "n" to like.likes)
    Surface(
        onClick, Modifier.height(48.dp).padding(2.dp),
        shape = CircleShape,
        color = colors.surfaceContainerLowest.copy(alpha = 0.92f),
        contentColor = if (like.liked) colors.primary else colors.onSurface,
    ) {
        Row(
            Modifier.padding(horizontal = Space.m).clearAndSetSemantics { contentDescription = label },
            Arrangement.spacedBy(Space.xs), Alignment.CenterVertically,
        ) {
            Icon(if (like.liked) Icons.Rounded.ThumbUp else Icons.Outlined.ThumbUp, null)
            if (like.likes > 0) Text("${like.likes}", style = MaterialTheme.typography.labelLarge)
        }
    }
}

/** The price and «Оставить заявку»: rises from below once the page is there. */
@Composable
private fun PriceBar(price: Double, onBook: () -> Unit) {
    val format = rememberFormat()
    val shown = remember { MutableTransitionState(false) }.apply { targetState = true }
    AnimatedVisibility(shown, enter = slideInVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { it }) {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerLowest, shadowElevation = 8.dp) {
            // With large text the button goes under the price.
            FlowRow(
                Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = Space.l, vertical = Space.m),
                Arrangement.SpaceBetween, Arrangement.spacedBy(Space.s),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.semantics(mergeDescendants = true) {}) {
                    Text(
                        priceText(price, format),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    val estimate = LocalGraph.current.tours.rates.approximate(price, format)
                    if (estimate != null) Quiet(estimate) else if (price > 0) Quiet(stringResource(R.string.booking_perPerson))
                }
                AppButton(stringResource(R.string.booking_cta), onBook, fullWidth = false)
            }
        }
    }
}
