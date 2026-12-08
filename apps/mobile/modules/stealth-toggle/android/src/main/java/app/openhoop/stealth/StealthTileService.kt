package app.openhoop.stealth

import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

class StealthTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    render()
  }

  override fun onClick() {
    super.onClick()
    if (isLocked) unlockAndRun { flip() } else flip()
  }

  private fun flip() {
    StealthStore.toggle(this)
    render()
  }

  private fun render() {
    val tile = qsTile ?: return
    val on = StealthStore.read(this)?.enabled == true
    tile.state = if (on) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    tile.label = StealthStore.label(this, "tile", getString(R.string.openhoop_stealth_label))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      tile.subtitle = if (on) StealthStore.label(this, "on", "On") else StealthStore.label(this, "off", "Off")
    }
    tile.updateTile()
  }
}
