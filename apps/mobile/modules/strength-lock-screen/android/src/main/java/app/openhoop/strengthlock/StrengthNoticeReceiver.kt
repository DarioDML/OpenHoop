package app.openhoop.strengthlock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class StrengthNoticeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    when (intent.action) {
      StrengthNotice.ACTION_SET_DONE -> if (!StrengthLockScreenModule.emit("setDone")) StrengthNotice.end(app)
      StrengthNotice.ACTION_SKIP_REST -> if (!StrengthLockScreenModule.emit("skipRest")) StrengthNotice.end(app)
      StrengthNotice.ACTION_REST_END -> if (StrengthNotice.restEnded(app)) StrengthLockScreenModule.emit("restEnd")
    }
  }
}
