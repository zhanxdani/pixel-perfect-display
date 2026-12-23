package com.tourricon.app.features.chats

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.tourricon.app.app.TourriconApplication
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.launch

/**
 * Asks for the news with the app closed, where Google's services do not bring
 * them. A quarter of an hour is the least the system allows; a phone that
 * saves its battery makes it longer.
 */
class NewsWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val graph = (applicationContext as TourriconApplication).graph
        // In the app's own scope: once Google's services work, this work is stopped from inside.
        graph.scope.launch { graph.push.lookForNews() }.join()
        return Result.success()
    }

    companion object {
        private const val NAME = "news"

        fun schedule(context: Context) {
            val work = PeriodicWorkRequestBuilder<NewsWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, work)
        }

        fun stop(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(NAME)
        }
    }
}
