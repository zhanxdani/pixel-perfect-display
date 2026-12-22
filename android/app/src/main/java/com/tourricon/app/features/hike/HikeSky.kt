package com.tourricon.app.features.hike

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AcUnit
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Grain
import androidx.compose.material.icons.rounded.NightsStay
import androidx.compose.material.icons.rounded.Thunderstorm
import androidx.compose.material.icons.rounded.WbCloudy
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.tourricon.app.R
import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.design.AppCard
import com.tourricon.app.core.design.Space
import com.tourricon.app.features.tours.words
import java.time.Instant
import java.time.format.DateTimeFormatter
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * The sky over Bishkek as it is now: the sun on its way from the sunrise to
 * the sunset, or the moon, worked out on the phone; under it today's weather,
 * once it was heard. [climbs]: the light rises again when this number changes.
 */
@Composable
fun HikeSky(now: Instant, weather: HikeWeather?, climbs: Int, modifier: Modifier = Modifier) {
    val sun = remember(TripRules.today(now)) { SunTimes.of(TripRules.today(now)) }
    val fraction = sun.fraction(now)
    val climb = remember { Animatable(0f) }
    // The phone's «remove animations» makes it stand at once.
    LaunchedEffect(climbs) {
        climb.snapTo(0f)
        climb.animateTo(1f, spring(dampingRatio = 0.72f, stiffness = Spring.StiffnessVeryLow))
    }
    AppCard(modifier) {
        Box(Modifier.fillMaxWidth().height(144.dp)) {
            Canvas(Modifier.matchParentSize()) { sky(fraction, climb.value) }
            Row(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = Space.l, vertical = Space.s),
                Arrangement.SpaceBetween,
            ) {
                Label(stringResource(R.string.sky_sunrise), sun.rise, Alignment.Start)
                Label(stringResource(R.string.sky_sunset), sun.set, Alignment.End)
            }
        }
        if (weather != null) Weather(weather, night = isNight(fraction))
    }
}

@Composable
private fun Label(name: String, moment: Instant, side: Alignment.Horizontal) =
    Column(Modifier.semantics(mergeDescendants = true) {}, horizontalAlignment = side) {
        Text(name, style = MaterialTheme.typography.labelMedium, color = Color.White)
        Text(
            moment.atZone(BISHKEK).format(HOURS),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
            color = Color.White,
        )
    }

@Composable
private fun Weather(weather: HikeWeather, night: Boolean) {
    val said = words(
        R.string.sky_weather,
        "now" to degrees(weather.temp), "high" to degrees(weather.max), "low" to degrees(weather.min),
    )
    // With a large text the credit goes under the degrees.
    FlowRow(
        Modifier.fillMaxWidth().padding(horizontal = Space.l, vertical = Space.m),
        horizontalArrangement = Arrangement.SpaceBetween,
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier.clearAndSetSemantics { contentDescription = said },
            Arrangement.spacedBy(Space.s),
            Alignment.CenterVertically,
        ) {
            Icon(icon(weather.kind, night), null, Modifier.size(24.dp), tint = MaterialTheme.colorScheme.primary)
            Text(degrees(weather.temp), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text(
                "↑ ${degrees(weather.max)}  ↓ ${degrees(weather.min)}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        // The forecast is free on this condition (docs/weather.md).
        Text(
            stringResource(R.string.sky_credit),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

private val HOURS: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/** «+7°», «−3°», «0°»: a real minus, not a hyphen. */
fun degrees(value: Double): String {
    val whole = value.roundToInt()
    return when {
        whole > 0 -> "+$whole°"
        whole < 0 -> "−${-whole}°"
        else -> "0°"
    }
}

private fun icon(kind: String, night: Boolean): ImageVector = when (kind) {
    "clear", "fair" -> if (night) Icons.Rounded.NightsStay else Icons.Rounded.WbSunny
    "partly" -> Icons.Rounded.WbCloudy
    "rain", "sleet" -> Icons.Rounded.Grain
    "snow" -> Icons.Rounded.AcUnit
    "thunder" -> Icons.Rounded.Thunderstorm
    else -> Icons.Rounded.Cloud
}

/** How long the sky stays light before the sunrise and after the sunset, as a part of the day. */
private const val TWILIGHT = 0.04f

private fun isNight(fraction: Float) = fraction < -TWILIGHT || fraction >= 1 + TWILIGHT

private val NIGHT = listOf(Color(0.04f, 0.07f, 0.13f), Color(0.08f, 0.16f, 0.25f))
private val DAWN = listOf(Color(0.24f, 0.30f, 0.52f), Color(0.98f, 0.62f, 0.42f))
private val DAY = listOf(Color(0.16f, 0.55f, 0.78f), Color(0.62f, 0.85f, 0.93f))
private val SUN = Color(1f, 0.84f, 0.4f)
private val MOON = Color(1f, 1f, 1f, 0.92f)

private val RIDGE = listOf(
    0f to 0.7f, 0.08f to 0.35f, 0.16f to 0.6f, 0.27f to 0.1f, 0.38f to 0.55f, 0.47f to 0.3f,
    0.58f to 0.65f, 0.7f to 0.05f, 0.8f to 0.5f, 0.9f to 0.25f, 1f to 0.6f,
)

private fun DrawScope.sky(fraction: Float, climb: Float) {
    val colors = when {
        isNight(fraction) -> NIGHT
        fraction < 0.1f || fraction >= 0.9f -> DAWN
        else -> DAY
    }
    drawRect(Brush.verticalGradient(colors))

    // The way of the sun leaves the corners to the words.
    val side = size.width / 4
    val top = 26.dp.toPx()
    val horizon = size.height - 34.dp.toPx()
    val arc = Path().apply {
        moveTo(side, horizon)
        quadraticTo(size.width / 2, horizon - 2 * (horizon - top), size.width - side, horizon)
    }
    val dash = 4.dp.toPx()
    drawPath(
        arc, Color.White.copy(alpha = 0.35f),
        style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash, dash))),
    )

    // At night the moon stands in the middle of its way; in the twilight the sun is behind the mountains.
    val night = isNight(fraction)
    val place = if (night) 0.5f else fraction.coerceIn(0f, 1f)
    val lift = sin(place * PI.toFloat()) * (horizon - top)
    val light = Offset(
        side + (size.width - 2 * side) * place,
        horizon - lift * climb + (1 - climb) * top,
    )
    val radius = 13.dp.toPx()
    val color = if (night) MOON else SUN
    drawCircle(
        Brush.radialGradient(listOf(color.copy(alpha = 0.5f), Color.Transparent), light, radius * 2.6f), radius * 2.6f, light,
    )
    drawCircle(color, radius, light)

    // The mountains stand in front of the light.
    val height = 56.dp.toPx()
    val ground = size.height
    val ridge = Path().apply {
        moveTo(0f, ground)
        for ((x, y) in RIDGE) lineTo(size.width * x, ground - height + height * y)
        lineTo(size.width, ground)
        close()
    }
    drawPath(ridge, Color.Black.copy(alpha = 0.28f))
}
