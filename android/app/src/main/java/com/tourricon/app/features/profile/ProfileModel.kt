package com.tourricon.app.features.profile

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.DatabaseError
import java.io.IOException
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** What the Profile tab shows of the signed-in person. */
@Serializable
data class ProfileSummary(
    val id: String,
    val name: String? = null,
    val username: String? = null,
    @SerialName("avatar_url") val avatarUrl: String? = null,
    @SerialName("first_name") val firstName: String? = null,
    @SerialName("last_name") val lastName: String? = null,
) {
    val displayName: String?
        get() = listOfNotNull(firstName, lastName).filter { it.isNotBlank() }.joinToString(" ").ifEmpty { null }
            ?: name?.takeIf { it.isNotBlank() }
}

class ProfileModel(private val backend: Backend) : ViewModel() {
    var profile by mutableStateOf<ProfileSummary?>(null)
        private set
    var isOrganizer by mutableStateOf(false)
        private set
    private var loadedFor: String? = null

    /** Reads the profile of the signed-in person; forgets it for a guest. */
    suspend fun load(userId: String?, force: Boolean = false) {
        if (loadedFor != userId) {
            profile = null
            isOrganizer = false
        }
        val known = loadedFor == userId && profile != null
        loadedFor = userId
        if (userId == null || (known && !force)) return
        // The person's own row, as the site reads it (fetchProfile in src/lib/auth.tsx).
        val row = quietly {
            backend.select<List<ProfileSummary>>(
                "profiles",
                "select" to "id,name,username,avatar_url,first_name,last_name",
                "id" to "eq.$userId",
            ).firstOrNull()
        }
        // They are an organizer when their organizer profile has an id.
        val organizer = quietly { backend.rpc<String?>("current_organizer_id") }
        if (loadedFor != userId) return
        row.onSuccess { if (it != null) profile = it }
        organizer.onSuccess { isOrganizer = it != null }
    }

    /** Without a network the tab keeps what it showed. */
    private inline fun <T> quietly(read: () -> T): Result<T> = try {
        Result.success(read())
    } catch (e: IOException) {
        Result.failure(e)
    } catch (e: DatabaseError) {
        Result.failure(e)
    }
}
