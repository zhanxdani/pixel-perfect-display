package com.tourricon.app.features.battle

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.location.LocationCompat
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.location.LocationRequestCompat
import androidx.core.location.altitude.AltitudeConverterCompat
import java.io.IOException
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Where the phone is, only while the camera of «Отметить поход» is open: never
 * in the background, and stopped with the screen. The phone's own receivers are
 * asked, so it works without Google's services and without a network.
 */
class HikeLocation(private val context: Context, private val scope: CoroutineScope, private val now: () -> Instant) {
    enum class Access {
        /** Not asked yet. */
        UNKNOWN,
        ALLOWED,

        /** The person said no; the app's page in the settings is the way. */
        DENIED,

        /** Geolocation is off in the whole phone. */
        OFF,
    }

    data class Fix(val lat: Double, val lng: Double, val accuracy: Double?, val altitude: Double?, val at: Instant)

    var access by mutableStateOf(Access.UNKNOWN)
        private set
    private var fix by mutableStateOf<Fix?>(null)
    private val manager = context.getSystemService(LocationManager::class.java)
    private val listener = LocationListenerCompat { place -> scope.launch { take(place) } }

    val isGranted get() = PERMISSIONS.any { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }

    /** [wasAsked]: the person has answered, so no permission means «no». */
    @SuppressLint("MissingPermission")
    fun start(wasAsked: Boolean) {
        stop()
        access = when {
            !isGranted -> if (wasAsked) Access.DENIED else Access.UNKNOWN
            !LocationManagerCompat.isLocationEnabled(manager) -> Access.OFF
            else -> Access.ALLOWED
        }
        if (access != Access.ALLOWED) return
        val request = LocationRequestCompat.Builder(1_000).setQuality(LocationRequestCompat.QUALITY_HIGH_ACCURACY).build()
        for (source in sources()) {
            try {
                LocationManagerCompat.requestLocationUpdates(manager, source, request, ContextCompat.getMainExecutor(context), listener)
            } catch (_: SecurityException) {
                // Only an approximate place was allowed: the satellites are not for this app.
            }
        }
    }

    /** Asks for nothing: a phone that has said no has nothing to stop. */
    @SuppressLint("MissingPermission")
    fun stop() = LocationManagerCompat.removeUpdates(manager, listener)

    /** A position not older than a minute. */
    fun fresh(): Fix? = fix?.takeIf { Duration.between(it.at, now()) < FRESH }

    private fun sources() = buildList {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
        add(LocationManager.GPS_PROVIDER)
        add(LocationManager.NETWORK_PROVIDER)
    }.filter { it in manager.allProviders }

    private suspend fun take(place: Location) {
        // The first answer of a receiver can be the place of an hour ago.
        val age = Duration.ofNanos(SystemClock.elapsedRealtimeNanos() - place.elapsedRealtimeNanos)
        if (age > FRESH) return
        val found = Fix(
            place.latitude, place.longitude, place.accuracy.toDouble().takeIf { place.hasAccuracy() }, altitude(place), now().minus(age),
        )
        if (isBetter(found, fix)) fix = found
    }

    /** Metres above the sea: what a satellite says counts from another surface, forty metres off in our mountains. */
    private suspend fun altitude(place: Location): Double? {
        if (!place.hasAltitude()) return null
        if (!LocationCompat.hasMslAltitude(place)) {
            try {
                withContext(Dispatchers.IO) { AltitudeConverterCompat.addMslAltitudeToLocation(context, place) }
            } catch (_: IOException) {
                return place.altitude
            } catch (_: IllegalArgumentException) {
                return place.altitude
            }
        }
        return if (LocationCompat.hasMslAltitude(place)) LocationCompat.getMslAltitudeMeters(place) else place.altitude
    }

    companion object {
        val PERMISSIONS = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        private val FRESH: Duration = Duration.ofSeconds(60)
        private val HOLDS: Duration = Duration.ofSeconds(10)

        /** A rougher position does not take the place of an exact one at once: several receivers answer by turns. */
        fun isBetter(new: Fix, old: Fix?): Boolean = old == null || Duration.between(old.at, new.at) > HOLDS ||
            (new.accuracy ?: Double.MAX_VALUE) <= (old.accuracy ?: Double.MAX_VALUE)
    }
}
