package app.openhoop.smartwake

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.concurrent.futures.CallbackToFutureAdapter
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ListenableWorker
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener
import com.google.common.util.concurrent.ListenableFuture
import java.util.concurrent.TimeUnit

private const val WORK_NAME = "openhoop.background-sync"
private const val TASK_NAME = "OpenHoopBackgroundSync"
private const val MIN_INTERVAL_MINUTES = 15
private const val MAX_INTERVAL_MINUTES = 1440

/** Android ends a job after ten minutes. */
private const val TASK_TIMEOUT_MS = 520_000L
private const val WATCHDOG_MS = 560_000L

private const val SYNC_PREFS = "openhoop_background_sync"
private const val NOT_BEFORE = "notBefore"
private const val SKIP_REASON = "skipReason"
private const val SKIP_AT = "skipAt"

internal object BackgroundSync {
  fun schedule(context: Context, intervalMinutes: Int) {
    val interval = intervalMinutes.coerceIn(MIN_INTERVAL_MINUTES, MAX_INTERVAL_MINUTES).toLong()
    val request = PeriodicWorkRequest.Builder(BackgroundSyncWorker::class.java, interval, TimeUnit.MINUTES)
      .setInitialDelay(interval, TimeUnit.MINUTES)
      .setConstraints(Constraints.Builder().setRequiresBatteryNotLow(true).build())
      .build()
    WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
  }

  fun cancel(context: Context) {
    WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
  }

  fun setNotBefore(context: Context, atMs: Long) {
    prefs(context).edit().putLong(NOT_BEFORE, atMs).apply()
  }

  fun lastSkip(context: Context): Map<String, Any>? {
    val reason = prefs(context).getString(SKIP_REASON, null) ?: return null
    return mapOf("reason" to reason, "at" to prefs(context).getLong(SKIP_AT, 0L).toDouble())
  }

  fun skipReason(context: Context): String? {
    val now = System.currentTimeMillis()
    val notBefore = prefs(context).getLong(NOT_BEFORE, 0L)
    val reason = when {
      context.getSystemService(PowerManager::class.java).isPowerSaveMode -> "battery-saver"
      now < notBefore -> "backing-off"
      else -> null
    }
    val edit = prefs(context).edit()
    if (reason == null) edit.remove(SKIP_REASON).remove(SKIP_AT) else edit.putString(SKIP_REASON, reason).putLong(SKIP_AT, now)
    edit.apply()
    return reason
  }

  private fun prefs(context: Context) = context.getSharedPreferences(SYNC_PREFS, Context.MODE_PRIVATE)
}

/** Runs the app's own sync without its screens. Reasons Android already knows are checked first, so the app is not started for nothing. */
class BackgroundSyncWorker(context: Context, params: WorkerParameters) : ListenableWorker(context, params), HeadlessJsTaskEventListener {
  private val main = Handler(Looper.getMainLooper())
  private var completer: CallbackToFutureAdapter.Completer<Result>? = null
  private var reactContext: ReactContext? = null
  private var taskId: Int? = null

  override fun startWork(): ListenableFuture<Result> = CallbackToFutureAdapter.getFuture { completer ->
    this.completer = completer
    main.post { begin() }
    "OpenHoop background sync"
  }

  private fun begin() {
    val host = (applicationContext as? ReactApplication)?.reactHost
    if (isStopped || host == null || BackgroundSync.skipReason(applicationContext) != null) {
      finish()
      return
    }
    main.postDelayed({ finish() }, WATCHDOG_MS)
    val current = host.currentReactContext
    if (current != null) startTask(current) else startHost(host)
  }

  private fun startHost(host: ReactHost) {
    host.addReactInstanceEventListener(object : ReactInstanceEventListener {
      override fun onReactContextInitialized(context: ReactContext) {
        host.removeReactInstanceEventListener(this)
        main.post { startTask(context) }
      }
    })
    host.start()
  }

  private fun startTask(context: ReactContext) {
    UiThreadUtil.assertOnUiThread()
    if (completer == null) return
    reactContext = context
    val headless = HeadlessJsTaskContext.getInstance(context)
    headless.addTaskEventListener(this)
    taskId = headless.startTask(HeadlessJsTaskConfig(TASK_NAME, Arguments.createMap(), TASK_TIMEOUT_MS, true))
  }

  override fun onHeadlessJsTaskStart(taskId: Int) = Unit

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    if (this.taskId == taskId) main.post { finish() }
  }

  override fun onStopped() {
    SmartWakeModule.backgroundStopped()
    main.post { finish() }
  }

  private fun finish() {
    main.removeCallbacksAndMessages(null)
    reactContext?.let { HeadlessJsTaskContext.getInstance(it).removeTaskEventListener(this) }
    reactContext = null
    taskId = null
    completer?.set(Result.success())
    completer = null
  }
}
