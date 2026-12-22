package com.tourricon.app.features.chats

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Upsert
import com.tourricon.app.core.offline.Kept

/** The conversations as they were last read: they open without a network. */
@Dao
interface ChatsDao {
    @Query("SELECT * FROM kept WHERE kind = :kind AND id = :id AND owner = :owner")
    suspend fun one(kind: String, id: String, owner: String): Kept?

    @Upsert
    suspend fun put(row: Kept)

    @Query("DELETE FROM kept WHERE kind = :kind AND id = :id")
    suspend fun drop(kind: String, id: String)

    /** Everything that is not this account's. */
    @Query("DELETE FROM kept WHERE owner <> :owner")
    suspend fun forgetOthers(owner: String)
}

@Database(entities = [Kept::class], version = 1)
abstract class ChatsDatabase : RoomDatabase() {
    abstract fun chats(): ChatsDao
}
