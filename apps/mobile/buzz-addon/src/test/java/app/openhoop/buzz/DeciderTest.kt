package app.openhoop.buzz

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val CHAT = "com.example.chat"
private const val DIALER = "com.example.dialer"
private const val CLOCK = "com.example.clock"
private const val SAMSUNG_CLOCK = "com.sec.android.app.clockpackage"
private const val NOON = 12 * 60
private const val NIGHT = 23 * 60 + 30

class DeciderTest {
  private val decider = Decider()
  private val rules = Rules(on = true, calls = true, callsInQuiet = false, alarms = true, apps = setOf(CHAT), quietStart = 22 * 60, quietEnd = 7 * 60)

  private fun chat(key: String = "chat-1") = Note(key, CHAT, category = "msg", callType = null, fullScreen = false, foregroundService = false, ongoing = false, groupSummary = false, onlyAlertOnce = false, importance = 4, silent = false, passesDnd = true)

  private fun call(key: String = "call-1", type: Int? = 1, fullScreen: Boolean = true) =
    chat(key).copy(pkg = DIALER, category = "call", callType = type, fullScreen = fullScreen, ongoing = true)

  private fun alarm(key: String = "alarm-1", fullScreen: Boolean = true) =
    chat(key).copy(pkg = CLOCK, category = "alarm", fullScreen = fullScreen, ongoing = true)

  /** As seen on a Galaxy S24 with Android 17, for an alarm as well as a timer: it never asks for the whole screen. */
  private fun samsungAlarm(ringing: Boolean = true) = alarm("samsung", fullScreen = false).copy(pkg = SAMSUNG_CLOCK, foregroundService = ringing)

  private fun post(note: Note, rules: Rules = this.rules, inUse: Boolean = false, minute: Int = NOON, at: Long = 1_000_000) =
    decider.posted(note, rules, inUse, minute, at)

  @Test
  fun aSamsungAlarmRingsWithoutAskingForTheWholeScreen() {
    assertNull(post(samsungAlarm(ringing = false)))
    assertEquals(Kind.ALARM, post(samsungAlarm(), minute = NIGHT))
    assertFalse(decider.endsRing(samsungAlarm()))
    assertTrue(decider.endsRing(samsungAlarm(ringing = false)))
  }

  @Test
  fun aRunningTimerInAnotherClockAppDoesNotRing() {
    assertNull(post(alarm(fullScreen = false).copy(foregroundService = true)))
  }

  @Test
  fun aPhoneWithoutALockIsNotInUseWhenTheCallItselfLitTheScreen() {
    assertFalse(inUse(screenOn = true, locked = false, screenOnAt = 10_000, nowMs = 10_400))
    assertFalse(inUse(screenOn = true, locked = false, screenOnAt = 10_400, nowMs = 10_000))
    assertTrue(inUse(screenOn = true, locked = false, screenOnAt = 10_000, nowMs = 14_000))
    assertFalse(inUse(screenOn = true, locked = true, screenOnAt = 10_000, nowMs = 14_000))
    assertFalse(inUse(screenOn = false, locked = false, screenOnAt = 10_000, nowMs = 14_000))
  }

  @Test
  fun anIncomingCallRings() {
    assertEquals(Kind.CALL, post(call()))
  }

  @Test
  fun aCallWithoutATypeRingsWhenItAsksForTheWholeScreen() {
    assertEquals(Kind.CALL, post(call(type = null)))
    assertNull(Decider().posted(call(type = null, fullScreen = false), rules, false, NOON, 1_000_000))
  }

  @Test
  fun aCallInProgressNeverRings() {
    assertNull(post(call(type = 2)))
  }

  @Test
  fun answeringEndsTheRing() {
    post(call())
    assertFalse(decider.endsRing(call()))
    assertTrue(decider.endsRing(call(type = 2)))
    assertFalse(decider.endsRing(call(type = 2)))
  }

  @Test
  fun answeringEndsTheRingWhenTheAppUsesANewNotification() {
    post(call())
    assertTrue(decider.endsRing(call(key = "in-call", type = 2)))
  }

  @Test
  fun aMessageFromTheCallingAppDoesNotEndTheRing() {
    post(call())
    assertFalse(decider.endsRing(chat("sms").copy(pkg = DIALER)))
  }

  @Test
  fun aRemovedCallEndsTheRingAndOthersDoNot() {
    post(call())
    assertFalse(decider.removed("chat-1"))
    assertTrue(decider.removed("call-1"))
    assertFalse(decider.removed("call-1"))
  }

  @Test
  fun anUpdateOfARingingCallDoesNotRingAgain() {
    assertEquals(Kind.CALL, post(call()))
    assertNull(post(call(), at = 1_040_000))
  }

  @Test
  fun aNewCallRingsAfterTheLastOneWasForgotten() {
    post(call("call-1"))
    assertNull(post(call("call-2"), at = 1_029_999))
    assertEquals(Kind.CALL, post(call("call-3"), at = 1_030_000))
  }

  @Test
  fun anAlarmRingsAlsoInQuietHoursButNotAsAReminder() {
    assertNull(post(alarm("upcoming", fullScreen = false)))
    assertEquals(Kind.ALARM, post(alarm(), minute = NIGHT))
  }

  @Test
  fun aSnoozedAlarmEndsTheRing() {
    post(alarm())
    assertTrue(decider.endsRing(alarm(fullScreen = false)))
  }

  @Test
  fun aChosenAppBuzzesAndOthersDoNot() {
    assertNull(post(chat("other").copy(pkg = "com.example.other")))
    assertEquals(Kind.APP, post(chat()))
  }

  @Test
  fun quietKindsOfNotificationDoNotBuzz() {
    assertNull(post(chat("a").copy(ongoing = true)))
    assertNull(post(chat("b").copy(groupSummary = true)))
    assertNull(post(chat("c").copy(importance = 2)))
    assertNull(post(chat("d").copy(passesDnd = false)))
    assertNull(post(chat("f").copy(silent = true)))
    assertNull(post(call("e").copy(passesDnd = false)))
  }

  @Test
  fun aCallAnAppRingsForItselfStillBuzzes() {
    assertEquals(Kind.CALL, post(call().copy(silent = true)))
  }

  @Test
  fun anAppCanMarkOneNotificationAsSilent() {
    assertFalse(isSilent(flags = 0, group = null, onlySummaryAlerts = false))
    assertTrue(isSilent(flags = 0x20000, group = null, onlySummaryAlerts = false))
    assertTrue(isSilent(flags = 0, group = "silent", onlySummaryAlerts = true))
    assertFalse(isSilent(flags = 0, group = "chats", onlySummaryAlerts = true))
  }

  @Test
  fun anAppBuzzesAtMostOnceAMinute() {
    assertEquals(Kind.APP, post(chat("1"), at = 1_000_000))
    assertNull(post(chat("2"), at = 1_059_999))
    assertEquals(Kind.APP, post(chat("3"), at = 1_060_000))
  }

  @Test
  fun anotherAppIsNotHeldBackByTheFirst() {
    val both = rules.copy(apps = setOf(CHAT, "com.example.mail"))
    assertEquals(Kind.APP, post(chat("1"), both))
    assertEquals(Kind.APP, post(chat("2").copy(pkg = "com.example.mail"), both))
  }

  @Test
  fun anUpdateThatAsksToAlertOnceStaysQuiet() {
    val progress = chat("download").copy(onlyAlertOnce = true)
    assertEquals(Kind.APP, post(progress))
    assertNull(post(progress, at = 9_000_000))
    decider.removed("download")
    assertEquals(Kind.APP, post(progress, at = 10_000_000))
  }

  @Test
  fun aHeldBackMessageDoesNotUseUpTheMinute() {
    assertNull(post(chat("1"), inUse = true))
    assertEquals(Kind.APP, post(chat("2"), at = 1_000_100))
  }

  @Test
  fun aPhoneInUseNeedsNoBuzz() {
    assertNull(post(call(), inUse = true))
    assertNull(post(alarm(), inUse = true))
    assertNull(post(chat(), inUse = true))
  }

  @Test
  fun quietHoursHoldBackCallsAndApps() {
    assertNull(post(call(), minute = NIGHT))
    assertNull(post(chat(), minute = NIGHT))
    assertEquals(Kind.CALL, post(call("later"), rules.copy(callsInQuiet = true), minute = NIGHT))
  }

  @Test
  fun eachSwitchCounts() {
    assertNull(post(call(), rules.copy(calls = false)))
    assertNull(post(alarm(), rules.copy(alarms = false)))
    assertNull(post(chat(), rules.copy(on = false)))
  }

  @Test
  fun openHoopsOwnNotificationsNeverBuzz() {
    for (own in listOf("app.openhoop.mobile", "app.openhoop.buzz")) {
      assertNull(post(alarm(own).copy(pkg = own)))
      assertNull(post(chat(own).copy(pkg = own), rules.copy(apps = setOf(own))))
    }
  }
}
