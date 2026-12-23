package com.tourricon.app.core.offline

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.tourricon.app.app.TourriconApplication
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.launch

/** Runs the queue when there is a network, even if the app was closed since. */
class OutboxWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val graph = (applicationContext as TourriconApplication).graph
        val outbox = graph.outbox
        // In the app's own scope: a newer request to run the queue replaces this
        // one, and must not cut off what is on its way.
        graph.scope.launch { outbox.flush() }.join()
        return if (outbox.hasWork()) Result.retry() else Result.success()
    }

    companion object {
        fun schedule(context: Context) {
            val work = OneTimeWorkRequestBuilder<OutboxWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("outbox", ExistingWorkPolicy.REPLACE, work)
        }
    }
}
