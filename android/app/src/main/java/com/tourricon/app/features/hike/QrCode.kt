package com.tourricon.app.features.hike

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder

/** A QR code as squares: [isDark] by column and row. */
class QrCode(text: String) {
    // M: it is read with a scratch over it or a finger on its corner.
    private val matrix = Encoder.encode(text, ErrorCorrectionLevel.M).matrix
    val size: Int = matrix.width

    fun isDark(x: Int, y: Int): Boolean = matrix[x, y].toInt() == 1
}

/** [text] as a code, always black on white with a white margin around it: cameras expect it so in the dark theme too. */
@Composable
fun QrImage(text: String, description: String, margin: Dp, modifier: Modifier = Modifier) {
    val code = remember(text) { QrCode(text) }
    Canvas(
        modifier.background(Color.White).padding(margin).aspectRatio(1f).semantics {
            contentDescription = description
            role = Role.Image
        },
    ) {
        val step = size.minDimension / code.size
        // One shape: squares drawn one by one leave hairlines between them.
        val squares = Path()
        for (y in 0 until code.size) {
            for (x in 0 until code.size) {
                if (code.isDark(x, y)) squares.addRect(Rect(Offset(x * step, y * step), Size(step, step)))
            }
        }
        drawPath(squares, Color.Black)
    }
}
