import Compression
import CryptoKit
import ExpoModulesCore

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

public final class ChunkCodecModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenHoopChunkCodec")

    // The 32-byte SHA-256 of the input, then the deflated input.
    AsyncFunction("compress") { (raw: Data) throws -> Data in
      var out = Data(SHA256.hash(data: raw))
      out.append(try deflateRaw(raw))
      return out
    }
  }
}
