package app.openhoop.strengthlock

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.lang.ref.WeakReference

private const val ON_ACTION = "onAction"

class StrengthContent : Record {
  @Field var sessionName: String = ""
  @Field var title: String = ""
  @Field var line: String = ""
  @Field var restState: String = "idle"
  @Field var restEndsAtMs: Double = 0.0
  @Field var restOverLabel: String = ""
  @Field var setDoneLabel: String? = null
  @Field var skipRestLabel: String? = null
  @Field var channelName: String = ""
  @Field var elapsedFromMs: Double = 0.0

  fun toNotice(): Notice = Notice(sessionName, title, line, restState, restEndsAtMs.toLong(), restOverLabel, setDoneLabel, skipRestLabel, channelName, elapsedFromMs.toLong())
}

class StrengthLockScreenModule : Module() {
  companion object {
    private var current = WeakReference<StrengthLockScreenModule>(null)

    internal fun emit(action: String): Boolean {
      val module = current.get() ?: return false
      if (!module.observed) return false
      module.sendEvent(ON_ACTION, mapOf("action" to action, "token" to ""))
      return true
    }
  }

  @Volatile private var observed = false

  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("StrengthLockScreen")

    Events(ON_ACTION)

    OnCreate {
      current = WeakReference(this@StrengthLockScreenModule)
      appContext.reactContext?.applicationContext?.let { StrengthNotice.end(it) }
    }

    OnDestroy {
      appContext.reactContext?.applicationContext?.let { StrengthNotice.end(it) }
    }

    OnStartObserving { observed = true }

    OnStopObserving { observed = false }

    Function("isSupported") {
      NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    AsyncFunction("show") { content: StrengthContent ->
      StrengthNotice.show(context, content.toNotice())
    }

    AsyncFunction("end") {
      StrengthNotice.end(context)
    }

    Function("ack") { _: String ->
      StrengthNotice.releaseWake()
    }
  }
}
