package app.openhoop.addons

import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.pm.PackageInfoCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val CHANGE = "onChange"

class AddOnsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private var watching: Context? = null

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      sendEvent(CHANGE, emptyMap<String, Any>())
    }
  }

  private fun startWatching() {
    stopWatching()
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_PACKAGE_ADDED)
      addAction(Intent.ACTION_PACKAGE_REPLACED)
      addAction(Intent.ACTION_PACKAGE_REMOVED)
      addDataScheme("package")
    }
    val target = context
    ContextCompat.registerReceiver(target, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    watching = target
  }

  private fun stopWatching() {
    watching?.unregisterReceiver(receiver)
    watching = null
  }

  private fun open(intent: Intent): Boolean =
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (error: ActivityNotFoundException) {
      false
    }

  private fun status(packageName: String): Map<String, Any> {
    val packages = context.packageManager
    val info =
      try {
        packages.getPackageInfo(packageName, 0)
      } catch (error: PackageManager.NameNotFoundException) {
        null
      }
    return mapOf(
      "installed" to (info != null),
      "versionCode" to (info?.let(PackageInfoCompat::getLongVersionCode)?.toDouble() ?: 0.0),
      "versionName" to (info?.versionName ?: ""),
      "sameKey" to (packages.checkSignatures(context.packageName, packageName) == PackageManager.SIGNATURE_MATCH),
      "notificationAccess" to (packageName in NotificationManagerCompat.getEnabledListenerPackages(context)),
    )
  }

  private fun openNotificationAccess(packageName: String, listener: String): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val detail = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, ComponentName(packageName, listener).flattenToString())
      if (open(detail)) return true
    }
    return open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
  }

  override fun definition() = ModuleDefinition {
    Name("AddOns")

    Events(CHANGE)

    OnStartObserving { startWatching() }

    OnStopObserving { stopWatching() }

    OnDestroy { stopWatching() }

    Function("status") { packageName: String -> status(packageName) }

    Function("openNotificationAccess") { packageName: String, listener: String -> openNotificationAccess(packageName, listener) }

    Function("openAppInfo") { packageName: String -> open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }

    Function("remove") { packageName: String -> open(Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName"))) }
  }
}
