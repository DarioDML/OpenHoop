package app.openhoop.buzz

import org.junit.Assert.assertEquals
import org.junit.Test

class AskTest {
  private var now = 1_000L
  private var asked = 0

  private fun ask(wanted: () -> Boolean = { true }, answers: (Int) -> Boolean) =
    askUntilAnswered(sinceMs = 1_000L, now = { now }, wanted) {
      asked += 1
      answers(asked)
    }

  @Test
  fun anAnswerIsEnough() {
    ask { true }
    assertEquals(1, asked)
  }

  @Test
  fun anOpenHoopThatAndroidStoppedIsAskedAgain() {
    ask { attempt -> attempt == 2 }
    assertEquals(2, asked)
  }

  @Test
  fun anOpenHoopThatKeepsStoppingIsLeftAlone() {
    ask { false }
    assertEquals(3, asked)
  }

  @Test
  fun aPhoneThatStoppedRingingIsNotAskedForAgain() {
    ask(wanted = { asked == 0 }) { false }
    assertEquals(1, asked)
  }

  @Test
  fun aRingThatIsWellUnderWayIsNotStartedAgain() {
    ask {
      now += 10_000
      false
    }
    assertEquals(1, asked)
  }

  @Test
  fun aRequestThatHadToWaitIsStillAskedOnce() {
    now += 15_000
    ask { false }
    assertEquals(1, asked)
  }
}
