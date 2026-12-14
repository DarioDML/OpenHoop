package app.openhoop.buzz

import org.json.JSONException
import org.json.JSONObject

private const val MINUTES_PER_DAY = 24 * 60

internal data class Rules(
  val on: Boolean,
  val calls: Boolean,
  val callsInQuiet: Boolean,
  val alarms: Boolean,
  val apps: Set<String>,
  val quietStart: Int,
  val quietEnd: Int,
) {
  fun isQuiet(minuteOfDay: Int): Boolean =
    if (quietStart <= quietEnd) minuteOfDay in quietStart until quietEnd else minuteOfDay >= quietStart || minuteOfDay < quietEnd

  companion object {
    val OFF = Rules(on = false, calls = false, callsInQuiet = false, alarms = false, apps = emptySet(), quietStart = 0, quietEnd = 0)

    fun parse(json: String): Rules =
      try {
        val root = JSONObject(json)
        val apps = root.getJSONArray("apps")
        Rules(
          on = root.getBoolean("on"),
          calls = root.getBoolean("calls"),
          callsInQuiet = root.getBoolean("callsInQuiet"),
          alarms = root.getBoolean("alarms"),
          apps = List(apps.length(), apps::getString).toSet(),
          quietStart = minute(root, "quietStart"),
          quietEnd = minute(root, "quietEnd"),
        )
      } catch (error: JSONException) {
        OFF
      } catch (error: IllegalArgumentException) {
        OFF
      }

    private fun minute(root: JSONObject, name: String): Int = root.getInt(name).also { require(it in 0 until MINUTES_PER_DAY) }
  }
}
