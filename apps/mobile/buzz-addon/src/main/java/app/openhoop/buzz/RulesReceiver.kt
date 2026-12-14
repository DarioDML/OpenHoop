package app.openhoop.buzz

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

private const val PREFS = "rules"
private const val KEY_RULES = "rules"

internal object RulesStore {
  fun read(context: Context): Rules = prefs(context).getString(KEY_RULES, null)?.let(Rules::parse) ?: Rules.OFF

  fun write(context: Context, json: String) = prefs(context).edit().putString(KEY_RULES, json).apply()

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}

/** Only apps signed with OpenHoop's key can reach this; see the permission in the manifest. */
class RulesReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    RulesStore.write(context, intent.getStringExtra("rules") ?: return)
  }
}
