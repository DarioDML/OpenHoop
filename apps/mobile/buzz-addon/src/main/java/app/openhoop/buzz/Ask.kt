package app.openhoop.buzz

private const val MAX_ASKS = 3
private const val ASK_AGAIN_WITHIN_MS = 10_000L

/**
 * Android can stop OpenHoop in the middle of a buzz when memory is short: it does not protect an app that showed its
 * screen before. An OpenHoop started for this request never showed one and is protected, so asking again helps.
 * [ask] is false when OpenHoop was stopped before it answered.
 */
internal fun askUntilAnswered(sinceMs: Long, now: () -> Long, wanted: () -> Boolean, ask: () -> Boolean) {
  repeat(MAX_ASKS) {
    if (!wanted() || ask() || now() - sinceMs >= ASK_AGAIN_WITHIN_MS) return
  }
}
