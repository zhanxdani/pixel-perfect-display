package com.tourricon.app.features.battle

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sin

/**
 * How a medal turns: a push from the finger or a tap spins it, friction slows
 * it down, and then it settles with its face to the viewer and sways a little,
 * following the tilt of the phone. Degrees.
 */
class MedalMotion {
    /** Around the vertical axis. */
    var turn = REST_TURN
        private set

    /** Around the horizontal one. */
    var nod = REST_NOD
        private set

    /** Degrees per frame at 60 frames a second. */
    var speed = 0f
    var isHeld = false
    private var clock = 0f

    fun spin() {
        speed = TAP_SPEED
    }

    /** The finger has moved by [dx] dp. */
    fun drag(dx: Float) {
        turn += dx * 0.7f
        speed = (dx * 0.7f).coerceIn(-40f, 40f)
    }

    /** [leanRight] and [leanBack]: how the phone is held, -1…1. */
    fun step(seconds: Float, leanRight: Float = 0f, leanBack: Float = 0f) {
        val dt = seconds.coerceIn(0f, 0.05f)
        clock += dt
        if (!isHeld) {
            turn += speed * dt * 60
            speed *= 0.955f.pow(dt * 60)
            if (abs(speed) < 1.6f) {
                // The nearest turn that shows the face.
                val face = round(turn / 360) * 360
                val home = face + sin(clock * 0.9f) * 14 + leanRight * 35
                turn += (home - turn) * (1 - 0.05f.pow(dt))
            }
        }
        val home = REST_NOD + sin(clock * 0.7f) * 4 + leanBack * 25
        nod += (home - nod) * (1 - 0.15f.pow(dt))
    }

    companion object {
        const val REST_TURN = -16f
        const val REST_NOD = -8f
        private const val TAP_SPEED = 17f

        /** Is the face, and not the back, towards the viewer. */
        fun showsFace(turn: Float, nod: Float) = cos(turn.radians) * cos(nod.radians) > 0
    }
}

val Float.radians: Float get() = (this * PI / 180).toFloat()

/** The lean of the phone while a medal is on the screen. A phone without the sensor stands straight. */
class PhoneTilt {
    var right = 0f
        internal set
    var back = 0f
        internal set
}

@Composable
fun rememberPhoneTilt(): PhoneTilt {
    val context = LocalContext.current
    val tilt = remember { PhoneTilt() }
    LifecycleResumeEffect(tilt) {
        val sensors = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                // The sensor shows the way up; a phone in the hand leans back, about 0.7 there.
                tilt.right = (-event.values[0] / SensorManager.GRAVITY_EARTH).coerceIn(-1f, 1f)
                tilt.back = (0.7f - event.values[1] / SensorManager.GRAVITY_EARTH).coerceIn(-1f, 1f)
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
        }
        sensors.getDefaultSensor(Sensor.TYPE_GRAVITY)?.let { sensors.registerListener(listener, it, SensorManager.SENSOR_DELAY_GAME) }
        onPauseOrDispose { sensors.unregisterListener(listener) }
    }
    return tilt
}

/**
 * Moves a disc [depth] towards the viewer, turns it around the middle of the
 * medal and looks at it from a little more than four sizes away: the nine
 * numbers of a flat matrix with perspective.
 */
fun medalPlace(side: Float, turn: Float, nod: Float, depth: Float, isBack: Boolean = false): FloatArray {
    val (cosT, sinT) = cos(turn.radians) to sin(turn.radians)
    val (cosN, sinN) = cos(nod.radians) to sin(nod.radians)
    // The back is the same disc turned over.
    val m = if (isBack) -1f else 1f
    val d = if (isBack) -depth else depth
    val eye = side * 4.2f
    val c = side / 2
    // Rows of the turned disc, for a point (x, y) counted from its middle.
    val x = floatArrayOf(cosT * m, 0f, d * sinT)
    val y = floatArrayOf(sinT * sinN * m, cosN, -d * cosT * sinN)
    val w = floatArrayOf(sinT * cosN * m / eye, -sinN / eye, 1 - d * cosT * cosN / eye)
    // From the corner to the middle and back.
    fun row(r: FloatArray) = floatArrayOf(r[0], r[1], r[2] - c * r[0] - c * r[1])
    val (rx, ry, rw) = Triple(row(x), row(y), row(w))
    return floatArrayOf(
        rx[0] + c * rw[0], rx[1] + c * rw[1], rx[2] + c * rw[2],
        ry[0] + c * rw[0], ry[1] + c * rw[1], ry[2] + c * rw[2],
        rw[0], rw[1], rw[2],
    )
}
