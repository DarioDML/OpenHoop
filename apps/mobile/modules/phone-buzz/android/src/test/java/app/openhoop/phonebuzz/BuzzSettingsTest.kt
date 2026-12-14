package app.openhoop.phonebuzz

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BuzzSettingsTest {
  private fun json(address: String = "02:00:00:00:00:01", call: String = "aa01", wristAt: String = "20") =
    """{"address":"$address","messages":{"hello":"aa00","call":"$call","alarm":"aa02","app":"aa03","stop":"aa04","wristAt":$wristAt,"eventAt":10,"doubleTap":14}}"""

  @Test
  fun readsTheMessages() {
    val settings = BuzzSettings.parse(json(address = "02:00:00:00:00:ab"))!!
    assertEquals("02:00:00:00:00:AB", settings.address)
    assertArrayEquals(byteArrayOf(0xaa.toByte(), 1), settings.call)
    assertEquals(20, settings.wristAt)
    assertEquals(10, settings.eventAt)
    assertEquals(14, settings.doubleTap)
  }

  @Test
  fun refusesWhatItCannotUse() {
    assertNull(BuzzSettings.parse(""))
    assertNull(BuzzSettings.parse("{}"))
    assertNull(BuzzSettings.parse(json(address = "not-an-address")))
    assertNull(BuzzSettings.parse(json(call = "aa0")))
    assertNull(BuzzSettings.parse(json(call = "zz")))
    assertNull(BuzzSettings.parse(json(call = "")))
    assertNull(BuzzSettings.parse(json(call = "aa".repeat(245))))
    assertNull(BuzzSettings.parse(json(wristAt = "-1")))
  }
}
