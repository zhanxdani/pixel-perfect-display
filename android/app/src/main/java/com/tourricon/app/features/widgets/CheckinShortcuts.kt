package com.tourricon.app.features.widgets

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.tourricon.app.R
import com.tourricon.app.app.Route
import com.tourricon.app.core.Notifier

// «Отметить поход» without looking for it in the app: the camera opens at once.

/** A button among the phone's quick settings. */
class CheckinTile : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = getString(R.string.battle_home_checkin_title)
            updateTile()
        }
    }

    override fun onClick() {
        if (isLocked) unlockAndRun(::open) else open()
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun open() {
        val notifier = Notifier(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(notifier.opening(Route.Checkin.webPath))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(notifier.intent(Route.Checkin.webPath).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}

/**
 * The same under a long press on the app's icon. Set by code, not in
 * res/xml: there the preview's own package cannot be named.
 */
fun setShortcuts(context: Context) {
    val checkin = ShortcutInfoCompat.Builder(context, "checkin")
        .setShortLabel(context.getString(R.string.battle_home_checkin_title))
        .setIcon(IconCompat.createWithResource(context, R.mipmap.ic_shortcut_checkin))
        .setIntent(Notifier(context).intent(Route.Checkin.webPath))
        .build()
    try {
        ShortcutManagerCompat.setDynamicShortcuts(context, listOf(checkin))
    } catch (_: IllegalStateException) {
        // The phone was switched on and not unlocked yet: the next start sets it.
    }
}
