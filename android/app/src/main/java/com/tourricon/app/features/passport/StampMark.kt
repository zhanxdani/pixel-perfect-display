package com.tourricon.app.features.passport

import android.graphics.Paint
import android.graphics.Typeface
import android.text.TextPaint
import android.text.TextUtils
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tourricon.app.core.design.Radius
import java.util.Locale
import kotlin.math.PI

/** The paper of the passport's pages, cream in both themes as real paper is. */
internal object PassportPaper {
    val paper = Color(0xFFF6F0DF)
    val ink = Color(0xFF2A2C28)
    val quietInk = Color(0xFF55584E)
    val accent = Color(0xFF0C5A5F)
}

/** The felt pattern of four horns, 80 × 80, over the whole paper. */
private val ORNAMENT = PathParser().parsePathString(
    listOf(1 to -1, -1 to -1, 1 to 1, -1 to 1).joinToString("") { (x, y) ->
        "M40 40c0 ${17 * y} ${8 * x} ${29 * y} ${21 * x} ${29 * y}s${18 * x} ${-12 * y} ${12 * x} ${-19 * y}s${-12 * x} ${-3 * y} ${-12 * x} ${4 * y}"
    },
).toPath()

/** A page of the passport under its content. */
internal fun Modifier.passportPaper(): Modifier = drawBehind {
    val corner = CornerRadius(Radius.card.toPx())
    val shape = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width, size.height, corner)) }
    drawPath(shape, PassportPaper.paper)
    clipPath(shape) {
        val side = 80.dp.toPx()
        for (column in 0..(size.width / side).toInt()) {
            for (row in 0..(size.height / side).toInt()) {
                translate(column * side, row * side) {
                    scale(side / 80, Offset.Zero) { drawPath(ORNAMENT, PassportPaper.accent, 0.09f, Stroke(1.5f)) }
                }
            }
        }
    }
    drawPath(shape, Color.Black, 0.08f, Stroke(1f))
}

/** The picture and the ink of a stamp, by the kind of the visit: lines on a 160 × 160 sheet. Every ink is at least 4.5:1 on the paper. */
internal enum class StampMotif(val ink: Color, lines: String) {
    PEAK(
        Color(0xFF0F5F73),
        "M36 126L66 76L79 96L90 80L124 126ZM56 93L64 99L70 91L76 97M84 90L90 95L97 90",
    ),
    LAKE(Color(0xFF1D4F93), "M40 104L62 72L78 92L90 78L120 104ZM42 114H118M52 123H108"),
    YURT(
        Color(0xFF8D2436),
        "M46 126V100C56 84 68 76 80 76C92 76 104 84 114 100V126ZM46 102H114M72 126V106H88V126",
    ),
    FOREST(
        Color(0xFF2A6238),
        "M80 62L94 86H86L100 108H60L74 86H66ZM80 108V122" +
            listOf(48, 112).joinToString("") { "M$it 84L${it + 9} 100H${it + 4}L${it + 13} 114H${it - 12}L${it - 3} 100H${it - 8}Z" },
    ),

    /** A saddle between two summits, and the trail over it. */
    PASS(Color(0xFF993921), "M34 126L58 72L82 100L104 68L128 126ZM68 126C62 116 92 116 82 100M50 90L58 96L65 88M97 88L104 93L112 86"),
    TENT(Color(0xFF993921), "M38 126L80 72L122 126ZM80 72L73 63M80 72L87 63M80 94L66 126M80 94L94 126"),
    WINTER(
        Color(0xFF993921),
        "M80 66V130M52.3 82L107.7 114M107.7 82L52.3 114M72 70L80 78L88 70M72 126L80 118L88 126" +
            "M54 92.5L64 89L61.5 79M106 92.5L96 89L98.5 79M54 103.5L64 107L61.5 117M106 103.5L96 107L98.5 117",
    ),
    ;

    val path: Path = PathParser().parsePathString(lines).toPath()

    companion object {
        fun of(kind: String?): StampMotif = when (kind) {
            "peak" -> PEAK
            "lake" -> LAKE
            "multiday" -> FOREST
            "pass" -> PASS
            "tent" -> TENT
            "winter" -> WINTER
            // A tour.
            else -> YURT
        }
    }
}

/** The ink of one stamp: two rings, the name around, the picture and the date. */
@Composable
internal fun StampMark(stamp: PassportStamp, size: Dp, modifier: Modifier = Modifier) {
    val motif = StampMotif.of(stamp.kind)
    val locale = LocalConfiguration.current.locales[0] ?: Locale.ROOT
    val name = remember(stamp.name, locale) { RingName(stamp.name.uppercase(locale), motif.ink) }
    val date = remember(stamp.firstAt) { stampDate(stamp.firstAt) }
    val dates = remember(motif) { stampPaint(13f, motif.ink) }
    Canvas(modifier.size(size)) {
        scale(this.size.width / SHEET, Offset.Zero) {
            rotate(tilt(stamp.key), Offset(MIDDLE, MIDDLE)) {
                drawCircle(motif.ink, MIDDLE - 5, Offset(MIDDLE, MIDDLE), INK, Stroke(4f))
                drawCircle(
                    motif.ink, MIDDLE - 30, Offset(MIDDLE, MIDDLE), INK,
                    Stroke(1.5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(3f, 4f))),
                )
                translate(22.4f, 3f) {
                    scale(0.72f, Offset.Zero) {
                        drawPath(motif.path, motif.ink, INK, Stroke(3.6f, cap = StrokeCap.Round, join = StrokeJoin.Round))
                    }
                }
                drawIntoCanvas {
                    it.nativeCanvas.drawText(date, MIDDLE, MIDDLE + 34.5f, dates)
                    name.draw(it.nativeCanvas)
                }
            }
        }
    }
}

private const val SHEET = 160f
private const val MIDDLE = SHEET / 2
private const val INK = 0.9f

private fun stampPaint(size: Float, ink: Color) =
    TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG or Paint.LINEAR_TEXT_FLAG).apply {
        typeface = Typeface.DEFAULT_BOLD
        textSize = size
        textAlign = Paint.Align.CENTER
        color = ink.copy(alpha = INK).toArgb()
    }

/**
 * The name set around the stamp, its middle at the top. A long one is set
 * smaller, and cut when even that does not fit.
 */
internal class RingName(text: String, ink: Color) {
    private val paint = stampPaint(14f, ink).apply { letterSpacing = 0.08f }
    val shown: String

    init {
        val long = paint.measureText(text)
        if (long > ROOM) paint.textSize *= maxOf(0.65f, ROOM / long)
        // A hair more than the room: rounding must not cut a name that was just made to fit.
        shown = TextUtils.ellipsize(text, paint, ROOM + 0.5f, TextUtils.TruncateAt.END).toString()
    }

    val size: Float get() = paint.textSize

    fun draw(canvas: android.graphics.Canvas) {
        // The baseline runs clockwise from the bottom, so the middle of the line is the top.
        val line = android.graphics.Path().apply {
            addArc(MIDDLE - RADIUS, MIDDLE - RADIUS, MIDDLE + RADIUS, MIDDLE + RADIUS, 90f, 359.9f)
        }
        canvas.drawTextOnPath(shown, line, 0f, 0f, paint)
    }

    private companion object {
        const val RADIUS = 57f

        /** 250 degrees of the ring. */
        const val ROOM = (RADIUS * 250 * PI / 180).toFloat()
    }
}

/** «10.07.26», as a rubber stamp has it. */
internal fun stampDate(iso: String): String {
    val parts = iso.take(10).split("-")
    return if (parts.size == 3) "${parts[2]}.${parts[1]}.${parts[0].takeLast(2)}" else iso
}

/** The same small tilt for the same place every time. */
internal fun tilt(key: String): Float = key.fold(0) { sum, letter -> (sum * 31 + letter.code) and 0xFFFF } % 17 - 8f
