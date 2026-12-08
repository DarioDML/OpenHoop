package app.openhoop.stealth

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.service.quicksettings.TileService
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

internal const val PREFS = "openhoop_stealth"
internal const val KEY_CHANGED_AT = "changedAt"
private const val KEY_ENABLED = "enabled"
private const val KEY_HIDDEN = "hidden"
private const val KEY_LABEL = "label."
private const val SHORTCUT_ID = "stealth"
internal val LABEL_KEYS = setOf("tile", "on", "off", "toastOn", "toastOff", "shortcut", "shortcutLong")

internal data class StealthState(val enabled: Boolean, val changedAt: Long, val hidden: String)

internal object StealthStore {
  fun prefs(context: Context): SharedPreferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun read(context: Context): StealthState? {
    val prefs = prefs(context)
    if (!prefs.contains(KEY_CHANGED_AT)) return null
    return StealthState(prefs.getBoolean(KEY_ENABLED, false), prefs.getLong(KEY_CHANGED_AT, 0L), prefs.getString(KEY_HIDDEN, "") ?: "")
  }

  fun write(context: Context, enabled: Boolean, changedAt: Long, hidden: String) {
    prefs(context).edit().putBoolean(KEY_ENABLED, enabled).putLong(KEY_CHANGED_AT, changedAt).putString(KEY_HIDDEN, hidden).apply()
    afterChange(context)
  }

  fun toggle(context: Context): Boolean {
    val current = read(context)
    val next = current?.enabled != true
    write(context, next, System.currentTimeMillis(), current?.hidden ?: "")
    return next
  }

  fun label(context: Context, key: String, fallback: String): String = prefs(context).getString(KEY_LABEL + key, null) ?: fallback

  fun saveLabels(context: Context, labels: Map<String, String>) {
    val editor = prefs(context).edit()
    for ((key, value) in labels) if (key in LABEL_KEYS) editor.putString(KEY_LABEL + key, value.take(40))
    editor.apply()
  }

  fun publishShortcut(context: Context) {
    val name = context.getString(R.string.openhoop_stealth_label)
    val shortcut = ShortcutInfoCompat.Builder(context, SHORTCUT_ID)
      .setShortLabel(label(context, "shortcut", name))
      .setLongLabel(label(context, "shortcutLong", name))
      .setIcon(IconCompat.createWithResource(context, R.drawable.openhoop_stealth_shortcut))
      .setIntent(Intent(context, StealthShortcutActivity::class.java).setAction(Intent.ACTION_VIEW))
      .build()
    ShortcutManagerCompat.pushDynamicShortcut(context, shortcut)
  }

  private fun afterChange(context: Context) {
    try {
      TileService.requestListeningState(context, ComponentName(context, StealthTileService::class.java))
    } catch (error: IllegalArgumentException) {
      // The tile is optional; some system UIs refuse the request.
    }
    refreshWidgets(context)
  }

  private fun refreshWidgets(context: Context) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    for (info in manager.getInstalledProvidersForPackage(context.packageName, null)) {
      val ids = manager.getAppWidgetIds(info.provider)
      if (ids.isEmpty()) continue
      context.sendBroadcast(
        Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).setComponent(info.provider).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids),
      )
    }
  }
}
