package com.tourricon.app.features.battle

import com.tourricon.app.core.BISHKEK
import com.tourricon.app.core.Moment
import com.tourricon.app.core.backend.Backend
import java.time.LocalDate
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.put

// Photo contests (docs/contests.md): the functions of the database the site
// calls (src/lib/contests.ts). Every rule — who may vote, how many likes, the
// Instagram handle — is the database's; the app shows its answer.

@Serializable
data class ContestCard(
    val id: String,
    val slug: String,
    /** announced, accepting, voting, judging, finished, cancelled. */
    val status: String,
    @SerialName("cover_url") val cover: String? = null,
    val title: String = "",
    @SerialName("short_description") val summary: String? = null,
    @SerialName("prizes_summary") val prizesSummary: String? = null,
    @SerialName("entries_open_at") val entriesOpenAt: Moment? = null,
    @SerialName("entries_close_at") val entriesCloseAt: Moment? = null,
    @SerialName("voting_close_at") val votingCloseAt: Moment? = null,
    @SerialName("results_due_at") val resultsDueAt: Moment? = null,
    @SerialName("results_published_at") val resultsPublishedAt: Moment? = null,
    @SerialName("entries_count") val entriesCount: Int? = null,
    // The rest comes with the contest's page only.
    val rules: String? = null,
    val prizes: String? = null,
    @SerialName("require_instagram_post") val needsPost: Boolean = false,
    @SerialName("min_photo_width") val minPhotoWidth: Int? = null,
    @SerialName("require_adult") val needsAdult: Boolean = false,
    @SerialName("premoderate_entries") val isPremoderated: Boolean = false,
    @SerialName("comments_enabled") val hasComments: Boolean = true,
    @SerialName("entries_open") val entriesOpen: Boolean = false,
    @SerialName("voting_open") val votingOpen: Boolean = false,
) {
    /** The nearest date: what the line under the name tells of. */
    val nearest: LocalDate?
        get() = when (status) {
            "announced" -> entriesOpenAt
            "accepting" -> entriesCloseAt
            "voting" -> votingCloseAt
            "judging" -> resultsDueAt
            "finished" -> resultsPublishedAt
            else -> null
        }?.atZone(BISHKEK)?.toLocalDate()

    val isOver get() = status == "finished" || status == "cancelled"
}

@Serializable
data class ContestPerson(val id: String = "", val name: String? = null)

@Serializable
data class ContestEntry(
    val id: String,
    @SerialName("photo_path") val photoPath: String? = null,
    @SerialName("photo_url") val photoUrl: String? = null,
    @SerialName("photo_width") val width: Int? = null,
    @SerialName("photo_height") val height: Int? = null,
    val title: String? = null,
    val story: String? = null,
    val location: Place? = null,
    @SerialName("instagram_handle") val instagram: String? = null,
    val author: ContestPerson? = null,
    /** pending, approved, rejected, disqualified, withdrawn. */
    val status: String = "approved",
    @SerialName("rejection_reason") val rejection: String? = null,
    /** Null while the contest hides the counts. */
    @SerialName("likes_count") val likes: Int? = null,
    val place: Int? = null,
    @SerialName("is_audience_award") val isAudienceAward: Boolean = false,
    @SerialName("liked_by_me") val isLiked: Boolean = false,
    @SerialName("is_mine") val isMine: Boolean = false,
    /** Only in «Мои работы». */
    val contest: ContestCard? = null,
) {
    @Serializable
    data class Place(val name: String = "")

    /** Very long photos are cut, so that a page does not turn into one strip. */
    val aspect: Float
        get() = if ((width ?: 0) > 0 && (height ?: 0) > 0) (width!!.toFloat() / height!!).coerceIn(0.6f, 1.6f) else 1f

    val canWithdraw: Boolean
        get() = status in setOf("pending", "approved") && contest?.status !in setOf("judging", "finished", "cancelled")

    /** The like as it will be when the server agrees. */
    fun toggled(): ContestEntry =
        copy(isLiked = !isLiked, likes = likes?.let { (it + if (isLiked) -1 else 1).coerceAtLeast(0) })
}

@Serializable
data class ContestMe(
    @SerialName("signed_in") val signedIn: Boolean = false,
    @SerialName("can_submit") val canSubmit: Boolean = false,
    @SerialName("submit_reason") val submitReason: String? = null,
    @SerialName("likes_left") val likesLeft: Int? = null,
    @SerialName("instagram_handle") val instagram: String? = null,
)

@Serializable
data class ContestPage(val contest: ContestCard, val winners: List<ContestEntry>? = null, val me: ContestMe = ContestMe())

@Serializable
data class ContestEntries(val total: Int = 0, val entries: List<ContestEntry> = emptyList())

@Serializable
data class ContestEntryPage(
    val entry: ContestEntry,
    val contest: ContestCard,
    @SerialName("prev_id") val previous: String? = null,
    @SerialName("next_id") val next: String? = null,
)

@Serializable
data class ContestComment(
    val id: String,
    val text: String,
    /** published, pending, hidden. */
    val status: String = "published",
    @SerialName("created_at") val at: Moment,
    @SerialName("edited_at") val editedAt: Moment? = null,
    val author: ContestPerson? = null,
    @SerialName("is_mine") val isMine: Boolean = false,
    @SerialName("can_edit") val canEdit: Boolean = false,
)

@Serializable
data class ContestComments(val total: Int = 0, val comments: List<ContestComment> = emptyList())

@Serializable
data class ContestLike(val liked: Boolean, @SerialName("likes_count") val likes: Int? = null)

/** What is sent with a photo; it survives the phone's camera taking the app out of the memory. */
@Serializable
data class EntryForm(
    val title: String = "",
    val story: String = "",
    val place: String? = null,
    val post: String = "",
    val rules: Boolean = false,
    val license: Boolean = false,
    val adult: Boolean = false,
) {
    enum class Problem { TITLE, POST, CONSENT }

    /** The site's checks, in its order. */
    fun problem(contest: ContestCard): Problem? = when {
        title.isBlank() -> Problem.TITLE
        if (post.isBlank()) contest.needsPost else !ContestRules.isInstagramPost(post) -> Problem.POST
        !rules || !license || (contest.needsAdult && !adult) -> Problem.CONSENT
        else -> null
    }
}

/** The small rules the site keeps in the browser. */
object ContestRules {
    const val PAGE = 24
    const val COMMENTS_PAGE = 30
    const val COMMENT_MAX = 1000
    const val TITLE_MAX = 80
    const val STORY_MAX = 500
    const val REPORT_MAX = 500
    const val PHOTO_MAX_BYTES = 15 * 1024 * 1024
    val FILTERS = listOf("active", "upcoming", "finished")
    val SORTS = listOf("random", "popular", "new")
    val REPORT_REASONS = listOf("spam", "offensive", "stolen_photo", "fake_votes", "other")

    /** «@Name» or a profile's address → «name»; null: not a handle. */
    fun instagramHandle(typed: String): String? = typed.trim().lowercase()
        .removePrefix("https://").removePrefix("http://")
        .replace(Regex("^(?:www\\.|m\\.)?instagram\\.com/"), "")
        .removePrefix("@").takeWhile { it !in "?#/" }
        .takeIf { Regex("[a-z0-9._]{1,30}").matches(it) }

    fun isInstagramPost(typed: String): Boolean = POST.matches(typed.trim())

    private val POST = Regex(
        "(?:https?://)?(?:www\\.|m\\.)?instagram\\.com/(?:p|reel)/[A-Za-z0-9_-]{5,40}/?(?:[?#].*)?", RegexOption.IGNORE_CASE,
    )
}

class ContestApi(private val backend: Backend) {
    suspend fun list(filter: String, language: String): List<ContestCard> = backend.rpc<List<ContestCard>?>("get_contests") {
        put("p_lang", language)
        put("p_filter", filter)
    }.orEmpty()

    /** The contest of the moment, for the first screen of «Батл». */
    suspend fun banner(language: String): ContestCard? = backend.rpc("get_active_contest_banner") { put("p_lang", language) }

    suspend fun page(slug: String, language: String): ContestPage? = backend.rpc("get_contest_page") {
        put("p_slug", slug)
        put("p_lang", language)
    }

    suspend fun entries(contest: String, sort: String, seed: Int, offset: Int, language: String): ContestEntries =
        backend.rpc("get_contest_entries") {
            put("p_contest_id", contest)
            put("p_sort", sort)
            put("p_seed", seed)
            put("p_limit", ContestRules.PAGE)
            put("p_offset", offset)
            put("p_lang", language)
        }

    suspend fun entry(id: String, sort: String, seed: Int, language: String): ContestEntryPage? = backend.rpc("get_contest_entry") {
        put("p_entry_id", id)
        put("p_lang", language)
        put("p_sort", sort)
        put("p_seed", seed)
    }

    suspend fun comments(entry: String, offset: Int): ContestComments = backend.rpc<ContestComments?>("get_entry_comments") {
        put("p_entry_id", entry)
        put("p_limit", ContestRules.COMMENTS_PAGE)
        put("p_offset", offset)
    } ?: ContestComments()

    suspend fun mine(language: String): List<ContestEntry> =
        backend.rpc<List<ContestEntry>?>("get_my_contest_entries") { put("p_lang", language) }.orEmpty()

    suspend fun like(entry: String): ContestLike = backend.rpc("toggle_contest_like") { put("p_entry_id", entry) }

    suspend fun withdraw(entry: String) = backend.rpc<Unit>("withdraw_contest_entry") { put("p_entry_id", entry) }

    suspend fun comment(entry: String, text: String) = backend.rpc<Unit>("add_contest_comment") {
        put("p_entry_id", entry)
        put("p_text", text)
    }

    suspend fun editComment(comment: String, text: String) = backend.rpc<Unit>("edit_contest_comment") {
        put("p_comment_id", comment)
        put("p_text", text)
    }

    suspend fun deleteComment(comment: String) = backend.rpc<Unit>("delete_contest_comment") { put("p_comment_id", comment) }

    /** [type]: entry or comment. */
    suspend fun report(type: String, id: String, reason: String, comment: String?) = backend.rpc<Unit>("report_contest_content") {
        put("p_target_type", type)
        put("p_target_id", id)
        put("p_reason", reason)
        put("p_comment", comment)
    }

    suspend fun setInstagram(handle: String) = backend.rpc<Unit>("set_instagram_handle") { put("p_handle", handle) }

    suspend fun upload(path: String, jpeg: ByteArray) = backend.upload(BUCKET, path, jpeg)
    suspend fun remove(path: String) = backend.removeFiles(BUCKET, listOf(path))

    suspend fun submit(contest: ContestCard, path: String, width: Int, height: Int, form: EntryForm) =
        backend.rpc<Unit>("submit_contest_entry") {
            put("p_contest_id", contest.id)
            put("p_photo_path", path)
            put("p_width", width)
            put("p_height", height)
            put("p_title", form.title.trim())
            put("p_story", form.story.trim())
            put("p_location_id", form.place)
            put("p_instagram_post_url", form.post.trim())
            put("p_accept_rules", form.rules)
            put("p_accept_license", form.license)
            put("p_confirm_adult", contest.needsAdult && form.adult)
        }

    /** The address the server gave (a demo), or the file of the public bucket. */
    fun photo(entry: ContestEntry): String? = entry.photoUrl ?: entry.photoPath?.let { backend.publicUrl(BUCKET, it) }

    private companion object {
        const val BUCKET = "contest-entries"
    }
}
