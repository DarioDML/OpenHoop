package app.openhoop.phonebuzz

import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock

private const val GIVE_UP_MS = 20_000L
private const val RING_MS = 30_000L
private const val WRIST_WAIT_MS = 1_000L
private const val LISTEN_MS = 250L
private const val LINK_PAUSE_MS = 500L
private const val MAX_LINKS = 10
private const val TYPE_AT = 8
private const val SEQUENCE_AT = 9
private const val COMMAND_AT = 10
private const val ORIGIN_AT = 11
private const val RESULT_AT = 12
private const val COMMAND_REPLY = 36
private const val SUCCESS = 1
private const val EVENT = 48

internal interface BandLink {
  fun open(timeoutMs: Long): Boolean
  fun write(frame: ByteArray): Boolean

  /** The next message from the band, or null when none came in time. */
  fun next(timeoutMs: Long): ByteArray?
  fun close()
}

/** Null means one buzz; otherwise the buzz repeats at this pace while the phone rings. */
internal enum class BuzzKind(val id: String, val everyMs: Long?) {
  CALL("call", 3_000L),
  ALARM("alarm", 6_000L),
  APP("app", null);

  companion object {
    fun of(id: String?): BuzzKind? = entries.find { it.id == id }
  }
}

internal enum class BuzzResult(val id: String) {
  PLAYED("played"),
  SILENCED("silenced"),
  STOPPED("stopped"),
  OFF_WRIST("off-wrist"),
  BUSY("busy"),
  HELD("held"),
  NO_BAND("no-band"),
  OFF("off"),
}

private fun ByteArray.byteAt(index: Int): Int = if (index < size) this[index].toInt() and 0xff else -1

internal class Buzzer(private val newLink: () -> BandLink, private val now: () -> Long) {
  /** True while something else needs the band to itself, such as an ECG. */
  @Volatile
  var held = false

  @Volatile
  private var stoppedUpTo = 0L
  private val turn = ReentrantLock()

  /** Ends the ring with this ticket and any before it, also when its buzz has yet to start. */
  fun stop(ticket: Long) {
    stoppedUpTo = maxOf(stoppedUpTo, ticket)
  }

  /** Blocks until the buzz or the ring is over. Tickets grow with every request. */
  fun play(settings: BuzzSettings, kind: BuzzKind, ticket: Long): BuzzResult {
    if (held) return BuzzResult.HELD
    val waitMs = if (kind.everyMs == null) 0L else GIVE_UP_MS
    val deadline = now() + GIVE_UP_MS
    if (!turn.tryLock(waitMs, TimeUnit.MILLISECONDS)) return BuzzResult.BUSY
    try {
      val ring = kind.everyMs?.let { Ring(if (kind == BuzzKind.ALARM) settings.alarm else settings.call, it) }
      repeat(MAX_LINKS) {
        val link = newLink()
        try {
          overOneLink(link, settings, ring, ticket, ring?.endsAt ?: deadline)?.let { result -> return result }
          link.next(LINK_PAUSE_MS)
        } finally {
          link.close()
        }
      }
      return BuzzResult.NO_BAND
    } finally {
      turn.unlock()
    }
  }

  /** What is left of a ring when the link drops, so the next link goes on where this one stopped. */
  private class Ring(val frame: ByteArray, val everyMs: Long) {
    var endsAt: Long? = null
    var nextBuzz = 0L
  }

  /** Null when the link was lost with time left to try another. */
  private fun overOneLink(link: BandLink, settings: BuzzSettings, ring: Ring?, ticket: Long, until: Long): BuzzResult? {
    interruption(ticket)?.let { return it }
    val timeoutMs = until - now()
    if (timeoutMs <= 0) return BuzzResult.NO_BAND
    if (!link.open(timeoutMs)) return if (now() < until) null else BuzzResult.NO_BAND
    if (ring?.endsAt == null && !onWrist(link, settings)) return BuzzResult.OFF_WRIST
    interruption(ticket)?.let { return it }
    if (now() > until) return BuzzResult.NO_BAND
    if (ring == null) return if (link.write(settings.app)) BuzzResult.PLAYED else BuzzResult.NO_BAND
    return ring(link, settings, ring, ticket)
  }

  private fun ring(link: BandLink, settings: BuzzSettings, ring: Ring, ticket: Long): BuzzResult? {
    while (true) {
      val time = now()
      val endsAt = ring.endsAt ?: time + RING_MS
      if (time >= endsAt) return BuzzResult.PLAYED
      if (time >= ring.nextBuzz) {
        if (!link.write(ring.frame)) return null
        ring.endsAt = endsAt
        ring.nextBuzz = time + ring.everyMs
      }
      val message = link.next(minOf(LISTEN_MS, ring.nextBuzz - now(), endsAt - now()).coerceAtLeast(1))
      val over = if (isDoubleTap(message, settings)) BuzzResult.SILENCED else interruption(ticket)
      if (over != null) {
        link.write(settings.stop)
        return over
      }
    }
  }

  private fun interruption(ticket: Long): BuzzResult? =
    when {
      ticket <= stoppedUpTo -> BuzzResult.STOPPED
      held -> BuzzResult.HELD
      else -> null
    }

  private fun onWrist(link: BandLink, settings: BuzzSettings): Boolean {
    if (!link.write(settings.hello)) return true
    val until = now() + WRIST_WAIT_MS
    while (now() < until) {
      val message = link.next(until - now()) ?: continue
      if (isHelloReply(message, settings)) return message.byteAt(settings.wristAt) != 0
    }
    return true
  }

  /** The band first sends a "pending" reply full of zeros, which would read as off the wrist. */
  private fun isHelloReply(message: ByteArray, settings: BuzzSettings): Boolean =
    message.byteAt(TYPE_AT) == COMMAND_REPLY &&
      message.byteAt(COMMAND_AT) == settings.hello.byteAt(COMMAND_AT) &&
      message.byteAt(ORIGIN_AT) == settings.hello.byteAt(SEQUENCE_AT) &&
      message.byteAt(RESULT_AT) == SUCCESS

  private fun isDoubleTap(message: ByteArray?, settings: BuzzSettings): Boolean =
    message != null && message.byteAt(TYPE_AT) == EVENT && message.byteAt(settings.eventAt) == settings.doubleTap
}
