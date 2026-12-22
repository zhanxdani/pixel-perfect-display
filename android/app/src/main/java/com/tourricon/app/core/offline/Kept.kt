package com.tourricon.app.core.offline

import androidx.room.Entity
import com.tourricon.app.core.backend.BackendJson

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
