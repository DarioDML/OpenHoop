package app.openhoop.phonebuzz

import android.content.Context
import android.os.PowerManager
import android.os.SystemClock

private const val PREFS = "openhoop_phone_buzz"
private const val KEY_SETTINGS = "settings"
private const val AWAKE_MS = 75_000L

/** The one buzzer of this process, shared by the add-on's requests and the app's own test. */
internal object PhoneBuzzer {
  private var address = ""
  private lateinit var app: Context
  private val buzzer = Buzzer({ GattBandLink(app, address) }, SystemClock::elapsedRealtime)

  var held: Boolean by buzzer::held

  fun play(context: Context, kind: BuzzKind, ticket: Long): BuzzResult {
    val settings = read(context) ?: return BuzzResult.OFF
    synchronized(this) {
      app = context.applicationContext
      address = settings.address
    }
    val awake = context.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "openhoop:phone-buzz")
    awake.acquire(AWAKE_MS)
    try {
      return buzzer.play(settings, kind, ticket)
    } finally {
      if (awake.isHeld) awake.release()
    }
  }

  fun stop(ticket: Long) = buzzer.stop(ticket)

  fun save(context: Context, json: String): Boolean {
    if (BuzzSettings.parse(json) == null) return false
    prefs(context).edit().putString(KEY_SETTINGS, json).apply()
    return true
  }

  fun clear(context: Context) = prefs(context).edit().clear().apply()

  private fun read(context: Context): BuzzSettings? = prefs(context).getString(KEY_SETTINGS, null)?.let(BuzzSettings::parse)

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
