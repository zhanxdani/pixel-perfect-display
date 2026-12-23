package com.tourricon.app.core.design

import android.app.UiModeManager
import android.content.Context
import android.os.Build
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import com.tourricon.app.R

/** Light or dark: as the phone is set (the default), or always one of them. */
enum class Appearance(@param:StringRes val title: Int) {
    SYSTEM(R.string.profile_appearance_system),
    LIGHT(R.string.profile_appearance_light),
    DARK(R.string.profile_appearance_dark),
}

/** The choice made in «Профиль» → «Оформление», kept on this phone. */
class AppearanceStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("appearance", Context.MODE_PRIVATE)

    var current by mutableStateOf(
        // Anything unknown is «as the phone».
        Appearance.entries.firstOrNull { it.name == prefs.getString(KEY, null) } ?: Appearance.SYSTEM,
    )
        private set

    /** Screens that are dark in both themes and are seen now («Батл»): the icons of the status bar are light over them. */
    var darkScreens by mutableIntStateOf(0)

    fun choose(appearance: Appearance) {
        current = appearance
        prefs.edit { putString(KEY, appearance.name) }
        // The system keeps it too, so the picture shown while the app opens is
        // already in the chosen theme.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(UiModeManager::class.java).setApplicationNightMode(
                when (appearance) {
                    Appearance.SYSTEM -> UiModeManager.MODE_NIGHT_AUTO
                    Appearance.LIGHT -> UiModeManager.MODE_NIGHT_NO
                    Appearance.DARK -> UiModeManager.MODE_NIGHT_YES
                },
            )
        }
    }

    private companion object {
        const val KEY = "appearance"
    }
}
