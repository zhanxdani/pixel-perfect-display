package com.tourricon.app.features.tours

import android.graphics.Bitmap
import androidx.compose.runtime.mutableStateSetOf
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Upsert
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.quietly
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

/** What is kept of a tour: everything its page says, so that it opens without a network. */
@Serializable
data class SavedCopy(val page: TourPage, val departures: TourDepartures, val language: String)

@Entity(tableName = "saved_tours")
data class SavedTourRow(
    @PrimaryKey val id: String,
    val slug: String,
    val savedAt: Long,
    /** [SavedCopy] as JSON: a new field of it needs no migration. */
    val content: String,
    /** How many photos are kept, in tours/<id>-<n>.jpg. */
    val photos: Int,
)

@Dao
interface SavedToursDao {
    @Query("SELECT * FROM saved_tours ORDER BY savedAt DESC")
    fun all(): Flow<List<SavedTourRow>>

    @Query("SELECT * FROM saved_tours WHERE slug = :slug")
    suspend fun bySlug(slug: String): SavedTourRow?

    @Query("SELECT * FROM saved_tours WHERE id = :id")
    suspend fun byId(id: String): SavedTourRow?

    @Upsert
    suspend fun put(row: SavedTourRow)

    /** Updates in place: a tour removed meanwhile does not come back. */
    @Query("UPDATE saved_tours SET slug = :slug, content = :content WHERE id = :id")
    suspend fun setContent(id: String, slug: String, content: String)

    @Query("UPDATE saved_tours SET photos = :count WHERE id = :id")
    suspend fun setPhotos(id: String, count: Int)

    @Query("DELETE FROM saved_tours WHERE id = :id")
    suspend fun delete(id: String)
}

@Database(entities = [SavedTourRow::class], version = 1)
abstract class ToursDatabase : RoomDatabase() {
    abstract fun saved(): SavedToursDao
}

/** A saved tour with the files of its photos, cover first. */
class SavedTour(val copy: SavedCopy, val photos: List<File>)

/**
 * «Сохранить»: keeps a tour's texts, its departures and a few photos on this
 * phone, and takes them away. It needs no account.
 */
class SavedTours(
    private val dao: SavedToursDao,
    private val folder: File,
    private val api: ToursApi,
    private val scope: CoroutineScope,
    private val loadPhoto: suspend (address: String) -> Bitmap?,
) {
    /** The last saved first. */
    val tours: StateFlow<List<SavedTour>> =
        dao.all().map { rows -> rows.mapNotNull(::read) }.stateIn(scope, SharingStarted.Eagerly, emptyList())

    /** Tours being saved right now. */
    val busy: MutableSet<String> = mutableStateSetOf()

    suspend fun find(slug: String): SavedTour? = dao.bySlug(slug)?.let(::read)

    private fun read(row: SavedTourRow): SavedTour? {
        val copy = runCatching { BackendJson.decodeFromString<SavedCopy>(row.content) }.getOrNull() ?: return null
        return SavedTour(copy, List(row.photos) { photo(row.id, it) }.filter { it.exists() })
    }

    private fun photo(id: String, index: Int) = File(folder, "$id-$index.jpg")

    /** Saves the tour or removes its copy; false: it could not be loaded. Goes on when the screen is left. */
    suspend fun toggle(id: String, slug: String, language: String, loaded: SavedCopy? = null): Boolean = scope.async {
        if (!busy.add(id)) return@async true
        try {
            if (dao.byId(id) != null) {
                remove(id)
                true
            } else {
                val copy = loaded ?: quietly { load(slug, language) }.getOrNull()
                if (copy != null) save(copy)
                copy != null
            }
        } finally {
            busy.remove(id)
        }
    }.await()

    private suspend fun load(slug: String, language: String): SavedCopy? {
        val page = api.page(slug, language) ?: return null
        val departures = if (page.isGroup) api.departures(page.tour.id) else null
        return SavedCopy(page, departures ?: TourDepartures(), language)
    }

    private suspend fun save(copy: SavedCopy) {
        val id = copy.page.tour.id
        // The texts first: the tour is saved even if its photos do not come.
        dao.put(SavedTourRow(id, copy.page.tour.slug, System.currentTimeMillis(), BackendJson.encodeToString(copy), 0))
        var kept = 0
        for (address in copy.page.photos.take(PHOTOS)) {
            val url = photoUrl(address, PHOTO_WIDTH) ?: continue
            val picture = loadPhoto(url) ?: continue
            if (write(picture, photo(id, kept))) kept++
        }
        dao.setPhotos(id, kept)
    }

    private suspend fun write(picture: Bitmap, file: File): Boolean = withContext(Dispatchers.IO) {
        try {
            folder.mkdirs()
            file.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 78, it) }
        } catch (_: IOException) {
            file.delete()
            false
        }
    }

    /** What the page shows now goes into the saved copy: its dates and seats stay fresh. */
    suspend fun refresh(copy: SavedCopy) =
        dao.setContent(copy.page.tour.id, copy.page.tour.slug, BackendJson.encodeToString(copy))

    private suspend fun remove(id: String) {
        dao.delete(id)
        withContext(Dispatchers.IO) { repeat(PHOTOS) { photo(id, it).delete() } }
    }

    companion object {
        private const val PHOTOS = 4
        const val PHOTO_WIDTH = 1200
    }
}
