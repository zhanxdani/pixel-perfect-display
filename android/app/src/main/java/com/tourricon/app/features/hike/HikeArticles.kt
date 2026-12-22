package com.tourricon.app.features.hike

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.Backpack
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Checkroom
import androidx.compose.material.icons.rounded.HealthAndSafety
import androidx.compose.material.icons.rounded.Lightbulb
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import com.tourricon.app.R
import com.tourricon.app.app.LocalGraph
import com.tourricon.app.app.LocalNavigator
import com.tourricon.app.app.Route
import com.tourricon.app.core.design.AppButton
import com.tourricon.app.core.design.ButtonKind
import com.tourricon.app.core.design.ErrorState
import com.tourricon.app.core.design.LoadingState
import com.tourricon.app.core.design.Page
import com.tourricon.app.core.design.Radius
import com.tourricon.app.core.design.ReadableWidth
import com.tourricon.app.core.design.RowGroup
import com.tourricon.app.core.design.SectionHeader
import com.tourricon.app.core.design.Space
import com.tourricon.app.core.design.Tone
import com.tourricon.app.core.design.colors
import com.tourricon.app.core.openOutside
import com.tourricon.app.features.tours.Quiet
import com.tourricon.app.features.tours.TourPhoto
import com.tourricon.app.features.tours.words

private fun categoryName(category: String): Int = when (category) {
    "clothing" -> R.string.category_clothing
    "gear" -> R.string.category_gear
    "safety" -> R.string.category_safety
    "health" -> R.string.category_health
    "tips" -> R.string.category_tips
    else -> R.string.category_other
}

private fun categoryIcon(category: String): ImageVector = when (category) {
    "clothing" -> Icons.Rounded.Checkroom
    "gear" -> Icons.Rounded.Backpack
    "safety" -> Icons.Rounded.Shield
    "health" -> Icons.Rounded.HealthAndSafety
    "tips" -> Icons.Rounded.Lightbulb
    else -> Icons.AutoMirrored.Rounded.MenuBook
}

/** The articles by their sections, in the site's order. */
@Composable
fun Articles(guides: List<HikeGuide>) = Column(verticalArrangement = Arrangement.spacedBy(Space.l)) {
    for ((name, group) in guides.groupBy { categoryName(it.category) }) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
            SectionHeader(stringResource(name))
            RowGroup(group.map { guide -> { ArticleRow(guide) } })
        }
    }
}

@Composable
private fun ArticleRow(guide: HikeGuide) {
    val navigator = LocalNavigator.current
    val cover = LocalGraph.current.hike.covers[guide.id]
    val shape = RoundedCornerShape(Radius.control)
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button) { navigator.push(Route.Article(guide.id)) }
            .padding(horizontal = Space.l, vertical = Space.m),
        Arrangement.spacedBy(Space.l),
        Alignment.CenterVertically,
    ) {
        if (cover != null) {
            TourPhoto(cover, Modifier.size(56.dp).clip(shape))
        } else {
            Surface(Modifier.size(56.dp), shape, MaterialTheme.colorScheme.primaryContainer) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(categoryIcon(guide.category), null, tint = MaterialTheme.colorScheme.onPrimaryContainer)
                }
            }
        }
        Column(Modifier.weight(1f)) {
            Text(guide.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            guide.summary?.takeIf { it.isNotBlank() }?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** One article, all of it from the phone. */
@Composable
fun ArticleScreen(id: String, onBack: () -> Unit) {
    val hike = LocalGraph.current.hike
    val guides by hike.guides.collectAsStateWithLifecycle()
    val guide = guides?.firstOrNull { it.id == id }
    Page(guide?.let { stringResource(categoryName(it.category)) }.orEmpty(), onBack) { insets ->
        when {
            guide != null -> Box(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(insets),
                contentAlignment = Alignment.TopCenter,
            ) { Article(guide) }
            guides == null -> LoadingState(Modifier.padding(insets))
            else -> ErrorState(
                Icons.AutoMirrored.Rounded.MenuBook,
                stringResource(R.string.article_gone),
                stringResource(R.string.articles_soon_text),
                Modifier.padding(insets),
                action = stringResource(R.string.back),
                onAction = onBack,
            )
        }
    }
}

@Composable
private fun Article(guide: HikeGuide) = Column(
    Modifier.widthIn(max = ReadableWidth).padding(Space.l),
    verticalArrangement = Arrangement.spacedBy(Space.l),
) {
    LocalGraph.current.hike.covers[guide.id]?.let {
        AsyncImage(
            it, null,
            Modifier.fillMaxWidth().aspectRatio(16f / 9).clip(RoundedCornerShape(Radius.card)),
            contentScale = ContentScale.Crop,
        )
    }
    Text(
        guide.title,
        Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineMedium,
        fontWeight = FontWeight.Bold,
    )
    guide.summary?.takeIf { it.isNotBlank() }?.let {
        Text(it, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (guide.lang != stringResource(R.string.language)) Quiet(stringResource(R.string.article_fallback))
    if (guide.category == "safety") Emergency()
    for (block in guide.blocks) Block(block)
    guide.reviewedBy?.takeIf { it.isNotBlank() }?.let { Quiet(words(R.string.article_reviewedBy, "name" to it)) }
}

@Composable
private fun Block(block: HikeBlock) {
    val body = MaterialTheme.typography.bodyLarge
    when (block.type) {
        "heading" -> Text(
            block.text,
            Modifier.padding(top = Space.s).semantics { heading() },
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
        )
        "warning" -> {
            val (background, ink) = Tone.WARNING.colors()
            val said = words(R.string.article_warning, "text" to block.text)
            Surface(shape = RoundedCornerShape(Radius.control), color = background, contentColor = ink) {
                Row(
                    Modifier.fillMaxWidth().padding(Space.l).clearAndSetSemantics { contentDescription = said },
                    Arrangement.spacedBy(Space.m),
                ) {
                    Icon(Icons.Rounded.Warning, null)
                    Text(block.text, style = body, fontWeight = FontWeight.Medium)
                }
            }
        }
        "steps", "list" -> Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
            block.items.forEachIndexed { index, item ->
                Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(Space.m)) {
                    if (block.type == "steps") Step(index + 1) else Text("•", style = body, color = MaterialTheme.colorScheme.primary)
                    Text(item, Modifier.weight(1f), style = body)
                }
            }
        }
        else -> Text(block.text, style = body)
    }
}

@Composable
private fun Step(number: Int) = Surface(
    shape = CircleShape,
    color = MaterialTheme.colorScheme.primaryContainer,
    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
) {
    Box(Modifier.size(28.dp), contentAlignment = Alignment.Center) {
        Text("$number", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
    }
}

/** The number to call in the mountains: it works with no money on the phone. */
@Composable
private fun Emergency() {
    val context = LocalContext.current
    val number = stringResource(R.string.emergency_number)
    val (background, ink) = Tone.BAD.colors()
    Surface(shape = RoundedCornerShape(Radius.card), color = background, contentColor = ink) {
        Column(Modifier.fillMaxWidth().padding(Space.l), Arrangement.spacedBy(Space.m)) {
            Text(
                stringResource(R.string.emergency_title),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
            )
            Text(stringResource(R.string.emergency_text), style = MaterialTheme.typography.bodyMedium)
            AppButton(
                words(R.string.emergency_call, "number" to number),
                { context.openOutside("tel:$number".toUri()) },
                kind = ButtonKind.DANGER,
                icon = Icons.Rounded.Call,
            )
        }
    }
}
