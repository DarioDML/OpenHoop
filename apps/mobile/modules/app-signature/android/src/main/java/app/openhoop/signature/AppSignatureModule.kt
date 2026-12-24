package app.openhoop.signature

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

class AppSignatureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  @Suppress("DEPRECATION")
  private val signingFlag: Int
    get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

  @Suppress("DEPRECATION")
  private fun signersOf(info: PackageInfo): Array<Signature>? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.signingInfo?.apkContentsSigners else info.signatures

  private fun signers(): Array<Signature> =
    signersOf(context.packageManager.getPackageInfo(context.packageName, signingFlag)) ?: emptyArray()

  // Some Android versions leave signingInfo empty for a file that is not installed, so the older field is the fallback.
  @Suppress("DEPRECATION")
  private fun archive(uri: String): Map<String, Any>? {
    val parsed = Uri.parse(uri)
    val path = parsed.path?.takeIf { parsed.scheme == "file" } ?: return null
    val packages = context.packageManager
    val info = packages.getPackageArchiveInfo(path, signingFlag) ?: return null
    val signatures = signersOf(info)?.takeIf { it.isNotEmpty() }
      ?: packages.getPackageArchiveInfo(path, PackageManager.GET_SIGNATURES)?.signatures
      ?: return null
    return mapOf("packageName" to info.packageName, "certificates" to signatures.map(::sha256))
  }

  private fun sha256(signature: Signature): String =
    MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString("") { "%02x".format(it) }

  override fun definition() = ModuleDefinition {
    Name("AppSignature")

    Function("certificates") {
      signers().map(::sha256)
    }

    Function("packageName") { context.packageName }

    AsyncFunction("archive") { uri: String -> archive(uri) }
  }
}
