package app.openhoop.chunkcodec

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.zip.Deflater

private const val BUFFER_BYTES = 16 * 1024

// nowrap = true writes raw DEFLATE (RFC 1951) without a zlib header, which is what the store inflates.
private fun deflateRaw(raw: ByteArray): ByteArray {
  val deflater = Deflater(Deflater.DEFAULT_COMPRESSION, true)
  try {
    deflater.setInput(raw)
    deflater.finish()
    val out = ByteArrayOutputStream(raw.size / 4 + 64)
    val buffer = ByteArray(BUFFER_BYTES)
    while (!deflater.finished()) {
      val written = deflater.deflate(buffer)
      out.write(buffer, 0, written)
    }
    return out.toByteArray()
  } finally {
    deflater.end()
  }
}

class ChunkCodecModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OpenHoopChunkCodec")

    // The 32-byte SHA-256 of the input, then the deflated input.
    AsyncFunction("compress") { raw: ByteArray ->
      MessageDigest.getInstance("SHA-256").digest(raw) + deflateRaw(raw)
    }
  }
}
