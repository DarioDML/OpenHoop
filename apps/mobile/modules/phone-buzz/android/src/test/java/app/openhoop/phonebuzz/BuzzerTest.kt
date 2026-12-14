package app.openhoop.phonebuzz

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val HELLO_COMMAND = 0x91
private const val WRIST_AT = 20
private const val EVENT_AT = 10

private fun message(sequence: Int, command: Int) = ByteArray(16).also {
  it[8] = 35
  it[9] = sequence.toByte()
  it[10] = command.toByte()
}

private val SETTINGS = BuzzSettings(
  address = "02:00:00:00:00:01",
  hello = message(0xf0, HELLO_COMMAND),
  call = message(0xf1, 19),
  alarm = message(0xf2, 19),
  app = message(0xf3, 19),
  stop = message(0xf4, 122),
  wristAt = WRIST_AT,
  eventAt = EVENT_AT,
  doubleTap = 14,
)

private const val SUCCESS = 1
private const val PENDING = 2

private fun helloReply(wrist: Int, result: Int = SUCCESS) = ByteArray(24).also {
  it[8] = 36
  it[10] = HELLO_COMMAND.toByte()
  it[11] = 0xf0.toByte()
  it[12] = result.toByte()
  it[WRIST_AT] = wrist.toByte()
}

private fun event(number: Int) = ByteArray(24).also {
  it[8] = 48
  it[EVENT_AT] = number.toByte()
}

private class FakeLink(private val wrist: Int? = 1, private val opens: Boolean = true, private val openMs: Long = 400) : BandLink {
  var now = 1_000L
  val written = mutableListOf<Pair<Long, String>>()
  val events = mutableMapOf<Long, () -> ByteArray?>()
  var silentAboutWrist = false
  var opened = 0
  var closed = 0
  var accepts = true
  var comesBack = true
  var onReopen: () -> Unit = {}
  private val replies = ArrayDeque<ByteArray>()

  override fun open(timeoutMs: Long): Boolean {
    opened += 1
    if (opened > 1) onReopen()
    if (comesBack) accepts = true
    now += if (opens) openMs else timeoutMs
    return opens && openMs <= timeoutMs
  }

  override fun write(frame: ByteArray): Boolean {
    if (!accepts) return false
    val name = when (frame) {
      SETTINGS.hello -> "hello"
      SETTINGS.call -> "call"
      SETTINGS.alarm -> "alarm"
      SETTINGS.app -> "app"
      SETTINGS.stop -> "stop"
      else -> "?"
    }
    // The band first says it is working on it, with nothing but zeros where the answer comes.
    if (name == "hello" && !silentAboutWrist && wrist != null) replies += listOf(helloReply(0, PENDING), helloReply(wrist))
    written += now to name
    return true
  }

  override fun next(timeoutMs: Long): ByteArray? {
    replies.removeFirstOrNull()?.let { return it }
    val due = events.keys.filter { it <= now + timeoutMs }.minOrNull()
    if (due != null) {
      now = maxOf(now, due)
      return events.remove(due)!!()
    }
    now += timeoutMs
    return null
  }

  override fun close() {
    closed += 1
  }

  fun names() = written.map { it.second }
  fun times(name: String) = written.filter { it.second == name }.map { it.first }
}

class BuzzerTest {
  private fun buzzer(link: FakeLink) = Buzzer({ link }, { link.now })

  @Test
  fun anAppBuzzesOnceAndLetsGo() {
    val link = FakeLink()
    assertEquals(BuzzResult.PLAYED, buzzer(link).play(SETTINGS, BuzzKind.APP, 1))
    assertEquals(listOf("hello", "app"), link.names())
    assertEquals(1, link.closed)
  }

  @Test
  fun aBandOffTheWristStaysStill() {
    val link = FakeLink(wrist = 0)
    assertEquals(BuzzResult.OFF_WRIST, buzzer(link).play(SETTINGS, BuzzKind.CALL, 1))
    assertEquals(listOf("hello"), link.names())
    assertEquals(1, link.closed)
  }

  @Test
  fun noAnswerAboutTheWristCountsAsWorn() {
    val link = FakeLink(wrist = null)
    assertEquals(BuzzResult.PLAYED, buzzer(link).play(SETTINGS, BuzzKind.APP, 1))
    assertEquals(1_000L, link.times("app").single() - link.times("hello").single())
  }

  @Test
  fun anAnswerToAnotherClientSaysNothingAboutTheWrist() {
    val link = FakeLink(wrist = null)
    link.events[1_450L] = { helloReply(0).also { it[11] = 5 } }
    assertEquals(BuzzResult.PLAYED, buzzer(link).play(SETTINGS, BuzzKind.APP, 1))
  }

  @Test
  fun aCallRepeatsEveryThreeSecondsForHalfAMinute() {
    val link = FakeLink()
    assertEquals(BuzzResult.PLAYED, buzzer(link).play(SETTINGS, BuzzKind.CALL, 1))
    val times = link.times("call")
    assertEquals(10, times.size)
    assertEquals(List(9) { 3_000L }, times.zipWithNext { a, b -> b - a })
    assertEquals(30_000L, link.now - times.first())
    assertFalse("stop" in link.names())
  }

  @Test
  fun anAlarmRepeatsEverySixSeconds() {
    val link = FakeLink()
    buzzer(link).play(SETTINGS, BuzzKind.ALARM, 1)
    assertEquals(List(4) { 6_000L }, link.times("alarm").zipWithNext { a, b -> b - a })
  }

  @Test
  fun aDoubleTapSilencesACall() {
    val link = FakeLink()
    link.events[5_000L] = { event(14) }
    assertEquals(BuzzResult.SILENCED, buzzer(link).play(SETTINGS, BuzzKind.CALL, 1))
    assertEquals(listOf("hello", "call", "call", "stop"), link.names())
    assertEquals(1, link.closed)
  }

  @Test
  fun otherEventsChangeNothing() {
    val link = FakeLink()
    link.events[5_000L] = { event(60) }
    assertEquals(BuzzResult.PLAYED, buzzer(link).play(SETTINGS, BuzzKind.CALL, 1))
  }

  @Test
  fun anEndedCallStopsTheBuzz() {
    val link = FakeLink()
    val buzzer = buzzer(link)
    link.events[5_000L] = { buzzer.stop(7); null }
    assertEquals(BuzzResult.STOPPED, buzzer.play(SETTINGS, BuzzKind.CALL, 7))
    assertEquals("stop", link.names().last())
    assertTrue(link.times("stop").single() - 5_000L <= 250)
  }

  @Test
  fun aCallThatEndedBeforeTheBandWasReachedNeverBuzzes() {
    val link = FakeLink()
    val buzzer = buzzer(link)
    buzzer.stop(7)
    assertEquals(BuzzResult.STOPPED, buzzer.play(SETTINGS, BuzzKind.CALL, 7))
    assertFalse("call" in link.names())
  }

  @Test
  fun anOldStopDoesNotEndTheNextCall() {
    val link = FakeLink()
    val buzzer = buzzer(link)
    buzzer.stop(7)
    assertEquals(BuzzResult.PLAYED, buzzer.play(SETTINGS, BuzzKind.CALL, 8))
  }

  @Test
  fun aBandOutOfReachIsGivenUpWithinTwentySeconds() {
    val link = FakeLink(opens = false)
    assertEquals(BuzzResult.NO_BAND, buzzer(link).play(SETTINGS, BuzzKind.CALL, 1))
    assertEquals(21_000L, link.now)
    assertEquals(1, link.closed)
  }

  @Test
  fun aBuzzThatCouldOnlyComeTooLateIsDropped() {
    val link = FakeLink(wrist = null, openMs = 19_500)
    assertEquals(BuzzResult.NO_BAND, buzzer(link).play(SETTINGS, BuzzKind.APP, 1))
    assertFalse("app" in link.names())
  }

  @Test
  fun aLostLinkIsOpenedAgainAndTheRingGoesOn() {
    val link = FakeLink()
    link.events[5_000L] = { link.accepts = false; null }
    assertEquals(BuzzResult.PLAYED, buzzer(link).play(SETTINGS, BuzzKind.CALL, 1))
    val times = link.times("call")
    assertEquals(2, link.opened)
    assertEquals(2, link.closed)
    assertEquals(listOf("hello"), link.names().filter { it != "call" })
    assertTrue(times.zipWithNext { a, b -> b - a }.all { it in 3_000L..5_000L })
    assertEquals(30_000L, link.now - times.first())
  }

  @Test
  fun aLinkThatIsLostBeforeTheFirstBuzzIsOpenedAgain() {
    val link = FakeLink()
    link.events[1_400L] = { link.accepts = false; helloReply(1) }
    link.silentAboutWrist = true
    assertEquals(BuzzResult.PLAYED, buzzer(link).play(SETTINGS, BuzzKind.ALARM, 1))
    assertEquals(2, link.opened)
  }

  @Test
  fun aLinkThatKeepsFailingIsGivenUp() {
    val link = FakeLink()
    link.comesBack = false
    link.events[5_000L] = { link.accepts = false; null }
    assertEquals(BuzzResult.NO_BAND, buzzer(link).play(SETTINGS, BuzzKind.CALL, 1))
    assertTrue(link.opened in 2..12)
    assertEquals(link.opened, link.closed)
  }

  @Test
  fun aCallThatEndsWhileTheLinkIsLostStaysStill() {
    val link = FakeLink()
    val buzzer = buzzer(link)
    link.events[5_000L] = { link.accepts = false; null }
    link.onReopen = { buzzer.stop(7) }
    assertEquals(BuzzResult.STOPPED, buzzer.play(SETTINGS, BuzzKind.CALL, 7))
    assertEquals(2, link.times("call").size)
  }

  @Test
  fun whileHeldTheBandIsLeftAlone() {
    val link = FakeLink()
    val buzzer = buzzer(link)
    buzzer.held = true
    assertEquals(BuzzResult.HELD, buzzer.play(SETTINGS, BuzzKind.CALL, 1))
    assertEquals(0, link.opened)
  }

  @Test
  fun holdingEndsARunningRing() {
    val link = FakeLink()
    val buzzer = buzzer(link)
    link.events[5_000L] = { buzzer.held = true; null }
    assertEquals(BuzzResult.HELD, buzzer.play(SETTINGS, BuzzKind.CALL, 1))
    assertEquals("stop", link.names().last())
  }

  @Test
  fun aMessageDuringACallIsDroppedAndTheCallGoesOn() {
    val link = FakeLink()
    val buzzer = buzzer(link)
    var message: BuzzResult? = null
    link.events[5_000L] = { thread { message = buzzer.play(SETTINGS, BuzzKind.APP, 2) }.join(); null }
    assertEquals(BuzzResult.PLAYED, buzzer.play(SETTINGS, BuzzKind.CALL, 1))
    assertEquals(BuzzResult.BUSY, message)
    assertEquals(10, link.times("call").size)
    assertEquals(1, link.opened)
  }

  @Test
  fun aCallWaitsForAMessageToFinish() {
    val link = FakeLink(wrist = null)
    val buzzer = buzzer(link)
    val started = CountDownLatch(1)
    var call: BuzzResult? = null
    var caller: Thread? = null
    link.events[1_500L] = {
      caller = thread { started.countDown(); call = buzzer.play(SETTINGS, BuzzKind.CALL, 2) }
      started.await(5, TimeUnit.SECONDS)
      while (caller!!.state == Thread.State.RUNNABLE) Thread.sleep(1)
      null
    }
    assertEquals(BuzzResult.PLAYED, buzzer.play(SETTINGS, BuzzKind.APP, 1))
    caller!!.join(5_000)
    assertEquals(BuzzResult.PLAYED, call)
  }
}
