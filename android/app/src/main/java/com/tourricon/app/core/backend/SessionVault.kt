package com.tourricon.app.core.backend

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Where the session is kept between launches. */
interface SessionVault {
    fun read(): Session?
    fun write(session: Session?)

    /** Ids (never tokens) of sessions this phone signed out of. */
    fun ended(): List<String>
    fun rememberEnded(sessionId: String)
}

/** The session, encrypted with a key that never leaves this phone's Android Keystore. */
class KeystoreVault(context: Context) : SessionVault {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    override fun read(): Session? {
        val sealed = prefs.getString(SESSION, null) ?: return null
        return runCatching {
            val bytes = Base64.decode(sealed, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(CIPHER)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV))
            BackendJson.decodeFromString<Session>(String(cipher.doFinal(bytes, IV, bytes.size - IV)))
        }.onFailure {
            // The key is gone (the phone was reset around the app): sign in again.
            prefs.edit { remove(SESSION) }
        }.getOrNull()
    }

    override fun write(session: Session?) {
        if (session == null) return prefs.edit(commit = true) { remove(SESSION) }
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val sealed = cipher.iv + cipher.doFinal(BackendJson.encodeToString(session).toByteArray())
        // At once: a refresh token that is lost ends the session.
        prefs.edit(commit = true) { putString(SESSION, Base64.encodeToString(sealed, Base64.NO_WRAP)) }
    }

    override fun ended(): List<String> = prefs.getString(ENDED, null)?.split(",").orEmpty()

    override fun rememberEnded(sessionId: String) {
        val ids = (ended() - sessionId + sessionId).takeLast(20)
        prefs.edit { putString(ENDED, ids.joinToString(",")) }
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(PROVIDER).apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).run {
            init(spec)
            generateKey()
        }
    }

    private companion object {
        const val PROVIDER = "AndroidKeyStore"
        const val ALIAS = "tourricon.session"
        const val CIPHER = "AES/GCM/NoPadding"
        const val IV = 12
        const val SESSION = "session"
        const val ENDED = "ended"
    }
}
