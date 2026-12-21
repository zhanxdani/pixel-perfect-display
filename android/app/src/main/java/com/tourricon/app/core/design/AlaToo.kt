package com.tourricon.app.core.design

import androidx.compose.foundation.Canvas
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.luminance

/**
 * The Ala-Too ridge over Bishkek: the app's own picture, drawn, so it is sharp
 * at any size and needs no network. By day the sun and snow, in the dark theme
 * the moon and stars.
 */
@Composable
fun AlaToo(modifier: Modifier = Modifier) {
    val night = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val colors = if (night) NIGHT else DAY
    Canvas(modifier) {
        drawRect(Brush.verticalGradient(colors.sky))
        val light = Offset(size.width * 0.78f, size.height * 0.3f)
        val radius = size.height * 0.1f
        drawCircle(
            Brush.radialGradient(listOf(colors.light.copy(alpha = 0.55f), Color.Transparent), light, radius * 3.4f),
            radius * 3.4f,
            light,
        )
        drawCircle(colors.light, radius, light)
        if (night) {
            for ((x, y, r) in STARS) {
                drawCircle(Color.White.copy(alpha = 0.75f), size.height * r, Offset(size.width * x, size.height * y))
            }
        }
        ridge(FAR, 0.34f, colors.far, colors.snow)
        ridge(MIDDLE, 0.52f, colors.middle, null)
        ridge(NEAR, 0.74f, colors.near, null)
    }
}

/** A chain of summits: `points` are x and height from 0 to 1 inside the band that starts at `top`. */
private fun DrawScope.ridge(points: List<Pair<Float, Float>>, top: Float, color: Color, snow: Color?) {
    val band = Size(size.width, size.height * (1 - top))
    fun at(point: Pair<Float, Float>) = Offset(point.first * band.width, size.height - point.second * band.height)
    val body = Path().apply {
        moveTo(0f, size.height)
        for (point in points) at(point).let { lineTo(it.x, it.y) }
        lineTo(size.width, size.height)
        close()
    }
    drawPath(body, color)
    if (snow == null) return
    // Snow lies on every summit: a cap whose lower edge is broken.
    for (i in 1 until points.lastIndex) {
        val (left, peak, right) = Triple(at(points[i - 1]), at(points[i]), at(points[i + 1]))
        if (peak.y >= left.y || peak.y >= right.y) continue
        fun down(to: Offset, part: Float) = Offset(peak.x + (to.x - peak.x) * part, peak.y + (to.y - peak.y) * part)
        val (a, b) = down(left, 0.42f) to down(right, 0.42f)
        val depth = (maxOf(a.y, b.y) - peak.y)
        val cap = Path().apply {
            moveTo(peak.x, peak.y)
            lineTo(b.x, b.y)
            lineTo(peak.x + (b.x - peak.x) * 0.45f, peak.y + depth * 0.72f)
            lineTo(peak.x, peak.y + depth * 1.12f)
            lineTo(peak.x + (a.x - peak.x) * 0.45f, peak.y + depth * 0.7f)
            lineTo(a.x, a.y)
            close()
        }
        drawPath(cap, snow)
    }
}

private class Sky(
    val sky: List<Color>,
    val light: Color,
    val far: Color,
    val middle: Color,
    val near: Color,
    val snow: Color,
)

private val DAY = Sky(
    sky = listOf(Color(0xFF5FB4C4), Color(0xFFBFE3E1), Color(0xFFFBE9CF)),
    light = Color(0xFFFFF1C9),
    far = Color(0xFF5E9BA4),
    middle = Color(0xFF2F7F86),
    near = Color(0xFF0F6E74),
    snow = Color(0xFFFDFDFB),
)

private val NIGHT = Sky(
    sky = listOf(Color(0xFF070D14), Color(0xFF10283A), Color(0xFF1C4A57)),
    light = Color(0xFFEDF3F2),
    far = Color(0xFF2B5B69),
    middle = Color(0xFF17414B),
    near = Color(0xFF0E2B32),
    snow = Color(0xFFC3D9DD),
)

private val FAR = listOf(
    0f to 0.55f, 0.07f to 0.72f, 0.13f to 0.6f, 0.24f to 0.98f, 0.34f to 0.64f, 0.41f to 0.78f, 0.47f to 0.66f,
    0.6f to 1f, 0.71f to 0.62f, 0.8f to 0.8f, 0.87f to 0.64f, 0.95f to 0.86f, 1f to 0.74f,
)
private val MIDDLE = listOf(
    0f to 0.74f, 0.1f to 0.52f, 0.2f to 0.7f, 0.33f to 0.46f, 0.46f to 0.76f, 0.58f to 0.5f, 0.72f to 0.82f,
    0.86f to 0.54f, 1f to 0.7f,
)
private val NEAR = listOf(
    0f to 0.4f, 0.16f to 0.72f, 0.34f to 0.42f, 0.52f to 0.6f, 0.68f to 0.36f, 0.84f to 0.66f, 1f to 0.5f,
)
private val STARS = listOf(
    Triple(0.08f, 0.14f, 0.008f), Triple(0.19f, 0.28f, 0.006f), Triple(0.31f, 0.1f, 0.007f),
    Triple(0.43f, 0.24f, 0.006f), Triple(0.54f, 0.09f, 0.009f), Triple(0.65f, 0.2f, 0.006f),
    Triple(0.9f, 0.12f, 0.007f), Triple(0.95f, 0.34f, 0.006f),
)
