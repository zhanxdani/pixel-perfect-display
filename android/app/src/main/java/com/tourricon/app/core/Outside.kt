package com.tourricon.app.core

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.widget.Toast
import androidx.annotation.StringRes
import com.tourricon.app.R

/** Says a short thing over the screen. */
fun Context.tell(@StringRes text: Int) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

/** Another site in the browser (or that site's own app), a phone number, a letter, Telegram, WhatsApp. */
fun Context.openOutside(address: Uri) =
    launchOutside(Intent(Intent.ACTION_VIEW, address).addCategory(Intent.CATEGORY_BROWSABLE))

/** The phone's «Поделиться». */
fun Context.shareText(text: String, subject: String? = null) = launchOutside(
    Intent.createChooser(
        Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
            .putExtra(Intent.EXTRA_SUBJECT, subject),
        null,
    ),
)

/** What the phone lets this app show. */
fun Context.openNotificationSettings() = launchOutside(
    Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
)

/** The app's page in the phone's settings: the camera, the place. */
fun Context.openAppSettings() =
    launchOutside(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))

/** Where the phone's own geolocation is turned on. */
fun Context.openLocationSettings() = launchOutside(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))

/** Another app; a word when the phone has none for it. */
fun Context.launchOutside(intent: Intent) {
    try {
        startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        tell(R.string.open_failed)
    }
}
