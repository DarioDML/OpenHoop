package app.openhoop.buzz

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val FULL =
  """{"on":true,"calls":true,"callsInQuiet":true,"alarms":true,"apps":["com.example.chat"],"quietStart":1320,"quietEnd":420}"""

class RulesTest {
  @Test
  fun readsWhatOpenHoopSends() {
    val rules = Rules.parse(FULL)
    assertTrue(rules.on && rules.calls && rules.callsInQuiet && rules.alarms)
    assertEquals(setOf("com.example.chat"), rules.apps)
    assertEquals(1320, rules.quietStart)
    assertEquals(420, rules.quietEnd)
  }

  @Test
  fun brokenRulesSwitchEverythingOff() {
    for (text in listOf("", "{}", "[]", "{\"on\":true}", FULL.dropLast(1), FULL.replace("1320", "1440"), FULL.replace("true,\"calls\"", "\"maybe\",\"calls\""))) {
      assertFalse(text, Rules.parse(text).on)
    }
  }

  @Test
  fun quietHoursCrossMidnight() {
    val rules = Rules.parse(FULL)
    assertFalse(rules.isQuiet(21 * 60 + 59))
    assertTrue(rules.isQuiet(22 * 60))
    assertTrue(rules.isQuiet(0))
    assertTrue(rules.isQuiet(6 * 60 + 59))
    assertFalse(rules.isQuiet(7 * 60))
  }

  @Test
  fun quietHoursWithinOneDay() {
    val rules = Rules.parse(FULL.replace("1320", "780").replace("420", "840"))
    assertFalse(rules.isQuiet(12 * 60))
    assertTrue(rules.isQuiet(13 * 60 + 30))
    assertFalse(rules.isQuiet(14 * 60))
  }

  @Test
  fun equalStartAndEndMeansNoQuietHours() {
    val rules = Rules.parse(FULL.replace("1320", "480").replace("420", "480"))
    assertFalse(rules.isQuiet(8 * 60))
    assertFalse(rules.isQuiet(23 * 60))
  }
}
