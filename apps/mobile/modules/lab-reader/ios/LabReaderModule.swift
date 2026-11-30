import ExpoModulesCore
import ImageIO
import PDFKit
import UIKit
import Vision

private let renderWidth: CGFloat = 2000
private let maxRenderHeight: CGFloat = 6000
private let maxOcrEdge = 4000
private let maxOcrPagesAllowed = 20
private let maxTextPages = 50
private let minTextChars = 40
private let maxTextLines = 20_000
private let maxFileBytes = 20 * 1024 * 1024
private let rowTolerance: CGFloat = 0.6
private let preferredLanguages = ["nl-NL", "en-US", "fr-FR", "de-DE"]

internal final class UnreadableReportException: Exception, @unchecked Sendable {
  override var code: String { "ERR_LAB_UNREADABLE" }
  override var reason: String { "The report could not be read" }
}

internal final class TooLargeReportException: Exception, @unchecked Sendable {
  override var code: String { "ERR_LAB_TOO_LARGE" }
  override var reason: String { "The report file is too large" }
}

internal final class EncryptedReportException: Exception, @unchecked Sendable {
  override var code: String { "ERR_LAB_ENCRYPTED" }
  override var reason: String { "The PDF is protected with a password" }
}

private struct TextBox {
  let text: String
  let left: CGFloat
  let top: CGFloat
  let right: CGFloat
  let bottom: CGFloat

  var centre: CGFloat { (top + bottom) / 2 }
  var height: CGFloat { bottom - top }

  var asDictionary: [String: Any] {
    ["text": text, "left": Double(left), "top": Double(top), "right": Double(right), "bottom": Double(bottom)]
  }
}

public final class LabReaderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LabReader")

    AsyncFunction("recognizeImage") { (uri: String) -> [String: Any] in
      let image = try Self.loadImage(at: Self.checkedFile(uri), maxEdge: maxOcrEdge)
      return ["source": "ocr", "pages": [try Self.recognize(image).map(\.asDictionary)]]
    }

    AsyncFunction("readPdf") { (uri: String, maxOcrPages: Int, forceOcr: Bool) -> [String: Any] in
      let document = try Self.openPdf(Self.checkedFile(uri))
      if !forceOcr, let lines = Self.extractText(document) {
        return ["source": "text", "lines": lines]
      }
      let pages = min(document.pageCount, max(1, min(maxOcrPages, maxOcrPagesAllowed)))
      let read = try (0..<pages).map { index in
        try autoreleasepool {
          guard let page = document.page(at: index) else { throw UnreadableReportException() }
          return try Self.recognize(Self.render(page)).map(\.asDictionary)
        }
      }
      return ["source": "ocr", "pages": read]
    }

    AsyncFunction("prepareImage") { (uri: String, maxEdge: Int, quality: Int) -> [String: Any] in
      let edge = max(256, min(maxEdge, 4096))
      let compression = CGFloat(max(40, min(quality, 95))) / 100
      let image = try Self.loadImage(at: Self.checkedFile(uri), maxEdge: edge)
      guard let data = Self.opaque(image).jpegData(compressionQuality: compression) else { throw UnreadableReportException() }
      return ["base64": data.base64EncodedString(), "width": image.width, "height": image.height]
    }
  }

  private static func checkedFile(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL else { throw UnreadableReportException() }
    guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize else { throw UnreadableReportException() }
    if size > maxFileBytes { throw TooLargeReportException() }
    return url
  }

  private static func loadImage(at url: URL, maxEdge: Int) throws -> CGImage {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), CGImageSourceGetCount(source) > 0 else {
      throw UnreadableReportException()
    }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: maxEdge
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw UnreadableReportException()
    }
    return image
  }

  private static func opaque(_ image: CGImage) -> UIImage {
    let size = CGSize(width: image.width, height: image.height)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
      UIColor.white.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      UIImage(cgImage: image).draw(in: CGRect(origin: .zero, size: size))
    }
  }

  private static func recognize(_ image: CGImage) throws -> [TextBox] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    let supported = (try? request.supportedRecognitionLanguages()) ?? []
    let languages = preferredLanguages.filter(supported.contains)
    if !languages.isEmpty { request.recognitionLanguages = languages }
    do {
      try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    } catch {
      throw UnreadableReportException().causedBy(error)
    }
    let width = CGFloat(image.width)
    let height = CGFloat(image.height)
    return (request.results ?? []).compactMap { observation in
      guard let text = observation.topCandidates(1).first?.string else { return nil }
      let box = observation.boundingBox
      return TextBox(
        text: text,
        left: box.minX * width,
        top: (1 - box.maxY) * height,
        right: box.maxX * width,
        bottom: (1 - box.minY) * height
      )
    }
  }

  private static func openPdf(_ url: URL) throws -> PDFDocument {
    guard let document = PDFDocument(url: url) else { throw UnreadableReportException() }
    if document.isLocked { throw EncryptedReportException() }
    if document.pageCount == 0 { throw UnreadableReportException() }
    return document
  }

  private static func render(_ page: PDFPage) throws -> CGImage {
    let bounds = page.bounds(for: .cropBox)
    let turned = page.rotation % 180 != 0
    let pageSize = turned ? CGSize(width: bounds.height, height: bounds.width) : bounds.size
    let scale = renderWidth / max(pageSize.width, 1)
    let size = CGSize(width: renderWidth, height: min(max(pageSize.height * scale, 1), maxRenderHeight))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let image = UIGraphicsImageRenderer(size: size, format: format).image { renderer in
      let context = renderer.cgContext
      UIColor.white.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      context.translateBy(x: 0, y: pageSize.height * scale)
      context.scaleBy(x: scale, y: -scale)
      page.draw(with: .cropBox, to: context)
    }
    guard let rendered = image.cgImage else { throw UnreadableReportException() }
    return rendered
  }

  private static func extractText(_ document: PDFDocument) -> [String]? {
    var lines: [String] = []
    var characters = 0
    for index in 0..<min(document.pageCount, maxTextPages) {
      autoreleasepool {
        guard let page = document.page(at: index) else { return }
        for row in rows(textBoxes(page)) {
          characters += row.unicodeScalars.reduce(0) { $0 + (CharacterSet.alphanumerics.contains($1) ? 1 : 0) }
          lines.append(row)
        }
      }
      if lines.count >= maxTextLines { break }
    }
    return characters < minTextChars ? nil : Array(lines.prefix(maxTextLines))
  }

  private static func textBoxes(_ page: PDFPage) -> [TextBox] {
    let bounds = page.bounds(for: .cropBox)
    guard let selection = page.selection(for: bounds) else { return [] }
    let shown = page.transform(for: .cropBox)
    let height = bounds.applying(shown).maxY
    return selection.selectionsByLine().compactMap { line in
      guard let text = line.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
      let box = line.bounds(for: page).applying(shown)
      return TextBox(text: text, left: box.minX, top: height - box.maxY, right: box.maxX, bottom: height - box.minY)
    }
  }

  private static func rows(_ boxes: [TextBox]) -> [String] {
    guard !boxes.isEmpty else { return [] }
    let heights = boxes.map(\.height).sorted()
    let height = max(heights[heights.count / 2], 1)
    var grouped: [[TextBox]] = []
    var centre: CGFloat = 0
    for box in boxes.sorted(by: { $0.centre < $1.centre }) {
      if let last = grouped.indices.last, abs(box.centre - centre) <= height * rowTolerance {
        grouped[last].append(box)
        centre = grouped[last].reduce(0) { $0 + $1.centre } / CGFloat(grouped[last].count)
      } else {
        grouped.append([box])
        centre = box.centre
      }
    }
    return grouped.map { row in row.sorted { $0.left < $1.left }.map(\.text).joined(separator: " ") }
  }
}
