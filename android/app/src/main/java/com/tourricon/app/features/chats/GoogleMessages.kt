package com.tourricon.app.features.chats

import android.annotation.SuppressLint
import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.tourricon.app.BuildConfig
import com.tourricon.app.app.TourriconApplication

/**
 * Google's way of bringing notifications (Firebase Cloud Messaging). The names
 * of the owner's Firebase project come with the build (docs/android-app.md,
 * «Уведомления»); a build without them does without Google.
 */
object GoogleMessages {
    /** Gives the question for this phone's name; null: the build cannot ask. */
    fun start(context: Context): (() -> Unit)? {
        if (BuildConfig.FIREBASE_KEY.isEmpty()) return null
        if (FirebaseApp.getApps(context).isEmpty()) {
            FirebaseApp.initializeApp(
                context,
                FirebaseOptions.Builder()
                    .setProjectId(BuildConfig.FIREBASE_PROJECT)
                    .setApplicationId(BuildConfig.FIREBASE_APP)
                    .setApiKey(BuildConfig.FIREBASE_KEY)
                    .build(),
            )
        }
        // A phone without Google's services answers with a failure: it goes on asking the server by itself.
        return { FirebaseMessaging.getInstance().register() }
    }
}

/** Called by Google's services, maybe with the app closed; the application is made before it. */
@SuppressLint("MissingFirebaseInstanceTokenRefresh") // onRegistered took the place of onNewToken
class GoogleMessagesService : FirebaseMessagingService() {
    private val push get() = (application as TourriconApplication).graph.push

    override fun onRegistered(installationId: String) = push.named(installationId)

    override fun onMessageReceived(message: RemoteMessage) = push.received(message.data)
}
