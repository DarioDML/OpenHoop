package app.openhoop.stealth

import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Context
import android.content.SharedPreferences
import android.graphics.drawable.Icon
import android.os.Build
import androidx.annotation.RequiresApi
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.function.Consumer

private const val CHANGE = "onChange"

class StealthToggleModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private var watched: SharedPreferences? = null
  private var listener: SharedPreferences.OnSharedPreferenceChangeListener? = null

  private fun stopWatching() {
    listener?.let { watched?.unregisterOnSharedPreferenceChangeListener(it) }
    listener = null
    watched = null
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun requestTile(promise: Promise) {
    val manager = context.getSystemService(StatusBarManager::class.java)
    if (manager == null) {
      promise.resolve("unsupported")
      return
    }
    manager.requestAddTileService(
      ComponentName(context, StealthTileService::class.java),
      StealthStore.label(context, "tile", context.getString(R.string.openhoop_stealth_label)),
      Icon.createWithResource(context, R.drawable.openhoop_stealth_tile),
      context.mainExecutor,
      Consumer { result ->
        promise.resolve(
          when (result) {
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "added"
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "alreadyAdded"
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "notAdded"
            else -> "failed"
          },
        )
      },
    )
  }

  override fun definition() = ModuleDefinition {
    Name("StealthToggle")

    Events(CHANGE)

    OnStartObserving {
      val next = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == KEY_CHANGED_AT) sendEvent(CHANGE, emptyMap<String, Any>())
      }
      stopWatching()
      val prefs = StealthStore.prefs(context)
      prefs.registerOnSharedPreferenceChangeListener(next)
      listener = next
      watched = prefs
    }

    OnStopObserving {
      stopWatching()
    }

    // Without this the preferences outlive the app context, and the quick settings tile crashes the app after it was closed.
    OnDestroy {
      stopWatching()
    }

    Function("state") {
      StealthStore.read(context)?.let { mapOf("enabled" to it.enabled, "changedAt" to it.changedAt.toDouble(), "hidden" to it.hidden) }
    }

    Function("set") { enabled: Boolean, changedAt: Double, hidden: String ->
      StealthStore.write(context, enabled, changedAt.toLong(), hidden.take(200))
    }

    Function("setLabels") { labels: Map<String, String> ->
      StealthStore.saveLabels(context, labels)
      StealthStore.publishShortcut(context)
    }

    Function("canAddTile") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
    }

    AsyncFunction("addTile") { promise: Promise ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) requestTile(promise) else promise.resolve("unsupported")
    }
  }
}
