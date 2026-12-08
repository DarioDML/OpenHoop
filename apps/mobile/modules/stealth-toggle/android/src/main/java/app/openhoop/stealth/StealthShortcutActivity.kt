package app.openhoop.stealth

import android.app.Activity
import android.os.Bundle
import android.widget.Toast

class StealthShortcutActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val on = StealthStore.toggle(this)
    val text = if (on) StealthStore.label(this, "toastOn", "Stealth mode on") else StealthStore.label(this, "toastOff", "Stealth mode off")
    Toast.makeText(applicationContext, text, Toast.LENGTH_SHORT).show()
    finish()
  }
}
