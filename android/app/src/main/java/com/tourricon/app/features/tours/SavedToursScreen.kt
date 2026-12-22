package com.tourricon.app.features.tours

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tourricon.app.R
import com.tourricon.app.app.AppTab
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Space

/** «Сохранённые туры»: they open without a network. */
@Composable
fun SavedToursScreen(onBack: () -> Unit) {
    val navigator = LocalNavigator.current
    val tours by LocalGraph.current.tours.saved.tours.collectAsStateWithLifecycle()
    val format = rememberFormat()
    Page(stringResource(R.string.app_saved_title), onBack) { insets ->
        if (tours.isEmpty()) {
            ErrorState(
                Icons.Outlined.BookmarkBorder,
                stringResource(R.string.app_saved_empty_title),
                stringResource(R.string.app_saved_empty_text),
                action = stringResource(R.string.catalog_allTours),
                onAction = { navigator.show(AppTab.TOURS) },
            )
            return@Page
        }
        LazyVerticalGrid(
            GridCells.Adaptive(320.dp),
            contentPadding = insets.plus(Space.l),
            horizontalArrangement = Arrangement.spacedBy(Space.l),
            verticalArrangement = Arrangement.spacedBy(Space.m),
        ) {
            items(tours, key = { it.copy.page.tour.id }) { saved ->
                val page = saved.copy.page
                val tour = page.tour
                TourCardFrame(
                    saved.photos.firstOrNull() ?: photoUrl(page.photos.firstOrNull(), CARD_PHOTO),
                    tour.slug, tour.id, Modifier.animateItem(), { navigator.push(Route.Tour(tour.slug)) },
                ) {
                    CardTitle(
                        tour.title,
                        listOfNotNull(page.regionName, tour.durationHours?.takeIf { it > 0 }?.let(format::duration))
                            .joinToString(" · "),
                    )
                    Text(
                        priceText(tour.price, format),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}

/** The bars' insets and a margin around a list. */
@Composable
fun PaddingValues.plus(margin: Dp): PaddingValues {
    val direction = LocalLayoutDirection.current
    return PaddingValues(
        calculateStartPadding(direction) + margin, calculateTopPadding() + margin,
        calculateEndPadding(direction) + margin, calculateBottomPadding() + margin,
    )
}
