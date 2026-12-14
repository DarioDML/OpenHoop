package app.openhoop.buzz

import android.app.KeyguardManager
import android.app.Notification
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.net.Uri
import android.os.BadParcelableException
import android.os.Build
import android.os.Bundle
import android.os.DeadObjectException
import android.os.PowerManager
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.util.Calendar
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

private val OPENHOOP = Uri.parse("content://app.openhoop.mobile.buzz")
private const val CALL_TYPE = "android.callType"
private const val FULL_SCREEN_REFUSED = 0x4000
private const val JUST_LIT = Long.MAX_VALUE

class BuzzListener : NotificationListenerService() {
  private val decider = Decider()

  @Volatile
  private var ringTicket = 0L

  @Volatile
  private var ringKind: Kind? = null
  private lateinit var rings: ExecutorService
  private lateinit var stops: ExecutorService
  private lateinit var messages: ExecutorService
  private var modeListener: AudioManager.OnModeChangedListener? = null

  /** After the screen goes off this says "just lit", because a call can arrive before Android reports that its screen is on. */
  private var screenOnAt = 0L

  private val screenReceiver =
    object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        screenOnAt = if (intent.action == Intent.ACTION_SCREEN_ON) SystemClock.elapsedRealtime() else JUST_LIT
      }
    }

  override fun onCreate() {
    super.onCreate()
    rings = Executors.newSingleThreadExecutor()
    stops = Executors.newSingleThreadExecutor()
    messages = ThreadPoolExecutor(0, 1, 30, TimeUnit.SECONDS, SynchronousQueue(), ThreadPoolExecutor.DiscardPolicy())
    val screen = IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) }
    registerReceiver(screenReceiver, screen)
    if (!getSystemService(PowerManager::class.java).isInteractive) screenOnAt = JUST_LIT
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val listener = AudioManager.OnModeChangedListener { mode ->
        val talking = mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION
        if (talking && ringKind == Kind.CALL) stopRing()
      }
      getSystemService(AudioManager::class.java).addOnModeChangedListener(mainExecutor, listener)
      modeListener = listener
    }
  }

  override fun onDestroy() {
    stopRing()
    unregisterReceiver(screenReceiver)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      modeListener?.let(getSystemService(AudioManager::class.java)::removeOnModeChangedListener)
    }
    listOf(rings, stops, messages).forEach(ExecutorService::shutdown)
    super.onDestroy()
  }

  override fun onListenerConnected() = decider.reset()

  override fun onNotificationPosted(posted: StatusBarNotification, ranking: RankingMap) {
    val note = noteOf(posted, ranking)
    if (decider.endsRing(note)) stopRing()
    val now = Calendar.getInstance()
    val minuteOfDay = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
    val ticket = SystemClock.elapsedRealtime()
    when (val kind = decider.posted(note, RulesStore.read(this), phoneInUse(), minuteOfDay, ticket)) {
      null -> return
      Kind.APP -> messages.execute { askUntilAnswered(ticket, SystemClock::elapsedRealtime, { true }) { ask("buzz", kind, ticket) } }
      else -> {
        ringTicket = ticket
        ringKind = kind
        rings.execute {
          askUntilAnswered(ticket, SystemClock::elapsedRealtime, { ringKind != null && ringTicket == ticket }) { ask("buzz", kind, ticket) }
        }
      }
    }
  }

  override fun onNotificationRemoved(removed: StatusBarNotification) {
    if (decider.removed(removed.key)) stopRing()
  }

  private fun stopRing() {
    if (ringKind == null) return
    val ticket = ringTicket
    ringKind = null
    stops.execute { ask("stop", null, ticket) }
  }

  /** False when OpenHoop was stopped before it answered. The unstable client keeps Android from stopping this app along with it. */
  private fun ask(method: String, kind: Kind?, ticket: Long): Boolean =
    try {
      contentResolver.acquireUnstableContentProviderClient(OPENHOOP)?.use { openHoop ->
        openHoop.call(method, kind?.id, Bundle().apply { putLong("ticket", ticket) })
      }
      true
    } catch (error: DeadObjectException) {
      false
    } catch (error: SecurityException) {
      // OpenHoop is signed with another key.
      true
    }

  private fun phoneInUse(): Boolean =
    inUse(
      screenOn = getSystemService(PowerManager::class.java).isInteractive,
      locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked,
      screenOnAt = screenOnAt,
      nowMs = SystemClock.elapsedRealtime(),
    )

  private fun callTypeOf(notification: Notification): Int? =
    try {
      notification.extras.getInt(CALL_TYPE, 0).takeIf { it != 0 }
    } catch (error: BadParcelableException) {
      // Before Android 13 one value of a class only the sending app knows makes all extras unreadable.
      null
    }

  private fun noteOf(posted: StatusBarNotification, rankings: RankingMap): Note {
    val notification = posted.notification
    val ranking = Ranking()
    val ranked = rankings.getRanking(posted.key, ranking)
    return Note(
      key = posted.key,
      pkg = posted.packageName,
      category = notification.category,
      callType = callTypeOf(notification),
      fullScreen = notification.fullScreenIntent != null || notification.flags and FULL_SCREEN_REFUSED != 0,
      foregroundService = notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0,
      ongoing = posted.isOngoing,
      groupSummary = notification.flags and Notification.FLAG_GROUP_SUMMARY != 0,
      onlyAlertOnce = notification.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0,
      importance = if (ranked) ranking.importance else 0,
      silent = isSilent(notification.flags, notification.group, notification.groupAlertBehavior == Notification.GROUP_ALERT_SUMMARY),
      passesDnd = ranked && ranking.matchesInterruptionFilter(),
    )
  }
}
