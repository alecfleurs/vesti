package app.vesti

import android.app.Application
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.vesti.data.Repo
import app.vesti.play.Speaker
import java.util.concurrent.TimeUnit

class VestiApp : Application() {
    lateinit var repo: Repo
        private set
    lateinit var speaker: Speaker
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        repo = Repo(this)
        speaker = Speaker(this)
        scheduleSync()
    }

    /** Checks for a new Jutarnja doza every 30 min, so it is already on the phone when the car starts. */
    fun scheduleSync() {
        val req = PeriodicWorkRequestBuilder<SyncWorker>(30, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork("doza", ExistingPeriodicWorkPolicy.KEEP, req)
    }

    companion object {
        lateinit var instance: VestiApp
            private set
    }
}

class SyncWorker(ctx: android.content.Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result = try {
        VestiApp.instance.repo.syncDoza()
        Result.success()
    } catch (e: Exception) {
        Result.retry()
    }
}
