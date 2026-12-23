package com.tourricon.app.core.design

import android.animation.ValueAnimator
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.dp
import kotlin.math.min
import kotlin.math.sin

/** «Убрать анимации» of the phone turns off everything that moves for beauty only. */
val isMotionAllowed: Boolean get() = ValueAnimator.areAnimatorsEnabled()

/**
 * Numbers that look scattered but are the same every time for the same seed
 * (mulberry32): a drawing made with them does not flicker between frames.
 */
class SeededRandom(seed: Int) {
    private var state = seed

    /** 0..<1. */
    fun next(): Float {
        state += 0x6D2B79F5
        var t = (state xor (state ushr 15)) * (state or 1)
        t = (t + (t xor (t ushr 7)) * (t or 61)) xor t
        return ((t xor (t ushr 14)).toUInt().toDouble() / 4_294_967_296.0).toFloat()
    }
}

/** Paper that falls over the whole screen for three seconds, once per change of [trigger]: a new league. */
@Composable
fun Confetti(trigger: Int, colors: List<Color>, modifier: Modifier = Modifier) {
    val clock = remember { Animatable(1f) }
    val pieces = remember { List(PIECES) { ConfettiPiece(it) } }
    LaunchedEffect(trigger) {
        if (trigger == 0 || !isMotionAllowed) return@LaunchedEffect
        clock.snapTo(0f)
        clock.animateTo(1f, tween((DURATION * 1000).toInt(), easing = LinearEasing))
    }
    Canvas(modifier.fillMaxSize()) {
        val elapsed = clock.value * DURATION
        if (elapsed >= DURATION) return@Canvas
        val fade = min(1f, (DURATION - elapsed) / 0.6f)
        for (piece in pieces) {
            val t = elapsed - piece.delay
            if (t <= 0) continue
            val x = piece.x * size.width + sin(t * piece.sway) * 22.dp.toPx()
            val y = -20.dp.toPx() + t * piece.speed * size.height * 0.3f + 60.dp.toPx() * t * t
            if (y > size.height + 20.dp.toPx()) continue
            val paper = Size(piece.width.dp.toPx(), 6.dp.toPx())
            rotate(Math.toDegrees((t * piece.spin).toDouble()).toFloat(), Offset(x, y)) {
                drawRoundRect(
                    colors[piece.index % colors.size],
                    Offset(x - paper.width / 2, y - paper.height / 2),
                    paper,
                    CornerRadius(1.5.dp.toPx()),
                    alpha = fade,
                )
            }
        }
    }
}

private const val PIECES = 70
private const val DURATION = 3.2f

private class ConfettiPiece(val index: Int) {
    private val random = SeededRandom(index * 7919 + 104_729)
    val x = random.next()
    val delay = random.next() * 0.5f
    val speed = 0.7f + random.next() * 0.6f
    val sway = 2 + random.next() * 3
    val spin = (random.next() - 0.5f) * 12
    val width = 6 + random.next() * 6
}
