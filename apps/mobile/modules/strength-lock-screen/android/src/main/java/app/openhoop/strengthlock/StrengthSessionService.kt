package app.openhoop.strengthlock

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

class StrengthSessionService : Service() {
  companion object {
    @Volatile var running = false
      internal set
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    StrengthNotice.serviceStarting = false
    val notice = StrengthNotice.last
    val notification = if (notice != null) {
      StrengthNotice.build(this, notice)
    } else {
      StrengthNotice.ensureChannel(this, "")
      NotificationCompat.Builder(this, StrengthNotice.CHANNEL_ID).setSmallIcon(applicationInfo.icon).setSilent(true).build()
    }
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0
    try {
      ServiceCompat.startForeground(this, StrengthNotice.NOTIFICATION_ID, notification, type)
      running = notice != null
    } catch (error: RuntimeException) {
      running = false
      notice?.let { StrengthNotice.post(this, it) }
      stopSelf()
      return START_NOT_STICKY
    }
    if (notice == null) {
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    StrengthNotice.end(applicationContext)
    stopSelf()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    running = false
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}
