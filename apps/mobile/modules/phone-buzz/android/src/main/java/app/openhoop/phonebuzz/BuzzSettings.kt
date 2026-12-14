package app.openhoop.phonebuzz

import org.json.JSONException
import org.json.JSONObject

/** One write carries at most this much at the MTU the band accepts; it ignores a message split over two. */
internal const val MAX_FRAME_BYTES = 244

private val ADDRESS = Regex("^([0-9A-F]{2}:){5}[0-9A-F]{2}$")
private val HEX = Regex("^([0-9a-fA-F]{2})+$")

internal class BuzzSettings(
  val address: String,
  val hello: ByteArray,
  val call: ByteArray,
  val alarm: ByteArray,
  val app: ByteArray,
  val stop: ByteArray,
  val wristAt: Int,
  val eventAt: Int,
  val doubleTap: Int,
) {
  companion object {
    fun parse(json: String): BuzzSettings? =
      try {
        val root = JSONObject(json)
        val messages = root.getJSONObject("messages")
        val address = root.getString("address").uppercase()
        require(ADDRESS.matches(address))
        BuzzSettings(
          address = address,
          hello = frame(messages, "hello"),
          call = frame(messages, "call"),
          alarm = frame(messages, "alarm"),
          app = frame(messages, "app"),
          stop = frame(messages, "stop"),
          wristAt = position(messages, "wristAt"),
          eventAt = position(messages, "eventAt"),
          doubleTap = position(messages, "doubleTap"),
        )
      } catch (error: JSONException) {
        null
      } catch (error: IllegalArgumentException) {
        null
      }

    private fun frame(messages: JSONObject, name: String): ByteArray {
      val hex = messages.getString(name)
      require(HEX.matches(hex) && hex.length <= MAX_FRAME_BYTES * 2)
      return ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }

    private fun position(messages: JSONObject, name: String): Int = messages.getInt(name).also { require(it in 0..255) }
  }
}
