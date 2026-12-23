package com.tourricon.app.core.offline

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/** What a section last read, kept by one thing at a time: a conversation, the battle. */
@Dao
interface KeptDao {
    @Query("SELECT * FROM kept WHERE kind = :kind AND id = :id AND owner = :owner")
    suspend fun one(kind: String, id: String, owner: String): Kept?

    @Query("SELECT * FROM kept WHERE kind = :kind")
    fun watch(kind: String): Flow<List<Kept>>

    @Upsert
    suspend fun put(row: Kept)

    @Query("DELETE FROM kept WHERE kind = :kind AND id = :id")
    suspend fun drop(kind: String, id: String)

    /** Everything personal that is not this account's. */
    @Query("DELETE FROM kept WHERE owner <> '' AND owner <> :owner")
    suspend fun forgetOthers(owner: String)
}

/** A section keeps its things in a file of its own: `KeptDatabase.open(context, "chats.db")`. */
@Database(entities = [Kept::class], version = 1)
abstract class KeptDatabase : RoomDatabase() {
    abstract fun kept(): KeptDao

    companion object {
        fun open(context: Context, name: String): KeptDao =
            Room.databaseBuilder(context, KeptDatabase::class.java, name).build().kept()
    }
}
