package app.openhoop.signature

import android.content.Context
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

class AppSignatureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  @Suppress("DEPRECATION")
  private fun signers(): Array<Signature> {
    val packages = context.packageManager
    val signatures =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        packages.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners
      } else {
        packages.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES).signatures
      }
    return signatures ?: emptyArray()
  }

  private fun sha256(signature: Signature): String =
    MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString("") { "%02x".format(it) }

  override fun definition() = ModuleDefinition {
    Name("AppSignature")

    Function("certificates") {
      signers().map(::sha256)
    }
  }
}
