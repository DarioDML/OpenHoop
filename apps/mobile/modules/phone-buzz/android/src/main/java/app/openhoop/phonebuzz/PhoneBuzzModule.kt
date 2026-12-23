package app.openhoop.phonebuzz

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal const val ADD_ON = "app.openhoop.buzz"
private const val RULES_RECEIVER = "$ADD_ON.RulesReceiver"
private const val RULES_ACTION = "$ADD_ON.RULES"

class PhoneBuzzModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PhoneBuzz")

    Function("configure") { json: String -> PhoneBuzzer.save(context, json) }

    Function("clear") { PhoneBuzzer.clear(context) }

    Function("setHeld") { held: Boolean -> PhoneBuzzer.held = held }

    Function("sendRules") { json: String ->
      context.sendBroadcast(
        Intent(RULES_ACTION)
          .setComponent(ComponentName(ADD_ON, RULES_RECEIVER))
          .addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES)
          .putExtra("rules", json),
      )
    }

    AsyncFunction("apps") Coroutine { -> withContext(Dispatchers.IO) { InstalledApps.list(context) } }

    AsyncFunction("test") Coroutine { ->
      withContext(Dispatchers.IO) { PhoneBuzzer.play(context, BuzzKind.APP, SystemClock.elapsedRealtime()).id }
    }
  }
}
