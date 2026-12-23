package com.tourricon.app.features.battle

import android.graphics.Matrix
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AcUnit
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Backpack
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.ChangeHistory
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Drafts
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.Explore
import androidx.compose.material.icons.rounded.Festival
import androidx.compose.material.icons.rounded.Filter9Plus
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.FormatQuote
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Hiking
import androidx.compose.material.icons.rounded.Landscape
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.MilitaryTech
import androidx.compose.material.icons.rounded.NightsStay
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Tour
import androidx.compose.material.icons.rounded.Water
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onVisibilityChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.tourricon.app.core.design.isMotionAllowed
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin

/** The light, the body and the shadow of a metal. */
enum class Metal(val light: Color, val body: Color, val shade: Color) {
    BRONZE(Color(0xFFF3B98D), Color(0xFFB8703F), Color(0xFF74401F)),
    SILVER(Color(0xFFFBFDFF), Color(0xFFAEBAC2), Color(0xFF66747E)),
    GOLD(Color(0xFFFFF1B8), Color(0xFFDBA93A), Color(0xFF8A5F12)),
    PLATINUM(Color(0xFFEEFCFF), Color(0xFF8FC0C6), Color(0xFF3F7078)),
    DIAMOND(Color(0xFFFFFFFF), Color(0xFF7FC4EE), Color(0xFF2A62A8)),

    /** «Легенда Тянь-Шаня»: garnet with a golden light. */
    LEGEND(Color(0xFFFFE0A8), Color(0xFFC2473A), Color(0xFF5C1622)),
    AMETHYST(Color(0xFFF1E4FF), Color(0xFFA587E0), Color(0xFF51368F)),

    /** Not earned yet: plain stone. */
    STONE(Color(0xFF75838B), Color(0xFF4A565D), Color(0xFF2B343A)),
}

/** The metal and the relief of a medal; without an [icon] it is the mountains under the sun. */
data class MedalStyle(val metal: Metal, val icon: ImageVector? = null) {
    companion object {
        fun league(code: String) = MedalStyle(
            when (code) {
                "silver" -> Metal.SILVER
                "gold" -> Metal.GOLD
                "platinum" -> Metal.PLATINUM
                "diamond" -> Metal.DIAMOND
                "legend" -> Metal.LEGEND
                else -> Metal.BRONZE
            },
        )

        fun achievement(code: String, rarity: String, isEarned: Boolean) = MedalStyle(
            when {
                !isEarned -> Metal.STONE
                rarity == "legendary" -> Metal.GOLD
                rarity == "epic" -> Metal.AMETHYST
                rarity == "rare" -> Metal.SILVER
                else -> Metal.BRONZE
            },
            icon(code),
        )

        /** The codes of xp_achievements; one added later gets the rosette. */
        private fun icon(code: String): ImageVector = when (code) {
            "first_tour" -> Icons.Rounded.Hiking
            "tours_5" -> Icons.Rounded.Backpack
            "tours_20" -> Icons.Rounded.Landscape
            "regions_3" -> Icons.Rounded.Map
            "regions_all" -> Icons.Rounded.Public
            "issyk_kul" -> Icons.Rounded.Water
            "son_kul" -> Icons.Rounded.NightsStay
            "alt_3000" -> Icons.Rounded.Cloud
            "alt_4000" -> Icons.Rounded.ChangeHistory
            "alt_5000" -> Icons.Rounded.Flag
            "lenin_peak" -> Icons.Rounded.AutoAwesome
            "winter" -> Icons.Rounded.AcUnit
            "tent" -> Icons.Rounded.Festival
            "reviewer" -> Icons.Rounded.FormatQuote
            "photographer" -> Icons.Rounded.CameraAlt
            "battle_join" -> Icons.Rounded.Tour
            "champion", "season_champion" -> Icons.Rounded.EmojiEvents
            "group_leader" -> Icons.Rounded.Groups
            "inviter" -> Icons.Rounded.Drafts
            "legend" -> Icons.Rounded.Star
            "pioneer" -> Icons.Rounded.Explore
            "region_winner" -> Icons.Rounded.MilitaryTech
            "season_top10" -> Icons.Rounded.Filter9Plus
            else -> Icons.Rounded.WorkspacePremium
        }
    }
}

/**
 * A medal one can turn: drag it sideways or tap it. The page still scrolls
 * under the finger. Without the phone's animations it stands still and turns
 * only by hand.
 */
@Composable
fun Medal(
    style: MedalStyle,
    modifier: Modifier = Modifier,
    size: Dp = 200.dp,
    /** The second line on the back, under «TOURRICON». */
    back: String = "",
    /** Turns once when it comes into view. */
    spinsIn: Boolean = false,
) {
    val motion = remember { MedalMotion().apply { if (spinsIn && isMotionAllowed) spin() } }
    val tilt = rememberPhoneTilt()
    val density by rememberUpdatedState(LocalDensity.current.density)
    val haptics = LocalHapticFeedback.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var isSeen by remember { mutableStateOf(true) }
    // What draws the next moment: the motion itself is not a state.
    var frame by remember { mutableIntStateOf(0) }
    LaunchedEffect(lifecycle, isSeen) {
        if (!isSeen || !isMotionAllowed) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            var last = 0L
            while (true) {
                withInfiniteAnimationFrameNanos { at ->
                    if (last != 0L) motion.step((at - last) / 1e9f, tilt.right, tilt.back)
                    last = at
                    frame++
                }
            }
        }
    }
    MedalCanvas(
        style, back,
        modifier
            .size(size)
            .onVisibilityChanged(minFractionVisible = 0.2f) { isSeen = it }
            .clip(CircleShape)
            .pointerInput(motion) {
                detectHorizontalDragGestures(
                    onDragStart = {
                        motion.isHeld = true
                        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                    },
                    onDragEnd = {
                        motion.isHeld = false
                        if (!isMotionAllowed) motion.speed = 0f
                    },
                    onDragCancel = { motion.isHeld = false },
                ) { change, dx ->
                    change.consume()
                    motion.drag(dx / density)
                    frame++
                }
            }
            .pointerInput(motion) { detectTapGestures { if (isMotionAllowed) motion.spin() } },
    ) {
        // Read here, so that a frame only draws again.
        frame
        motion.turn to motion.nod
    }
}

/** A medal that stands still: in a list. */
@Composable
fun MedalPicture(style: MedalStyle, size: Dp, modifier: Modifier = Modifier) =
    MedalCanvas(style, "", modifier.size(size)) { MedalMotion.REST_TURN to MedalMotion.REST_NOD }

@Composable
private fun MedalCanvas(style: MedalStyle, back: String, modifier: Modifier, position: () -> Pair<Float, Float>) {
    val picture = style.icon?.let { rememberVectorPainter(it) }
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    var laid by remember(back, density) { mutableStateOf<TextLayoutResult?>(null) }
    Canvas(modifier) {
        val (turn, nod) = position()
        val showsFace = MedalMotion.showsFace(turn, nod)
        val side = size.minDimension
        // The shadow the medal throws on the page.
        drawCircle(
            Brush.radialGradient(
                0.7f to Color.Black.copy(alpha = 0.35f), 1f to Color.Transparent,
                center = center.copy(y = center.y + side * 0.04f), radius = side * 0.54f,
            ),
            side * 0.54f, center.copy(y = center.y + side * 0.04f),
        )
        // Discs one behind another, from the farthest to the nearest, so the edge has a thickness.
        val half = side * 0.036f
        val discs = if (side > 80.dp.toPx()) 9 else 4
        for (index in 0 until discs) {
            val depth = half * (2f * index / (discs - 1) - 1)
            placed(side, turn, nod, if (showsFace) depth else -depth, isBack = false) {
                drawCircle(style.metal.shade)
                if (index % 2 == 0) drawCircle(style.metal.body.copy(alpha = 0.5f), style = Stroke(1.dp.toPx()))
            }
        }
        placed(side, turn, nod, half, isBack = !showsFace) {
            side(style.metal, light = turn + nod, rich = side > 80.dp.toPx()) { color ->
                if (showsFace) relief(picture, color) else {
                    val text = laid ?: measurer.measure(
                        buildAnnotatedString {
                            withStyle(SpanStyle(fontSize = (side * 0.095f).toSp(), fontWeight = FontWeight.Black)) { append("TOURRICON") }
                            if (back.isNotEmpty()) {
                                append("\n")
                                withStyle(SpanStyle(fontSize = (side * 0.08f).toSp(), fontWeight = FontWeight.Bold)) { append(back) }
                            }
                        },
                        TextStyle(textAlign = TextAlign.Center, lineHeight = (side * 0.12f).toSp()),
                        maxLines = 3,
                        constraints = Constraints(maxWidth = (side * 0.72f).toInt()),
                    ).also { laid = it }
                    drawText(text, color, Offset(center.x - text.size.width / 2f, center.y - text.size.height / 2f))
                }
            }
        }
    }
}

/** A side of the medal: brushed metal, a rim and a raised picture. */
private fun DrawScope.side(metal: Metal, light: Float, rich: Boolean, raised: DrawScope.(Color) -> Unit) {
    val side = size.minDimension
    val (bright, body, shade) = Triple(metal.light, metal.body, metal.shade)
    // The light slides over the metal as the medal turns.
    rotate(light * 2.4f) {
        drawCircle(Brush.sweepGradient(listOf(bright, body, shade, body, bright, body, shade, body, bright)))
    }
    fun ring(inset: Float, color: Color, width: Float, effect: PathEffect? = null) =
        drawCircle(color, side / 2 - inset, style = Stroke(width, cap = StrokeCap.Round, pathEffect = effect))
    ring(side * 0.016f, body, side * 0.032f)
    ring(side * 0.036f, shade, max(1f, side * 0.008f))
    if (rich) {
        ring(side * 0.085f, bright.copy(alpha = 0.7f), side * 0.01f, PathEffect.dashPathEffect(floatArrayOf(0.1f, side * 0.041f)))
    }
    val depth = max(1f, side * 0.008f)
    translate(depth, depth * 1.3f) { raised(Color.Black.copy(alpha = 0.42f)) }
    raised(bright)
    // The glint that runs across.
    val shift = sin(light * 0.05f) * side * 0.8f
    val wide = side * 1.8f
    clipPath(Path().apply { addOval(Rect(center, side / 2)) }) {
        val from = Offset(center.x - wide / 2 + shift, center.y - wide * 0.15f)
        drawRect(
            Brush.linearGradient(
                0.42f to Color.White.copy(alpha = 0f), 0.5f to Color.White.copy(alpha = 0.6f), 0.58f to Color.White.copy(alpha = 0f),
                start = from, end = Offset(from.x + wide, from.y + wide * 0.3f),
            ),
        )
    }
}

private fun DrawScope.relief(picture: Painter?, color: Color) {
    val side = size.minDimension
    if (picture != null) {
        val icon = side * 0.46f
        translate(center.x - icon / 2, center.y - icon / 2) {
            with(picture) { draw(Size(icon, icon), colorFilter = ColorFilter.tint(color)) }
        }
        return
    }
    scale(side / 220, Offset.Zero) {
        drawPath(Mountains, color, style = Stroke(220 * 0.018f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

/** The mountains, their snow and the sun, on a 220×220 sheet. */
private val Mountains = Path().apply {
    fun line(vararg points: Pair<Int, Int>, closed: Boolean = false) {
        points.forEachIndexed { i, (x, y) -> if (i == 0) moveTo(x.toFloat(), y.toFloat()) else lineTo(x.toFloat(), y.toFloat()) }
        if (closed) close()
    }
    line(44 to 150, 86 to 82, 104 to 109, 119 to 87, 176 to 150, closed = true)
    line(72 to 105, 84 to 114, 92 to 103, 101 to 112)
    line(112 to 98, 121 to 106, 130 to 99)
    addOval(Rect(131f, 53f, 153f, 75f))
    line(74 to 168, 146 to 168)
    line(88 to 180, 132 to 180)
}

private inline fun DrawScope.placed(
    side: Float, turn: Float, nod: Float, depth: Float, isBack: Boolean, draw: DrawScope.() -> Unit,
) {
    val canvas = drawContext.canvas.nativeCanvas
    canvas.save()
    canvas.concat(Matrix().apply { setValues(medalPlace(side, turn, nod, depth, isBack)) })
    draw()
    canvas.restore()
}
