package com.tourricon.app.core

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.annotation.StringRes
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.net.toUri
import com.tourricon.app.R
import com.tourricon.app.app.MainActivity
import com.tourricon.app.core.design.Palette

/** The phone's notifications: how all of them look, and where a tap leads. */
class Notifier(private val context: Context) {
    private val manager = NotificationManagerCompat.from(context)

    /** The phone lets the app show them. */
    val isAllowed: Boolean get() = manager.areNotificationsEnabled()

    /** A line of its own in the phone's settings of the app; made again, it only takes the new words. */
    fun channel(id: String, @StringRes name: Int, @StringRes text: Int?, importance: Int, badge: Boolean = true) =
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(id, importance)
                .setName(context.getString(name))
                .setDescription(text?.let(context::getString))
                .setShowBadge(badge)
                .build(),
        )

    /** [path]: the address on the site of what a tap opens. */
    fun notice(channel: String, title: String, text: String, path: String): NotificationCompat.Builder =
        NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(Palette.of(dark = false).accent.toArgb())
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(opening(path))

    /** Opens a place of the app by its address on the site (MainActivity.follow). */
    fun opening(path: String): PendingIntent = PendingIntent.getActivity(
        context, 0, intent(path), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    fun intent(path: String): Intent =
        Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData((AppConfig.SITE + path).toUri())

    /** A new one with the same [tag] takes the place of the old one. */
    fun post(tag: String, notice: NotificationCompat.Builder) {
        // Asked for elsewhere (rememberNotificationAccess).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        manager.notify(tag, 0, notice.build())
    }

    fun cancel(tag: String) = manager.cancel(tag, 0)

    /** Takes away what is on the screen in these channels. */
    fun cancelAll(channels: Set<String>) = manager.activeNotifications.forEach {
        if (it.notification.channelId in channels) manager.cancel(it.tag, it.id)
    }
}
