package app.openhoop.buzz

private const val INCOMING = 1
private const val DEFAULT_IMPORTANCE = 3
private const val APP_PAUSE_MS = 60_000L
private const val RING_FORGOTTEN_MS = 30_000L
private const val FLAG_SILENT = 0x20000
private const val SILENT_GROUP = "silent"
private const val SCREEN_LIT_BY_RING_MS = 3_000L
private const val SAMSUNG_CLOCK = "com.sec.android.app.clockpackage"
private val OWN = setOf("app.openhoop.mobile", "app.openhoop.buzz")

internal enum class Kind(val id: String) { CALL("call"), ALARM("alarm"), APP("app") }

/** A ringing phone lights its own screen, so without a lock screen only a screen that was on before counts as in use. */
internal fun inUse(screenOn: Boolean, locked: Boolean, screenOnAt: Long, nowMs: Long): Boolean =
  screenOn && !locked && nowMs - screenOnAt >= SCREEN_LIT_BY_RING_MS

/** Android 16 marks a silent notification with a flag; before that, apps put it in a group called "silent" where only the summary may alert. */
internal fun isSilent(flags: Int, group: String?, onlySummaryAlerts: Boolean): Boolean =
  flags and FLAG_SILENT != 0 || (onlySummaryAlerts && group == SILENT_GROUP)

/** What the add-on looks at in a notification. Title and text are not in here on purpose. */
internal data class Note(
  val key: String,
  val pkg: String,
  val category: String?,
  val callType: Int?,
  val fullScreen: Boolean,
  val foregroundService: Boolean,
  val ongoing: Boolean,
  val groupSummary: Boolean,
  val onlyAlertOnce: Boolean,
  val importance: Int,
  val silent: Boolean,
  val passesDnd: Boolean,
)

internal class Decider {
  private class Ring(val note: Note, val sinceMs: Long)

  private var ring: Ring? = null
  private val seen = mutableSetOf<String>()
  private val lastAppBuzz = mutableMapOf<String, Long>()

  /** The buzz this notification deserves, or null for none. */
  fun posted(note: Note, rules: Rules, phoneInUse: Boolean, minuteOfDay: Int, nowMs: Long): Kind? {
    if (note.pkg in OWN) return null
    val repeated = !seen.add(note.key)
    if (!rules.on || phoneInUse || !note.passesDnd) return null
    val kind =
      when {
        rings(note, "call") -> Kind.CALL.takeIf { rules.calls && (rules.callsInQuiet || !rules.isQuiet(minuteOfDay)) }
        rings(note, "alarm") -> Kind.ALARM.takeIf { rules.alarms }
        else -> Kind.APP.takeIf { buzzesAsApp(note, rules, repeated, minuteOfDay, nowMs) }
      } ?: return null
    if (kind == Kind.APP) {
      lastAppBuzz[note.pkg] = nowMs
      return kind
    }
    val current = ring
    if (current != null && (current.note.key == note.key || nowMs - current.sinceMs < RING_FORGOTTEN_MS)) return null
    ring = Ring(note, nowMs)
    return kind
  }

  /** True when this notification shows that the phone stopped ringing: a call was answered or an alarm was put off. */
  fun endsRing(note: Note): Boolean {
    val ringing = ring?.note ?: return false
    val answered = note.category == "call" && ringing.category == "call" && note.pkg == ringing.pkg
    if (!answered && note.key != ringing.key) return false
    if (rings(note, ringing.category)) return false
    ring = null
    return true
  }

  fun removed(key: String): Boolean {
    seen.remove(key)
    if (ring?.note?.key != key) return false
    ring = null
    return true
  }

  fun reset() {
    ring = null
    seen.clear()
  }

  private fun rings(note: Note, category: String?): Boolean =
    note.category == category &&
      when {
        category == "call" && note.callType != null -> note.callType == INCOMING
        category == "alarm" && note.pkg == SAMSUNG_CLOCK -> note.fullScreen || note.foregroundService
        else -> note.fullScreen
      }

  private fun buzzesAsApp(note: Note, rules: Rules, repeated: Boolean, minuteOfDay: Int, nowMs: Long): Boolean {
    val last = lastAppBuzz[note.pkg]
    return note.pkg in rules.apps &&
      !note.ongoing &&
      !note.groupSummary &&
      note.importance >= DEFAULT_IMPORTANCE &&
      !note.silent &&
      !(repeated && note.onlyAlertOnce) &&
      !rules.isQuiet(minuteOfDay) &&
      (last == null || nowMs - last >= APP_PAUSE_MS)
  }
}
