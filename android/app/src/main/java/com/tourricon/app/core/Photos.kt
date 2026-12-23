package com.tourricon.app.core

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.os.Build
import androidx.annotation.RequiresApi
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.security.MessageDigest
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A photo ready to be sent. */
class Jpeg(val bytes: ByteArray, val width: Int, val height: Int)

/** What the app does to a photo before it leaves the phone. */
object Photos {
    /**
     * The photo upright, no longer than [longSide], as a JPEG of at most
     * [maxBytes]; null when it is not a picture. What the camera wrote inside
     * the file (the place, the phone) does not go with it.
     */
    suspend fun prepare(original: ByteArray, longSide: Int, qualities: List<Int> = listOf(85), maxBytes: Int = Int.MAX_VALUE): Jpeg? =
        withContext(Dispatchers.Default) {
            val picture = upright(original, longSide) ?: return@withContext null
            try {
                qualities.firstNotNullOfOrNull { quality ->
                    val out = ByteArrayOutputStream()
                    picture.compress(Bitmap.CompressFormat.JPEG, quality, out)
                    out.toByteArray().takeIf { it.size <= maxBytes }?.let { Jpeg(it, picture.width, picture.height) }
                }
            } finally {
                picture.recycle()
            }
        }

    /** The fingerprint of a file: the server knows a photo it has seen by it. */
    suspend fun sha256(file: ByteArray): String = withContext(Dispatchers.Default) {
        MessageDigest.getInstance("SHA-256").digest(file).joinToString("") { "%02x".format(it) }
    }

    /**
     * Read already smaller where the phone can: a shot of 50 megapixels does not
     * fit in the memory of a simple one. When it still does not, half the size is tried.
     */
    private fun upright(original: ByteArray, longSide: Int): Bitmap? {
        var side = longSide
        while (side >= SMALLEST) {
            try {
                return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) decode(original, side) else decodeOld(original, side)
            } catch (_: OutOfMemoryError) {
                side /= 2
            } catch (_: IOException) {
                return null
            }
        }
        return null
    }

    /** Knows how the picture lies in the file, and the formats of new phones (HEIC, AVIF). */
    @RequiresApi(Build.VERSION_CODES.P)
    private fun decode(original: ByteArray, longSide: Int): Bitmap =
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(original))) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val scale = longSide.toFloat() / max(info.size.width, info.size.height)
            if (scale < 1) {
                decoder.setTargetSize((info.size.width * scale).roundToInt().coerceAtLeast(1), (info.size.height * scale).roundToInt().coerceAtLeast(1))
            }
        }

    /** Android 8. */
    private fun decodeOld(original: ByteArray, longSide: Int): Bitmap? {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(original, 0, original.size, size)
        val side = max(size.outWidth, size.outHeight)
        if (side <= 0) return null
        val rough = BitmapFactory.Options().apply {
            inSampleSize = 1
            while (side / (inSampleSize * 2) >= longSide) inSampleSize *= 2
        }
        val picture = BitmapFactory.decodeByteArray(original, 0, original.size, rough) ?: return null
        val scale = minOf(1f, longSide.toFloat() / max(picture.width, picture.height))
        val place = turn(original).apply { postScale(scale, scale) }
        if (place.isIdentity) return picture
        return Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, place, true)
    }

    /** How the picture lies in the file: a phone held upright writes it on its side. */
    private fun turn(original: ByteArray): Matrix {
        val side = ExifInterface(ByteArrayInputStream(original))
            .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        return Matrix().apply {
            when (side) {
                ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
                ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
                ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f)
            }
        }
    }

    private const val SMALLEST = 256
}
