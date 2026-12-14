package app.openhoop.phonebuzz

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.pm.PackageInfoCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal const val ADD_ON = "app.openhoop.buzz"
private const val LISTENER = "$ADD_ON.BuzzListener"
private const val RULES_RECEIVER = "$ADD_ON.RulesReceiver"
private const val RULES_ACTION = "$ADD_ON.RULES"

class PhoneBuzzModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun open(intent: Intent): Boolean =
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (error: ActivityNotFoundException) {
      false
    }

  private fun addOn(): Map<String, Any> {
    val packages = context.packageManager
    val info =
      try {
        packages.getPackageInfo(ADD_ON, 0)
      } catch (error: PackageManager.NameNotFoundException) {
        null
      }
    return mapOf(
      "installed" to (info != null),
      "versionCode" to (info?.let(PackageInfoCompat::getLongVersionCode)?.toDouble() ?: 0.0),
      "sameKey" to (packages.checkSignatures(context.packageName, ADD_ON) == PackageManager.SIGNATURE_MATCH),
      "access" to (ADD_ON in NotificationManagerCompat.getEnabledListenerPackages(context)),
    )
  }

  private fun openAccessSettings(): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val detail = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, ComponentName(ADD_ON, LISTENER).flattenToString())
      if (open(detail)) return true
    }
    return open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
  }

  override fun definition() = ModuleDefinition {
    Name("PhoneBuzz")

    Function("configure") { json: String -> PhoneBuzzer.save(context, json) }

    Function("clear") { PhoneBuzzer.clear(context) }

    Function("setHeld") { held: Boolean -> PhoneBuzzer.held = held }

    Function("sendRules") { json: String ->
      context.sendBroadcast(
        Intent(RULES_ACTION)
          .setComponent(ComponentName(ADD_ON, RULES_RECEIVER))
          .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES)
          .putExtra("rules", json),
      )
    }

    Function("addOn") { addOn() }

    AsyncFunction("apps") Coroutine { -> withContext(Dispatchers.IO) { InstalledApps.list(context) } }

    AsyncFunction("test") Coroutine { ->
      withContext(Dispatchers.IO) { PhoneBuzzer.play(context, BuzzKind.APP, SystemClock.elapsedRealtime()).id }
    }

    Function("openAccessSettings") { openAccessSettings() }

    Function("openAppInfo") { open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$ADD_ON"))) }

    Function("removeAddOn") { open(Intent(Intent.ACTION_DELETE, Uri.parse("package:$ADD_ON"))) }
  }
}
