package com.tourricon.app.features.tours

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import com.tourricon.app.R
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.AppSheet
import com.tourricon.app.core.design.ChoiceChip
import com.tourricon.app.core.design.FormField
import com.tourricon.app.core.design.SheetTitle
import com.tourricon.app.core.design.Space

/** «Фильтры»: every choice is applied at once, the button says how many tours are left. */
@Composable
fun CatalogFilters(model: CatalogModel, format: ToursFormat, onClose: () -> Unit) {
    val search = model.search
    AppSheet(onClose) { slideAway ->
        Row(Modifier.padding(horizontal = Space.xl), verticalAlignment = Alignment.CenterVertically) {
            SheetTitle(stringResource(R.string.catalog_filters), Modifier.weight(1f))
            TextButton({ model.update { it.cleared() } }, enabled = search.filterCount > 0) {
                Text(stringResource(R.string.catalog_resetAll))
            }
        }
        Column(
            Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(horizontal = Space.xl),
        ) {
            if (model.regions.isNotEmpty()) {
                Group(R.string.catalog_where) {
                    model.regions.forEach { region ->
                        ChoiceChip(
                            region.name(model.language), region.id in search.regions,
                            count = model.facets.byRegion[region.id] ?: 0,
                        ) { model.update { it.toggled(region.id) } }
                    }
                }
            }
            Group(R.string.catalog_duration) {
                CatalogDuration.entries.forEach { choice ->
                    val chosen = search.duration == choice
                    ChoiceChip(stringResource(choice.title), chosen) {
                        model.update { it.copy(duration = if (chosen) null else choice) }
                    }
                }
            }
            Title(R.string.catalog_price)
            Row(horizontalArrangement = Arrangement.spacedBy(Space.m)) {
                Price(R.string.catalog_priceFrom, search.priceMin, Modifier.weight(1f)) { price ->
                    model.update { it.copy(priceMin = price) }
                }
                Price(R.string.catalog_priceTo, search.priceMax, Modifier.weight(1f)) { price ->
                    model.update { it.copy(priceMax = price) }
                }
            }
            Group(R.string.catalog_formatAndReviews) {
                listOf(CatalogTour.GROUP, CatalogTour.INDIVIDUAL).forEach { choice ->
                    val chosen = search.format == choice
                    ChoiceChip(stringResource(formatName(choice)), chosen) {
                        model.update { it.copy(format = if (chosen) null else choice) }
                    }
                }
                ChoiceChip(stringResource(R.string.catalog_rating45), search.minRating != null) {
                    model.update { it.copy(minRating = if (it.minRating == null) 4.5 else null) }
                }
                ChoiceChip(stringResource(R.string.catalog_withReviews), search.withReviews) {
                    model.update { it.copy(withReviews = !it.withReviews) }
                }
            }
        }
        AppButton(
            if (model.found.isEmpty()) {
                stringResource(R.string.catalog_nothingFound)
            } else {
                words(R.string.catalog_showTours, "tours" to format.count(model.found.size, CountUnit.TOUR))
            },
            slideAway,
            Modifier.padding(Space.xl),
            enabled = model.found.isNotEmpty(),
        )
    }
}

@Composable
private fun Title(title: Int) = Text(
    stringResource(title),
    Modifier.padding(top = Space.xl, bottom = Space.s).semantics { heading() },
    style = MaterialTheme.typography.titleMedium,
    fontWeight = FontWeight.SemiBold,
)

@Composable
private fun Group(title: Int, chips: @Composable () -> Unit) {
    Title(title)
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Space.s)) { chips() }
}

@Composable
private fun Price(label: Int, value: Int?, modifier: Modifier, onChange: (Int?) -> Unit) = FormField(
    stringResource(label),
    value?.toString().orEmpty(),
    { text -> onChange(text.filter { it.isDigit() }.take(7).toIntOrNull()) },
    modifier,
    keyboard = KeyboardOptions(keyboardType = KeyboardType.Number),
)
