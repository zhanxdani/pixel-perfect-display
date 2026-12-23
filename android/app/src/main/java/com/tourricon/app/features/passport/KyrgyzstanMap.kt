package com.tourricon.app.features.passport

import android.graphics.Region
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tourricon.app.features.battle.regionTitle
import kotlin.math.hypot
import kotlin.math.max

/** The licence of the outlines (ODbL) asks for it under every drawing of them. */
const val MAP_ATTRIBUTION = "© OpenStreetMap contributors, ODbL"

/** A city on the map, in map units. */
internal class MapCircle(val x: Float, val y: Float, val radius: Float)

/** One region of the battle: an oblast's outline or a city's circle, in map units (1000 × 502). */
internal class MapRegion(
    val code: String,
    val labelX: Float,
    val labelY: Float,
    outline: String? = null,
    val circle: MapCircle? = null,
) {
    val path: Path? = outline?.let { PathParser().parsePathString(it).toPath() }

    /** The same shape for the finger. */
    private val area = path?.let { shape ->
        val whole = Region(0, 0, KyrgyzstanMapData.WIDTH.toInt(), KyrgyzstanMapData.HEIGHT.toInt())
        Region().apply { setPath(shape.asAndroidPath(), whole) }
    }

    fun contains(x: Float, y: Float): Boolean = area?.contains(x.toInt(), y.toInt()) == true
}

/** Which region is under a finger; the cities lie over their oblasts, and a finger is wider than they are. */
internal fun regionAt(x: Float, y: Float, reach: Float): String? {
    val regions = KyrgyzstanMapData.regions
    val city = regions.filter { it.circle != null }.minByOrNull { hypot(it.circle!!.x - x, it.circle.y - y) }
    if (city?.circle != null && hypot(city.circle.x - x, city.circle.y - y) <= reach) return city.code
    return regions.firstOrNull { it.contains(x, y) }?.code
}

/** Kyrgyzstan by the regions of the battle: the oblasts, the two cities over them and the credit of the outlines. */
@Composable
fun KyrgyzstanMap(
    fill: (String) -> Color,
    modifier: Modifier = Modifier,
    /** One's own region in the season: a thicker edge. */
    outlined: String? = null,
    chosen: String? = null,
    onTap: (String) -> Unit,
) = Column(modifier, Arrangement.spacedBy(4.dp), Alignment.End) {
    val edge = MaterialTheme.colorScheme.onSurface
    val quiet = edge.copy(alpha = 0.25f)
    // Oblasts first, the circles of the cities on top of them.
    val regions = KyrgyzstanMapData.regions.sortedBy { it.circle != null }
    val fills = regions.map { animateColorAsState(fill(it.code), MaterialTheme.motionScheme.slowEffectsSpec(), "region") }
    val tapped by rememberUpdatedState(onTap)
    BoxWithConstraints(Modifier.fillMaxWidth().aspectRatio(KyrgyzstanMapData.WIDTH / KyrgyzstanMapData.HEIGHT)) {
        val unit = maxWidth / KyrgyzstanMapData.WIDTH
        Canvas(
            Modifier.matchParentSize().pointerInput(Unit) {
                val scale = size.width / KyrgyzstanMapData.WIDTH
                detectTapGestures { at -> regionAt(at.x / scale, at.y / scale, FINGER.toPx() / scale)?.let { tapped(it) } }
            },
        ) {
            regions.forEachIndexed { index, region -> region(region, fills[index].value, quiet, 0.8.dp) }
            // Over the neighbours' edges.
            for (region in regions) when (region.code) {
                chosen -> region(region, null, edge, 2.5.dp)
                outlined -> region(region, null, edge, 2.dp)
            }
        }
        // What TalkBack finds: a button in the middle of each region.
        for (region in regions) {
            val name = regionTitle(region.code)
            Box(
                Modifier
                    .offset(unit * (region.circle?.x ?: region.labelX) - 24.dp, unit * (region.circle?.y ?: region.labelY) - 24.dp)
                    .size(48.dp)
                    .semantics {
                        contentDescription = name
                        role = Role.Button
                        selected = region.code == chosen
                        onClick {
                            onTap(region.code)
                            true
                        }
                    },
            )
        }
    }
    Text(MAP_ATTRIBUTION, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

private val FINGER = 18.dp

/** [fill] null: only the edge. */
private fun DrawScope.region(region: MapRegion, fill: Color?, edge: Color, width: Dp) {
    val scale = size.width / KyrgyzstanMapData.WIDTH
    region.circle?.let { circle ->
        val center = Offset(circle.x, circle.y) * scale
        // A city is seen however small the map is drawn.
        val radius = max(circle.radius * scale * 0.55f, 9.dp.toPx())
        if (fill != null) drawCircle(fill, radius, center)
        drawCircle(edge, radius, center, style = Stroke(width.toPx()))
    }
    region.path?.let { path ->
        scale(scale, Offset.Zero) {
            if (fill != null) drawPath(path, fill, style = Fill)
            drawPath(path, edge, style = Stroke(width.toPx() / scale, join = StrokeJoin.Round))
        }
    }
}
