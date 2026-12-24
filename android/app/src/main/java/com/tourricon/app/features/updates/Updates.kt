package com.tourricon.app.features.updates

import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.FileProvider
import androidx.core.content.edit
import com.tourricon.app.BuildConfig
import com.tourricon.app.core.backend.BackendJson
import com.tourricon.app.core.backend.send
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * What the site says of the version it gives away: `android.json` next to the
 * file itself. scripts/android-release.mjs writes it.
 */
@Serializable
data class Release(
    val versionCode: Int,
    val versionName: String,
    val minSdk: Int = 0,
    /** The name of the file, in the same folder. */
    val file: String,
    val size: Long,
    val sha256: String,
    /** What is new, by language, a line for each thing. */
    val notes: Map<String, List<String>> = emptyMap(),
    /** Versions older than this one no longer work as they should: they are reminded every day. */
    val oldestGood: Int = 0,
) {
    fun notes(language: String): List<String> = notes[language] ?: notes["en"].orEmpty()
}

/** Where the new version is on its way to the phone. */
sealed interface Fetching {
    data object No : Fetching

    /** [part]: 0…1. */
    data class Going(val part: Float) : Fetching
    data class Done(val file: File) : Fetching

    /** [broken]: it came, but it is not the file the site speaks of. */
    data class Failed(val broken: Boolean) : Fetching
}

/**
 * New versions from the site (docs/android-app.md, «Обновления с сайта»). The
 * app asks for them once a day, when it is opened. The phone installs them
 * itself, after the person agrees, and only over a version signed with the
 * same key. A build for Google Play has no [address]: the store updates it.
 */
class Updates(
    private val context: Context,
    private val http: OkHttpClient,
    private val address: String,
    private val scope: CoroutineScope,
    private val now: () -> Instant,
    private val installed: Int = BuildConfig.VERSION_CODE,
) {
    private val prefs = context.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private val folder = File(context.cacheDir, "updates")

    /** This build is updated from the site. */
    val isHere = address.isNotEmpty()

    /** The version that can be installed over this one. */
    var release by mutableStateOf(kept())
        private set

    var fetching by mutableStateOf<Fetching>(Fetching.No)
        private set

    /** The person is asked now. */
    var isAsking by mutableStateOf(false)
        private set

    /** Asks the site, at most once a day unless [asked] by the person; false: it did not answer. */
    suspend fun check(asked: Boolean = false): Boolean {
        if (!isHere) return true
        val last = Instant.ofEpochMilli(prefs.getLong(CHECKED, 0))
        if (!asked && Duration.between(last, now()).abs() < DAY) return true
        val answer = try {
            http.send(Request.Builder().url(address).header("Cache-Control", "no-cache").build())
        } catch (_: IOException) {
            return false
        }
        // Before the first version the file is not there.
        if (answer.status !in 200..299) return false
        prefs.edit { putLong(CHECKED, now().toEpochMilli()).putString(ANSWER, answer.body) }
        val found = kept()
        if (found != release) {
            release = found
            fetching = Fetching.No
        }
        withContext(Dispatchers.IO) { folder.listFiles()?.filter { it.name != found?.file }?.forEach { it.delete() } }
        isAsking = found != null && (asked || !wasPutOff(found))
        return true
    }

    fun ask() {
        isAsking = release != null
    }

    /** «Позже»: this version is not offered again by itself, an important one not until tomorrow. */
    fun later() {
        isAsking = false
        release?.let { prefs.edit { putInt(LATER, it.versionCode).putLong(LATER_AT, now().toEpochMilli()) } }
    }

    /** Brings the file. It goes on when the sheet is closed. */
    fun fetch() {
        val wanted = release ?: return
        if (fetching is Fetching.Going) return
        fetching = Fetching.Going(0f)
        scope.launch {
            val file = File(folder, wanted.file)
            fetching = try {
                withContext(Dispatchers.IO) { download(wanted, file) }
                Fetching.Done(file)
            } catch (e: CancellationException) {
                throw e
            } catch (_: BrokenFile) {
                Fetching.Failed(broken = true)
            } catch (_: IOException) {
                Fetching.Failed(broken = false)
            }
        }
    }

    /** The phone's own installer. It asks the person, and compares the keys. */
    fun installer(file: File): Intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(FileProvider.getUriForFile(context, "${context.packageName}.files", file), PACKAGE_TYPE)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

    /** The phone has not been told yet that this app may bring its own new versions. */
    val needsPermission: Boolean get() = !context.packageManager.canRequestPackageInstalls()

    private class BrokenFile : IOException()

    private suspend fun download(wanted: Release, file: File) {
        folder.mkdirs()
        val sum = MessageDigest.getInstance("SHA-256")
        var come = 0L
        try {
            http.newCall(Request.Builder().url(checkNotNull(address.toHttpUrl().resolve(wanted.file))).build()).execute().use { answer ->
                if (!answer.isSuccessful) throw IOException("${answer.code}")
                file.outputStream().use { out ->
                    val source = answer.body.byteStream()
                    val piece = ByteArray(64 * 1024)
                    while (true) {
                        kotlin.coroutines.coroutineContext.ensureActive()
                        val length = source.read(piece)
                        if (length < 0) break
                        come += length
                        if (come > wanted.size) throw BrokenFile()
                        sum.update(piece, 0, length)
                        out.write(piece, 0, length)
                        fetching = Fetching.Going(come.toFloat() / wanted.size)
                    }
                }
            }
            if (come != wanted.size || !sum.digest().toHexString().equals(wanted.sha256, ignoreCase = true)) throw BrokenFile()
        } catch (e: Exception) {
            file.delete()
            throw e
        }
    }

    /** The last answer of the site, when it speaks of a version newer than this one that this phone can run. */
    private fun kept(): Release? = prefs.getString(ANSWER, null)
        ?.let { runCatching { BackendJson.decodeFromString<Release>(it) }.getOrNull() }
        // The name of a file, not a way to another folder or another site.
        ?.takeIf { isHere && it.versionCode > installed && it.minSdk <= Build.VERSION.SDK_INT && FILE_NAME.matches(it.file) }

    private fun wasPutOff(found: Release): Boolean {
        if (prefs.getInt(LATER, 0) != found.versionCode) return false
        val at = Instant.ofEpochMilli(prefs.getLong(LATER_AT, 0))
        return installed >= found.oldestGood || Duration.between(at, now()).abs() < DAY
    }

    private companion object {
        val DAY: Duration = Duration.ofDays(1)
        val FILE_NAME = Regex("[A-Za-z0-9._-]+\\.apk")
        const val PACKAGE_TYPE = "application/vnd.android.package-archive"
        const val CHECKED = "checked"
        const val ANSWER = "answer"
        const val LATER = "later"
        const val LATER_AT = "laterAt"
    }
}
