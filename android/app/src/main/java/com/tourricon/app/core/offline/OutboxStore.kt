package com.tourricon.app.core.offline

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

/** One thing that waits to be sent: an XP claim, a message, a photo. */
@Entity(tableName = "outbox", indices = [Index("id", unique = true)])
data class OutboxItem(
    /** The order the work was put in. */
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val id: String,
    /** Which section's handler sends it: "xp.claim", "chat.message", … */
    val kind: String,
    /** The section's own description of the work, as JSON. */
    val payload: String,
    /** Names of the files that go with it, in outbox/<id>/, as JSON. */
    val fileNames: String,
    val createdAt: Long,
    /** How many times sending was tried. */
    val attempts: Int = 0,
    /** Not tried again before this moment. */
    val nextAttemptAt: Long,
    val lastError: String? = null,
    /** Set when the server said no for good: kept for the section to show, not sent again. */
    val failedAt: Long? = null,
)

@Dao
interface OutboxDao {
    @Insert
    suspend fun insert(item: OutboxItem): Long

    @Update
    suspend fun update(item: OutboxItem)

    @Query("DELETE FROM outbox WHERE id = :id")
    suspend fun delete(id: String)

    @Query("SELECT * FROM outbox ORDER BY seq")
    suspend fun all(): List<OutboxItem>

    @Query("SELECT * FROM outbox WHERE kind = :kind ORDER BY seq")
    fun watch(kind: String): Flow<List<OutboxItem>>

    @Query("SELECT * FROM outbox WHERE failedAt IS NULL ORDER BY seq")
    suspend fun waiting(): List<OutboxItem>

    @Query("UPDATE outbox SET nextAttemptAt = :now WHERE failedAt IS NULL AND nextAttemptAt > :now")
    suspend fun makeDue(now: Long)

    /** What was refused waits again, as if it had never been tried. */
    @Query("UPDATE outbox SET failedAt = NULL, lastError = NULL, attempts = 0, nextAttemptAt = :now WHERE id = :id AND failedAt IS NOT NULL")
    suspend fun revive(id: String, now: Long)
}

/** What must not be lost: it is never rebuilt from the server, so a new version of the app migrates it. */
@Database(entities = [OutboxItem::class], version = 1)
abstract class OutboxDatabase : RoomDatabase() {
    abstract fun outbox(): OutboxDao
}
