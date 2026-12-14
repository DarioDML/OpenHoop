package app.openhoop.phonebuzz

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle

/**
 * The add-on's only way in, open to apps signed with OpenHoop's key. A request returns when the buzz is over, and the
 * waiting caller keeps this process alive until then.
 */
class BuzzProvider : ContentProvider() {
  override fun onCreate() = true

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle? {
    val context = context ?: return null
    val ticket = extras?.getLong("ticket") ?: return null
    return when (method) {
      "buzz" -> {
        val kind = BuzzKind.of(arg) ?: return null
        Bundle().apply { putString("result", PhoneBuzzer.play(context, kind, ticket).id) }
      }
      "stop" -> {
        PhoneBuzzer.stop(ticket)
        Bundle()
      }
      else -> null
    }
  }

  override fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?): Cursor? = null

  override fun getType(uri: Uri): String? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?) = 0

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?) = 0
}
