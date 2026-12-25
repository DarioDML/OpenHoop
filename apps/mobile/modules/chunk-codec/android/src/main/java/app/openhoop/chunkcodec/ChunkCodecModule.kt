package app.openhoop.chunkcodec

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.net.URI
import java.security.MessageDigest
import java.util.zip.CRC32
import java.util.zip.Deflater
import java.util.zip.Inflater

private const val BUFFER_BYTES = 16 * 1024
private const val SEGMENT_BUFFER_BYTES = 64 * 1024
private const val FILE_READ_BYTES = 1 shl 20

private val CRC_TABLE = IntArray(256) { n ->
  var c = n
  repeat(8) { c = if (c and 1 != 0) (0xEDB88320.toInt() xor (c ushr 1)) else (c ushr 1) }
  c
}

// java.util.zip.CRC32 cannot start from an earlier value, so the running CRC of an entry is continued here.
private fun continueCrc(previous: Long, bytes: ByteArray): Long {
  var c = previous.toInt().inv()
  for (b in bytes) c = CRC_TABLE[(c xor b.toInt()) and 0xff] xor (c ushr 8)
  return c.inv().toLong() and 0xffffffffL
}

// Level 1 raw DEFLATE ended by a sync flush, not a final block: segments join into one stream, closed by the caller.
private fun deflateSegment(raw: ByteArray): ByteArray {
  require(raw.isNotEmpty()) { "The zip segment is empty" }
  val deflater = Deflater(Deflater.BEST_SPEED, true)
  try {
    deflater.setInput(raw)
    val out = ByteArrayOutputStream(raw.size / 4 + 64)
    val buffer = ByteArray(SEGMENT_BUFFER_BYTES)
    while (true) {
      val written = deflater.deflate(buffer, 0, buffer.size, Deflater.SYNC_FLUSH)
      out.write(buffer, 0, written)
      if (written < buffer.size) break
    }
    check(deflater.needsInput()) { "The zip segment was not fully compressed" }
    return out.toByteArray()
  } finally {
    deflater.end()
  }
}

private fun littleEndian(value: Long): ByteArray =
  byteArrayOf(value.toByte(), (value ushr 8).toByte(), (value ushr 16).toByte(), (value ushr 24).toByte())

private fun fileChecksum(uri: String): List<Double> {
  val parsed = URI(uri)
  require(parsed.scheme == "file") { "Only file:// files have a checksum" }
  val crc = CRC32()
  var size = 0L
  FileInputStream(File(parsed)).use { input ->
    val buffer = ByteArray(FILE_READ_BYTES)
    while (true) {
      val read = input.read(buffer)
      if (read < 0) break
      crc.update(buffer, 0, read)
      size += read
    }
  }
  return listOf(crc.value.toDouble(), size.toDouble())
}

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

private fun inflateRaw(blob: ByteArray): ByteArray {
  val inflater = Inflater(true)
  try {
    // With nowrap, zlib asks for one extra byte after the stream.
    inflater.setInput(blob.copyOf(blob.size + 1))
    val out = ByteArrayOutputStream(blob.size * 4 + 64)
    val buffer = ByteArray(SEGMENT_BUFFER_BYTES)
    while (!inflater.finished()) {
      val written = inflater.inflate(buffer)
      check(written > 0 || inflater.finished()) { "The chunk ends before its last block" }
      out.write(buffer, 0, written)
    }
    // A stream that needed the extra byte had lost its own last one.
    check(inflater.remaining > 0) { "The chunk ends before its last block" }
    return out.toByteArray()
  } finally {
    inflater.end()
  }
}

class ChunkCodecModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OpenHoopChunkCodec")

    // The 32-byte SHA-256 of the input, then the deflated input.
    AsyncFunction("compress") { raw: ByteArray ->
      MessageDigest.getInstance("SHA-256").digest(raw) + deflateRaw(raw)
    }

    // The 32-byte SHA-256 of the inflated input, then the inflated input.
    Function("decompress") { blob: ByteArray ->
      val raw = inflateRaw(blob)
      MessageDigest.getInstance("SHA-256").digest(raw) + raw
    }

    // The CRC-32 of the input continued from `crc`, as 4 little-endian bytes, then the deflated segment.
    AsyncFunction("deflateSegment") { raw: ByteArray, crc: Double ->
      littleEndian(continueCrc(crc.toLong(), raw)) + deflateSegment(raw)
    }

    // [crc, size] of a file:// file, read off the JavaScript thread.
    AsyncFunction("fileChecksum") { uri: String ->
      fileChecksum(uri)
    }
  }
}
