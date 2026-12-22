package com.tourricon.app.features.tours

import android.content.Context
import androidx.room.Room
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.offline.keepPhoto
import java.io.File
import java.util.Locale
import kotlinx.coroutines.CoroutineScope
import okhttp3.OkHttpClient

/** What the screens of «Туры» share. [scope] is the app's own: what is sent in it goes on when a screen is left. */
class ToursSection(
    context: Context,
    http: OkHttpClient,
    site: String,
    backend: Backend,
    val scope: CoroutineScope,
) {
    val api = ToursApi(backend)
    val rates = ToursRates(http, site) { Locale.getDefault().country }
    val bookings = BookingsStore(api)
    val saved = SavedTours(
        dao = Room.databaseBuilder(context, ToursDatabase::class.java, "tours.db").build().saved(),
        folder = File(context.filesDir, "tours"),
        api = api,
        scope = scope,
        keepPhoto = { address, file -> keepPhoto(context, address, file) },
    )

    /** The cards of the catalogue by slug: a page starts from what its card already said. */
    var cards: Map<String, CatalogTour> = emptyMap()
}
