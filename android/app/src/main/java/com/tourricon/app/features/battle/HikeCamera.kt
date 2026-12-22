package com.tourricon.app.features.battle

import android.content.Context
import android.util.Size
import android.view.OrientationEventListener
import android.view.Surface
import androidx.camera.compose.CameraXViewfinder
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.lifecycle.awaitInstance
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine

/** The camera as «Отметить поход» needs it: a picture made now, never one from the gallery. */
interface HikeCamera {
    /** Starts the camera for as long as [owner] is seen; false: this phone has none. */
    suspend fun open(owner: LifecycleOwner): Boolean

    fun close()

    @Composable
    fun Finder(modifier: Modifier)

    /** The file as the camera made it, or null when the shot did not come out. */
    suspend fun shoot(): ByteArray?
}

/** The phone's own camera (CameraX). A tap brings into focus, two fingers bring closer. */
class PhoneCamera(private val context: Context) : HikeCamera {
    private var picture by mutableStateOf<SurfaceRequest?>(null)
    private var cameras: ProcessCameraProvider? = null
    private val preview = Preview.Builder().build().also { it.setSurfaceProvider { request -> picture = request } }

    // What is sent is 2048 pixels long: the largest sensors would only fill the memory.
    private val shots = ImageCapture.Builder().setResolutionSelector(
        ResolutionSelector.Builder().setResolutionStrategy(
            ResolutionStrategy(Size(4000, 3000), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER),
        ).build(),
    ).build()

    /** A shot made on its side stays on its side even when the phone's screen does not turn. */
    private val tilt = object : OrientationEventListener(context) {
        override fun onOrientationChanged(degrees: Int) {
            shots.targetRotation = when (degrees) {
                in 45 until 135 -> Surface.ROTATION_270
                in 135 until 225 -> Surface.ROTATION_180
                in 225 until 315 -> Surface.ROTATION_90
                ORIENTATION_UNKNOWN -> return
                else -> Surface.ROTATION_0
            }
        }
    }

    override suspend fun open(owner: LifecycleOwner): Boolean = try {
        val provider = ProcessCameraProvider.awaitInstance(context)
        cameras = provider
        val side = listOf(CameraSelector.DEFAULT_BACK_CAMERA, CameraSelector.DEFAULT_FRONT_CAMERA).firstOrNull(provider::hasCamera)
        if (side != null) {
            provider.unbindAll()
            provider.bindToLifecycle(owner, side, preview, shots)
            tilt.enable()
        }
        side != null
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        // Another app holds it, or the system said no: the screen says that there is no camera.
        false
    }

    override fun close() {
        tilt.disable()
        cameras?.unbind(preview, shots)
        picture = null
    }

    @Composable
    override fun Finder(modifier: Modifier) {
        picture?.let { CameraXViewfinder(it, modifier, isTapToFocusEnabled = true, isPinchToZoomEnabled = true) }
    }

    override suspend fun shoot(): ByteArray? = try {
        suspendCancellableCoroutine { waiting ->
            shots.takePicture(
                ContextCompat.getMainExecutor(context),
                object : ImageCapture.OnImageCapturedCallback() {
                    override fun onCaptureSuccess(image: ImageProxy) = image.use {
                        val file = it.planes[0].buffer
                        waiting.resume(ByteArray(file.remaining()).also(file::get))
                    }

                    override fun onError(exception: ImageCaptureException) = waiting.resumeWithException(exception)
                },
            )
        }
    } catch (_: ImageCaptureException) {
        null
    }
}
