package com.tourricon.app.core.offline

import android.content.Context
import android.graphics.Bitmap
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The pixels of a photo that is kept for the way without a network. */
const val KEPT_PHOTO = 1200

/** Keeps a photo of the site as a file. False: it did not come, or there is no room for it. */
suspend fun keepPhoto(context: Context, address: String, file: File): Boolean {
    val request = ImageRequest.Builder(context).data(address).size(KEPT_PHOTO).allowHardware(false).build()
    val answer = SingletonImageLoader.get(context).execute(request) as? SuccessResult ?: return false
    return withContext(Dispatchers.IO) {
        try {
            file.parentFile?.mkdirs()
            file.outputStream().use { answer.image.toBitmap().compress(Bitmap.CompressFormat.JPEG, 78, it) }
        } catch (_: IOException) {
            file.delete()
            false
        }
    }
}
