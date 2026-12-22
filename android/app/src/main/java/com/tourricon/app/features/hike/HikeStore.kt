package com.tourricon.app.features.hike

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.Upsert
import com.tourricon.app.core.backend.BackendJson
import kotlinx.coroutines.flow.Flow

/** The kinds of things «В походе» keeps. */
object Kind {
    const val GUIDE = "guide"
    const val TRIP = "trip"
    const val NOTE = "note"
}

/** A thing kept on the phone. It is one JSON value: a new field of it needs no migration. */
@Entity(tableName = "kept", primaryKeys = ["kind", "id"])
data class Kept(
    val kind: String,
    val id: String,
    /** The account it belongs to; empty: it is everyone's (an article). */
    val owner: String,
    val content: String,
) {
    /** Null: written by another version of the app in a way this one cannot read. */
    inline fun <reified T> read(): T? = runCatching { BackendJson.decodeFromString<T>(content) }.getOrNull()

    companion object {
        inline fun <reified T> of(kind: String, id: String, owner: String, value: T) =
            Kept(kind, id, owner, BackendJson.encodeToString(value))
    }
}

@Dao
interface HikeDao {
    @Query("SELECT * FROM kept WHERE kind = :kind")
    fun watch(kind: String): Flow<List<Kept>>

    @Query("SELECT * FROM kept WHERE kind = :kind AND owner = :owner")
    suspend fun all(kind: String, owner: String): List<Kept>

    @Upsert
    suspend fun put(rows: List<Kept>)

    @Query("DELETE FROM kept WHERE kind = :kind AND id NOT IN (:ids)")
    suspend fun keepOnly(kind: String, ids: List<String>)

    /** Everything personal that is not this account's. */
    @Query("DELETE FROM kept WHERE owner <> '' AND owner <> :owner")
    suspend fun forgetOthers(owner: String)

    /** Writes what changed and removes what is not among [ids] any more. */
    @Transaction
    suspend fun update(kind: String, rows: List<Kept>, ids: List<String>) {
        put(rows)
        keepOnly(kind, ids)
    }

    /** The trips as they are now; the notes of the trips that are over go with them. */
    @Transaction
    suspend fun replaceTrips(rows: List<Kept>) {
        val ids = rows.map { it.id }
        update(Kind.TRIP, rows, ids)
        keepOnly(Kind.NOTE, ids)
    }
}

@Database(entities = [Kept::class], version = 1)
abstract class HikeDatabase : RoomDatabase() {
    abstract fun hike(): HikeDao
}
