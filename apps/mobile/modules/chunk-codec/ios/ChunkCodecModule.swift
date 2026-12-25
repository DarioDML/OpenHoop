import Compression
import CryptoKit
import ExpoModulesCore
import zlib

internal final class ChunkCompressionException: Exception, @unchecked Sendable {
  override var code: String { "ERR_CHUNK_COMPRESSION" }
  override var reason: String { "The chunk could not be compressed" }
}

// COMPRESSION_ZLIB writes raw DEFLATE (RFC 1951) without a zlib header, which is what the store inflates.
private func deflateRaw(_ raw: Data) throws -> Data {
  if raw.isEmpty { throw ChunkCompressionException() }
  let capacity = raw.count + raw.count / 8 + 1024
  var out = Data(count: capacity)
  let written = out.withUnsafeMutableBytes { (dst: UnsafeMutableRawBufferPointer) -> Int in
    raw.withUnsafeBytes { (src: UnsafeRawBufferPointer) -> Int in
      guard let dstBase = dst.bindMemory(to: UInt8.self).baseAddress,
            let srcBase = src.bindMemory(to: UInt8.self).baseAddress else { return 0 }
      return compression_encode_buffer(dstBase, capacity, srcBase, raw.count, nil, COMPRESSION_ZLIB)
    }
  }
  if written == 0 { throw ChunkCompressionException() }
  out.count = written
  return out
}

internal final class ChunkDecompressionException: Exception, @unchecked Sendable {
  override var code: String { "ERR_CHUNK_DECOMPRESSION" }
  override var reason: String { "The chunk could not be decompressed" }
}

// Raw DEFLATE (RFC 1951) that has to reach its final block.
private func inflateRaw(_ blob: Data) throws -> Data {
  var stream = z_stream()
  guard inflateInit2_(&stream, -MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else { throw ChunkDecompressionException() }
  defer { inflateEnd(&stream) }
  var out = Data(capacity: blob.count * 4 + 64)
  var buffer = [UInt8](repeating: 0, count: segmentBufferBytes)
  try blob.withUnsafeBytes { (src: UnsafeRawBufferPointer) in
    guard let input = src.bindMemory(to: Bytef.self).baseAddress else { throw ChunkDecompressionException() }
    stream.next_in = UnsafeMutablePointer(mutating: input)
    stream.avail_in = uInt(src.count)
    var status = Z_OK
    while status != Z_STREAM_END {
      status = buffer.withUnsafeMutableBufferPointer { (dst: inout UnsafeMutableBufferPointer<UInt8>) -> Int32 in
        stream.next_out = dst.baseAddress
        stream.avail_out = uInt(dst.count)
        return inflate(&stream, Z_NO_FLUSH)
      }
      let written = segmentBufferBytes - Int(stream.avail_out)
      if status != Z_STREAM_END && (status != Z_OK || written == 0) { throw ChunkDecompressionException() }
      out.append(contentsOf: buffer[0..<written])
    }
  }
  return out
}

internal final class ZipSegmentException: Exception, @unchecked Sendable {
  override var code: String { "ERR_ZIP_SEGMENT" }
  override var reason: String { "The zip segment could not be compressed" }
}

internal final class FileChecksumException: Exception, @unchecked Sendable {
  override var code: String { "ERR_FILE_CHECKSUM" }
  override var reason: String { "The file could not be read for its checksum" }
}

private let segmentBufferBytes = 64 * 1024
private let fileReadBytes = 1 << 20

private func continueCrc(_ previous: UInt, _ bytes: Data) -> UInt {
  bytes.withUnsafeBytes { (src: UnsafeRawBufferPointer) -> UInt in
    guard let base = src.bindMemory(to: Bytef.self).baseAddress else { return previous }
    return UInt(crc32(uLong(previous), base, uInt(src.count)))
  }
}

// Level 1 raw DEFLATE ended by a sync flush, not a final block: segments join into one stream, closed by the caller.
private func deflateSegment(_ raw: Data) throws -> Data {
  if raw.isEmpty { throw ZipSegmentException() }
  var stream = z_stream()
  guard deflateInit2_(&stream, 1, Z_DEFLATED, -MAX_WBITS, 8, Z_DEFAULT_STRATEGY, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else {
    throw ZipSegmentException()
  }
  defer { deflateEnd(&stream) }
  var out = Data()
  var buffer = [UInt8](repeating: 0, count: segmentBufferBytes)
  try raw.withUnsafeBytes { (src: UnsafeRawBufferPointer) in
    guard let input = src.bindMemory(to: Bytef.self).baseAddress else { throw ZipSegmentException() }
    stream.next_in = UnsafeMutablePointer(mutating: input)
    stream.avail_in = uInt(src.count)
    repeat {
      let status = buffer.withUnsafeMutableBufferPointer { (dst: inout UnsafeMutableBufferPointer<UInt8>) -> Int32 in
        stream.next_out = dst.baseAddress
        stream.avail_out = uInt(dst.count)
        return deflate(&stream, Z_SYNC_FLUSH)
      }
      if status != Z_OK && status != Z_BUF_ERROR { throw ZipSegmentException() }
      out.append(contentsOf: buffer[0..<(segmentBufferBytes - Int(stream.avail_out))])
    } while stream.avail_out == 0
    if stream.avail_in != 0 { throw ZipSegmentException() }
  }
  return out
}

private func littleEndian(_ value: UInt) -> Data {
  let v = UInt32(truncatingIfNeeded: value)
  return Data([UInt8(v & 0xff), UInt8((v >> 8) & 0xff), UInt8((v >> 16) & 0xff), UInt8(v >> 24)])
}

private func fileChecksum(_ uri: String) throws -> [Double] {
  guard let url = URL(string: uri), url.isFileURL, let handle = try? FileHandle(forReadingFrom: url) else { throw FileChecksumException() }
  defer { try? handle.close() }
  var crc: UInt = 0
  var size: Double = 0
  while true {
    guard let chunk = try handle.read(upToCount: fileReadBytes), !chunk.isEmpty else { break }
    crc = continueCrc(crc, chunk)
    size += Double(chunk.count)
  }
  return [Double(crc), size]
}

public final class ChunkCodecModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenHoopChunkCodec")

    // The 32-byte SHA-256 of the input, then the deflated input.
    AsyncFunction("compress") { (raw: Data) throws -> Data in
      var out = Data(SHA256.hash(data: raw))
      out.append(try deflateRaw(raw))
      return out
    }

    // The 32-byte SHA-256 of the inflated input, then the inflated input.
    Function("decompress") { (blob: Data) throws -> Data in
      let raw = try inflateRaw(blob)
      var out = Data(SHA256.hash(data: raw))
      out.append(raw)
      return out
    }

    // The CRC-32 of the input continued from `crc`, as 4 little-endian bytes, then the deflated segment.
    AsyncFunction("deflateSegment") { (raw: Data, crc: Double) throws -> Data in
      var out = littleEndian(continueCrc(UInt(crc), raw))
      out.append(try deflateSegment(raw))
      return out
    }

    // [crc, size] of a file:// file, read off the JavaScript thread.
    AsyncFunction("fileChecksum") { (uri: String) throws -> [Double] in
      try fileChecksum(uri)
    }
  }
}
