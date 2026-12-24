package com.tourricon.app.core

import android.content.Context
import android.net.Uri
import com.tourricon.app.BuildConfig
import com.tourricon.app.R

/**
 * What the app opens, how it names itself to the site and which backend it
 * talks to: the twin of ios/Tourricon/AppConfig.swift.
 */
object AppConfig {
    const val SITE = "https://tourricon.com"
    private const val SITE_HOST = "tourricon.com"

    /** The backend of the site; the publishable key is public, the site's pages carry the same one. */
    const val SUPABASE_URL = BuildConfig.SUPABASE_URL
    const val SUPABASE_KEY = BuildConfig.SUPABASE_KEY
    const val GOOGLE_CLIENT_ID = BuildConfig.GOOGLE_CLIENT_ID

    /** Google's sign-in address and the site's page it answers to (src/lib/oauth.ts). */
    const val GOOGLE_HOST = "accounts.google.com"
    const val GOOGLE_ADDRESS = "https://accounts.google.com/o/oauth2/v2/auth"
    const val GOOGLE_RETURN_HOST = SITE_HOST
    const val GOOGLE_RETURN_PATH = "/auth/google"
    const val GOOGLE_RETURN = "$SITE$GOOGLE_RETURN_PATH"

    /**
     * Added to the web view's user agent: the site knows the app by it on every
     * page (src/lib/iosApp.ts). «NativeTabs/1»: the app draws the tabs and keeps
     * the session itself.
     */
    const val USER_AGENT_SUFFIX = "TourriconApp/${BuildConfig.VERSION_NAME} NativeTabs/1"

    /**
     * Pages the site has in Russian only (src/i18n/index.ts) and the short links
     * of a business card (src/routes/g.ts, i.ts): they open without a language prefix.
     */
    private val RUSSIAN_ONLY = listOf("/organizer", "/admin", "/auth", "/shop-cabinet", "/hotel-cabinet", "/checkin", "/g", "/i")

    /** The language of the app's own words, and so of the site's pages it opens: ru, en or ky. */
    fun language(context: Context): String = context.getString(R.string.language)

    /** The address of a page of the site: «/tours» → https://tourricon.com/en/tours on an English phone. */
    fun siteUrl(path: String, language: String): String {
        val full = if (path.startsWith("/")) path else "/$path"
        val bare = full.substringBefore('?').substringBefore('#')
        val rest = full.drop(bare.length)
        fun under(prefix: String) = bare == prefix || bare.startsWith("$prefix/")
        if (language == "ru" || RUSSIAN_ONLY.any(::under) || under("/en") || under("/ky")) return SITE + full
        return "$SITE/$language" + (if (bare == "/") "" else bare) + rest
    }

    /** A page of the site itself: it opens in the app. Everything else opens outside. */
    fun isSite(uri: Uri): Boolean =
        uri.scheme.equals("https", ignoreCase = true) &&
            uri.port == -1 &&
            uri.userInfo == null &&
            uri.host?.lowercase() in setOf(SITE_HOST, "www.$SITE_HOST")

    /**
     * Sign-in with Telegram leaves the site for Telegram's own page and comes
     * back through the Edge Function telegram-auth. Both are steps of one
     * sign-in and stay in the web view.
     */
    fun isSignInStep(uri: Uri): Boolean {
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        val host = uri.host?.lowercase() ?: return false
        return host == "oauth.telegram.org" ||
            ("https://$host" == SUPABASE_URL && uri.path.orEmpty().startsWith("/functions/v1/telegram-auth/"))
    }

    /** The address of a photo kept in the database: a full one as it is, a path of the site with its host. */
    fun mediaUrl(address: String?): String? {
        val text = address?.trim().orEmpty()
        return when {
            text.isEmpty() -> null
            text.startsWith("/") -> SITE + text
            else -> text
        }
    }
}
