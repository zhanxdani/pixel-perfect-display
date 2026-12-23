package com.tourricon.app.features.passport

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onVisibilityChanged
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import com.tourricon.app.R
import com.tourricon.app.core.design.SeededRandom
import com.tourricon.app.core.design.isMotionAllowed
import com.tourricon.app.features.tours.ToursFormat
import com.tourricon.app.features.tours.words
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The blows of one page or sheet: they land one after another, and the paper
 * jumps under each.
 */
@Stable
internal class StampPress(private val now: () -> Long = System::currentTimeMillis) {
    private var freeAt = 0L
    var blows by mutableIntStateOf(0)
        private set

    /** Milliseconds to wait for one's turn; [after] — not sooner than that. */
    fun turn(after: Long = 0): Long {
        val start = maxOf(now() + after, freeAt)
        freeAt = start + StampTool.DURATION
        return start - now()
    }

    fun landed() {
        blows++
    }
}

/** The page jumps under a blow. */
@Composable
internal fun Modifier.paperJump(press: StampPress): Modifier {
    val jump = remember { Animatable(0f) }
    LaunchedEffect(press.blows) {
        if (press.blows == 0 || !isMotionAllowed) return@LaunchedEffect
        jump.animateTo(
            0f,
            keyframes {
                durationMillis = 300
                7f at 90
                -3f at 190
            },
        )
    }
    return graphicsLayer {
        translationY = jump.value.dp.toPx()
        rotationZ = jump.value * 0.07f
    }
}

/**
 * One stamp on the page. A new one waits as an empty ring until it is in view;
 * then the tool comes down, the phone knocks and the ink splashes. A tap
 * strikes it again.
 */
@Composable
internal fun StampView(
    stamp: PassportStamp,
    format: ToursFormat,
    press: StampPress,
    modifier: Modifier = Modifier,
    isNew: Boolean = false,
    size: Dp = 118.dp,
    /** The first blow comes not sooner than this, for a sheet that is still on its way up. */
    after: Long = 0,
    /** The blow a person feels: the paper jumps. */
    onLanded: () -> Unit = press::landed,
    /** The stamp is on the paper. */
    onStruck: (String) -> Unit = {},
) {
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val struck by rememberUpdatedState(onStruck)
    var inked by remember(stamp.key) { mutableStateOf(!isNew) }
    var isStriking by remember { mutableStateOf(false) }
    val swing = remember { Animatable(1f) }
    val wet = remember { Animatable(0f) }
    val splash = remember { Animatable(1f) }

    fun strike(wait: Long) {
        if (isStriking) return
        isStriking = true
        scope.launch {
            val moves = isMotionAllowed
            if (moves) {
                delay(wait)
                launch {
                    swing.snapTo(0f)
                    swing.animateTo(1f, tween(StampTool.DURATION.toInt(), easing = LinearEasing))
                }
                delay(StampTool.LANDING)
            }
            inked = true
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            struck(stamp.key)
            if (moves) {
                onLanded()
                launch {
                    wet.snapTo(1f)
                    wet.animateTo(0f, tween(700))
                }
                launch {
                    splash.snapTo(0f)
                    splash.animateTo(1f, tween(650, easing = LinearEasing))
                }
                delay(StampTool.DURATION - StampTool.LANDING)
            }
            isStriking = false
        }
    }

    val day = format.long(stamp.firstAt)
    val label = words(
        R.string.passport_stamp_label, "place" to stamp.name, "day" to day, "visits" to format.number(stamp.visits),
    )
    Column(
        modifier
            .fillMaxWidth()
            // The tool swings over the neighbours.
            .zIndex(if (isStriking) 1f else 0f)
            .onVisibilityChanged(minFractionVisible = 0.8f) { seen -> if (seen && !inked) strike(press.turn(after)) }
            .clickable(remember { MutableInteractionSource() }, indication = null, role = Role.Button) { strike(press.turn()) }
            .semantics { contentDescription = label },
        Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(size).clearAndSetSemantics {}, Alignment.Center) {
            if (inked) {
                StampMark(
                    stamp, size,
                    Modifier.graphicsLayer {
                        scaleX = 1 + 0.06f * wet.value
                        scaleY = scaleX
                    },
                )
            } else {
                Canvas(Modifier.size(size)) {
                    drawCircle(
                        PassportPaper.quietInk, this.size.width / 2 - 6.dp.toPx(), alpha = 0.35f,
                        style = Stroke(2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx()))),
                    )
                }
            }
            Splash({ splash.value }, StampMotif.of(stamp.kind).ink, size * 1.5f)
            StampTool({ swing.value }, size)
        }
        Column(Modifier.clearAndSetSemantics {}, horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                stamp.name, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = PassportPaper.ink,
                textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
            Text(day, style = MaterialTheme.typography.labelSmall, color = PassportPaper.quietInk, textAlign = TextAlign.Center)
        }
    }
}

/** Drops of ink that fly from under the stamp. */
@Composable
private fun Splash(progress: () -> Float, ink: Color, size: Dp) = Canvas(Modifier.requiredSize(size)) {
    val t = progress()
    if (t >= 1f) return@Canvas
    val out = 1 - (1 - t) * (1 - t)
    for (drop in DROPS) {
        val far = this.size.width / 2 * (0.62f + (drop.reach - 0.62f) * out)
        val at = center + Offset(cos(drop.angle) * far, sin(drop.angle) * far)
        drawCircle(ink, drop.size.dp.toPx() * (1 - t * 0.7f), at, alpha = (1 - t) * 0.85f)
    }
}

private class Drop(index: Int) {
    private val random = SeededRandom(index * 7919 + 31)
    val angle = ((index + random.next() * 0.6f) / 16 * 2 * PI).toFloat()
    val reach = 0.75f + random.next() * 0.25f
    val size = 1.5f + random.next() * 2.5f
}

private val DROPS = List(16, ::Drop)

/** The wooden stamp that swings in, hits the paper and leaves; [progress] is one swing from 0 to 1. */
@Composable
internal fun StampTool(progress: () -> Float, size: Dp) {
    val height = size * 1.3f
    Canvas(
        Modifier
            .requiredSize(height * 120f / 124f, height)
            // The rubber's edge comes to the middle of the mark.
            .offset(y = -height / 2 + size * 0.12f)
            .graphicsLayer {
                val seconds = progress() * StampTool.DURATION / 1000
                val pose = StampTool.pose(seconds)
                transformOrigin = TransformOrigin(0.5f, 1f)
                translationX = pose.x * size.toPx()
                translationY = pose.y * size.toPx()
                rotationZ = pose.turn
                scaleX = pose.scale
                scaleY = pose.scale * pose.squash
                alpha = pose.alpha
            },
    ) {
        scale(this.size.width / 120f, this.size.height / 124f, Offset.Zero) {
            drawPath(StampTool.HANDLE, Color(0xFFA14A2B))
            drawPath(StampTool.HANDLE_SHADE, Color(0xFF7D3321))
            fun block(x: Float, y: Float, width: Float, height: Float, radius: Float, color: Color) =
                drawRoundRect(color, Offset(x, y), Size(width, height), CornerRadius(radius))
            block(26f, 70f, 68f, 22f, 7f, Color(0xFFD9B56B))
            block(70f, 70f, 24f, 22f, 7f, Color(0xFFBA8F45))
            block(8f, 90f, 104f, 26f, 9f, Color(0xFF5E2617))
            block(12f, 114f, 96f, 9f, 3f, Color(0xFF21303B))
        }
    }
}

internal object StampTool {
    /** One swing, milliseconds. */
    const val DURATION = 1150L

    /** When the rubber touches the paper. */
    const val LANDING = 780L

    class Pose(val x: Float, val y: Float, val turn: Float, val scale: Float, val squash: Float, val alpha: Float)

    private class Key(val at: Float, val value: Float, val easing: Easing = LinearEasing)

    private val Arrive = CubicBezierEasing(0.2f, 0.7f, 0.4f, 1f)

    private fun track(vararg keys: Key): (Float) -> Float = { t ->
        val next = keys.indexOfFirst { it.at >= t }
        when {
            next == 0 -> keys.first().value
            next < 0 -> keys.last().value
            else -> {
                val (from, to) = keys[next - 1] to keys[next]
                from.value + (to.value - from.value) * to.easing.transform((t - from.at) / (to.at - from.at))
            }
        }
    }

    /** It comes, hangs over the paper, falls on it, stays for a moment and leaves. */
    private fun swing(start: Float, over: Float, down: Float, away: Float) = track(
        Key(0f, start), Key(0.57f, over, Arrive), Key(0.78f, down, FastOutLinearInEasing), Key(0.9f, down), Key(1.15f, away, FastOutSlowInEasing),
    )

    private val x = swing(0.75f, 0.12f, 0f, 0.42f)
    private val y = swing(-1.7f, -0.95f, 0f, -1.6f)
    private val turn = swing(16f, 7f, 0f, 10f)
    private val scale = swing(1.25f, 1.18f, 1f, 1.2f)
    private val squash = track(Key(0f, 1f), Key(0.78f, 1f), Key(0.83f, 0.94f), Key(0.9f, 1f))
    private val alpha = track(Key(0f, 0f), Key(0.3f, 1f), Key(0.9f, 1f), Key(1.15f, 0f))

    fun pose(seconds: Float) = Pose(x(seconds), y(seconds), turn(seconds), scale(seconds), squash(seconds), alpha(seconds))

    /** On a 120 × 124 sheet. */
    val HANDLE = PathParser()
        .parsePathString("M44 8L76 8C86 8 90 17 85 25C78 37 77 47 79 72L41 72C43 47 42 37 35 25C30 17 34 8 44 8Z").toPath()
    val HANDLE_SHADE = PathParser().parsePathString("M66 8L76 8C86 8 90 17 85 25C78 37 77 47 79 72L66 72Z").toPath()
}
