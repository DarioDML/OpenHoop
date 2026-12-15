package app.openhoop.strengthlock

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

data class Notice(
  val sessionName: String,
  val title: String,
  val line: String,
  val restState: String,
  val restEndsAtMs: Long,
  val restOverLabel: String,
  val setDoneLabel: String?,
  val skipRestLabel: String?,
  val channelName: String,
  val elapsedFromMs: Long = 0L,
)

internal object StrengthNotice {
  const val NOTIFICATION_ID = 7310
  const val ACTION_SET_DONE = "app.openhoop.strengthlock.SET_DONE"
  const val ACTION_SKIP_REST = "app.openhoop.strengthlock.SKIP_REST"
  const val ACTION_REST_END = "app.openhoop.strengthlock.REST_END"
  /** Android hides low-importance notifications on the lock screen, and an app cannot raise a channel it already made. */
  const val CHANNEL_ID = "strength_session_2"
  private const val OLD_CHANNEL_ID = "strength_session"
  private const val REST_END_SLACK_MS = 250L
  private const val WAKE_MS = 10_000L

  @Volatile var last: Notice? = null
    private set
  @Volatile var serviceStarting = false
  private var wakeLock: PowerManager.WakeLock? = null

  fun show(context: Context, notice: Notice): Boolean {
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      end(context)
      return false
    }
    last = notice
    scheduleRestEnd(context, notice)
    if (StrengthSessionService.running || serviceStarting) {
      post(context, notice)
      return true
    }
    if (mayRunService(context)) {
      try {
        serviceStarting = true
        ContextCompat.startForegroundService(context, Intent(context, StrengthSessionService::class.java))
        return true
      } catch (error: RuntimeException) {
        serviceStarting = false
      }
    }
    post(context, notice)
    return true
  }

  fun restEnded(context: Context): Boolean {
    val notice = last ?: return false
    if (notice.restState != "running") return false
    val done = notice.copy(restState = "done", restEndsAtMs = 0L)
    last = done
    post(context, done)
    holdWake(context)
    return true
  }

  fun end(context: Context) {
    last = null
    cancelRestEnd(context)
    if (!serviceStarting) {
      context.stopService(Intent(context, StrengthSessionService::class.java))
      StrengthSessionService.running = false
    }
    NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
    releaseWake()
  }

  fun releaseWake() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  fun build(context: Context, notice: Notice): Notification {
    ensureChannel(context, notice.channelName)
    val resting = notice.restState == "running" && notice.restEndsAtMs > System.currentTimeMillis()
    val text = if (notice.restState == "done") listOf(notice.restOverLabel, notice.line).filter { it.isNotEmpty() }.joinToString(" · ") else notice.line
    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(icon(context))
      .setContentTitle(notice.title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setSubText(notice.sessionName)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
    openApp(context)?.let { builder.setContentIntent(it) }
    if (resting) {
      builder.setUsesChronometer(true).setChronometerCountDown(true).setWhen(notice.restEndsAtMs).setShowWhen(true)
    } else if (notice.elapsedFromMs > 0L) {
      builder.setUsesChronometer(true).setWhen(notice.elapsedFromMs).setShowWhen(true)
    } else {
      builder.setShowWhen(false)
    }
    notice.setDoneLabel?.let { builder.addAction(0, it, broadcast(context, ACTION_SET_DONE, 1)) }
    if (resting) notice.skipRestLabel?.let { builder.addAction(0, it, broadcast(context, ACTION_SKIP_REST, 2)) }
    return builder.build()
  }

  @SuppressLint("MissingPermission")
  internal fun post(context: Context, notice: Notice) {
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
    try {
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, build(context, notice))
    } catch (error: SecurityException) {
      return
    }
  }

  private fun mayRunService(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
      ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

  fun ensureChannel(context: Context, name: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java)
    val label = name.ifEmpty { "OpenHoop" }
    val existing = manager.getNotificationChannel(CHANNEL_ID)
    if (existing == null) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, label, NotificationManager.IMPORTANCE_DEFAULT).apply {
          setShowBadge(false)
          setSound(null, null)
          enableVibration(false)
        },
      )
      manager.deleteNotificationChannel(OLD_CHANNEL_ID)
    } else if (name.isNotEmpty() && existing.name != label) {
      existing.name = label
      manager.createNotificationChannel(existing)
    }
  }

  private fun icon(context: Context): Int {
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (icon != 0) icon else context.applicationInfo.icon
  }

  private fun openApp(context: Context): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    return PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun broadcast(context: Context, action: String, code: Int): PendingIntent {
    val intent = Intent(context, StrengthNoticeReceiver::class.java).setAction(action).setPackage(context.packageName)
    return PendingIntent.getBroadcast(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun scheduleRestEnd(context: Context, notice: Notice) {
    cancelRestEnd(context)
    if (notice.restState != "running" || notice.restEndsAtMs <= System.currentTimeMillis()) return
    val alarms = context.getSystemService(AlarmManager::class.java)
    val at = notice.restEndsAtMs + REST_END_SLACK_MS
    val pending = broadcast(context, ACTION_REST_END, 3)
    try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
      } else {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
      }
    } catch (error: SecurityException) {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
    }
  }

  private fun cancelRestEnd(context: Context) {
    context.getSystemService(AlarmManager::class.java).cancel(broadcast(context, ACTION_REST_END, 3))
  }

  private fun holdWake(context: Context) {
    releaseWake()
    wakeLock = context.getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "OpenHoop:StrengthRest")
      .apply { acquire(WAKE_MS) }
  }
}
