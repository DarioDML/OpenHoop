package app.openhoop.phonebuzz

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.util.Base64
import androidx.core.graphics.drawable.toBitmap
import java.io.ByteArrayOutputStream

private const val ICON_PX = 48

internal object InstalledApps {
  /** Apps with an icon on the home screen; seeing every package would need a far wider permission. */
  fun list(context: Context): List<Map<String, String>> {
    val packages = context.packageManager
    return packages.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
      .distinctBy { it.activityInfo.packageName }
      .filter { it.activityInfo.packageName != context.packageName && it.activityInfo.packageName != ADD_ON }
      .map {
        mapOf(
          "packageName" to it.activityInfo.packageName,
          "label" to it.loadLabel(packages).toString(),
          "icon" to dataUri(it.loadIcon(packages).toBitmap(ICON_PX, ICON_PX)),
        )
      }
  }

  private fun dataUri(bitmap: Bitmap): String {
    val bytes = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
    return "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
  }
}
