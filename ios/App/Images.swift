import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Đọc, thu nhỏ và đổi loại ảnh ngay trên máy, NAS không phải xử lý ảnh.
enum Images {
  static let view = 2048, thumb = 480
  private static let queue = DispatchQueue(label: "anh", qos: .userInitiated)
  private static let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

  /// Mở ảnh lớn tốn bộ nhớ, nên mỗi lúc chỉ làm một ảnh.
  static func work<T>(_ f: @escaping () throws -> T) async throws -> T {
    try await withCheckedThrowingContinuation { c in
      queue.async { c.resume(with: Result { try autoreleasepool(invoking: f) }) }
    }
  }

  /// Bản xem (cạnh dài 2048) và ảnh nhỏ (480), nil khi không đọc được ảnh. light: bản xem chỉ 1600 và nén hơn, nhẹ chừng một nửa, cho lúc mạng chậm.
  static func small(_ f: URL, light: Bool = false) -> (view: Data, thumb: Data)? {
    guard let s = CGImageSourceCreateWithURL(f as CFURL, nil), let big = open(s, light ? 1600 : view), let little = scale(big, thumb),
          let a = jpeg(big, light ? 0.75 : 0.85), let b = jpeg(little, 0.8) else { return nil }
    return (a, b)
  }

  static func size(_ s: CGImageSource) -> Int {
    let p = props(s)
    return max(p[kCGImagePropertyPixelWidth] as? Int ?? 0, p[kCGImagePropertyPixelHeight] as? Int ?? 0)
  }

  /// Chỉnh ảnh theo mức đi kèm file (nếu có) và thu nhỏ nếu cạnh dài hơn `side` (0 là giữ cỡ gốc), chỉ nén lại một lần. Giữ giờ chụp và thông số máy.
  static func fit(_ f: URL, _ side: Int) throws {
    let tone = Tone.attached(to: f)
    guard let s = CGImageSourceCreateWithURL(f as CFURL, nil), let type = CGImageSourceGetType(s) as String? else { return }
    let full = size(s), big = side > 0 && full > side && type == UTType.jpeg.identifier
    guard big || tone != nil, var b = open(s, big ? side : full) else { return }
    if let tone {
      let from = Date()
      if let x = Retouch.apply(b, tone) { b = x } else { Diary.shared.add("không chỉnh được \(f.lastPathComponent), gửi ảnh gốc") }
      Diary.shared.add("chỉnh ảnh \(b.width)x\(b.height) \(Int(-from.timeIntervalSinceNow * 1000)) ms")
    }
    guard let d = encode(b, tone == nil ? 0.92 : 0.95, keep(s), type == UTType.png.identifier ? .png : .jpeg) else { return }
    // Ghi file mới rồi đổi tên đè lên: file mới không mang mức chỉnh nên app có tắt giữa chừng cũng không chỉnh hai lần. Tên không có dấu ~ nên hàng chờ không thấy file tạm.
    let next = f.deletingLastPathComponent().appendingPathComponent("tam-\(UUID().uuidString)")
    do {
      try d.write(to: next, options: .completeFileProtectionUntilFirstUserAuthentication)
      if rename(next.path, f.path) != 0 { throw Trouble("Không cất được ảnh vào máy.") }
    } catch {
      try? FileManager.default.removeItem(at: next)
      throw error
    }
  }

  /// Ảnh thu nhỏ để xem và chỉnh thử.
  static func quick(_ f: URL, _ side: Int) -> CGImage? { CGImageSourceCreateWithURL(f as CFURL, nil).flatMap { open($0, side) } }

  /// Chuẩn bị ảnh người dùng chọn: trang ảnh chỉ nhận JPG và PNG, và khách tải được ảnh gốc nên phải bỏ vị trí chụp.
  static func ready(_ d: Data, name: String) -> (data: Data, name: String)? {
    guard let s = CGImageSourceCreateWithData(d as CFData, nil), let type = CGImageSourceGetType(s) as String? else { return nil }
    let png = type == UTType.png.identifier
    var out = d
    if !png && type != UTType.jpeg.identifier {
      let to = NSMutableData()
      guard let w = CGImageDestinationCreateWithData(to, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
      CGImageDestinationAddImageFromSource(w, s, 0, [kCGImageDestinationLossyCompressionQuality: 0.95, kCGImagePropertyGPSDictionary: kCFNull as Any] as CFDictionary)
      guard CGImageDestinationFinalize(w) else { return nil }
      out = to as Data
    }
    if let clean = withoutPlace(out) { out = clean } else { return nil }
    let base = (name as NSString).deletingPathExtension, ext = (name as NSString).pathExtension.lowercased()
    let good = png ? ext == "png" : ext == "jpg" || ext == "jpeg"
    let short = base.isEmpty ? "anh-\(Store.now())" : base
    return (out, good && !base.isEmpty ? name : short + (png ? ".png" : ".jpg"))
  }

  static func hasPlace(_ d: Data) -> Bool {
    guard let s = CGImageSourceCreateWithData(d as CFData, nil) else { return false }
    return props(s)[kCGImagePropertyGPSDictionary] != nil
  }

  /// Bỏ toạ độ nơi chụp mà không nén lại ảnh. Trả về nil khi không bỏ được.
  private static func withoutPlace(_ d: Data) -> Data? {
    guard hasPlace(d) else { return d }
    guard let s = CGImageSourceCreateWithData(d as CFData, nil), let type = CGImageSourceGetType(s) else { return nil }
    let to = NSMutableData()
    guard let w = CGImageDestinationCreateWithData(to, type, 1, nil) else { return nil }
    if let meta = CGImageSourceCopyMetadataAtIndex(s, 0, nil) {
      // Phải đưa kèm thông tin cũ, nếu không iOS bỏ luôn cả chiều xoay và giờ chụp.
      let o: [CFString: Any] = [kCGImageDestinationMetadata: meta, kCGImageDestinationMergeMetadata: true, kCGImageMetadataShouldExcludeGPS: true]
      if CGImageDestinationCopyImageSource(w, s, o as CFDictionary, nil), let n = CGImageSourceCreateWithData(to, nil),
         !hasPlace(to as Data), takenAt(n) == takenAt(s), turn(n) == turn(s) { return to as Data }
    }
    // Vài loại file không sửa thẳng được: nén lại ở mức cao.
    guard let b = open(s, size(s)) else { return nil }
    let again = NSMutableData()
    guard let x = CGImageDestinationCreateWithData(again, type, 1, nil) else { return nil }
    CGImageDestinationAddImage(x, b, keep(s).merging([kCGImageDestinationLossyCompressionQuality: 0.95]) { $1 } as CFDictionary)
    return CGImageDestinationFinalize(x) ? again as Data : nil
  }

  private static func turn(_ s: CGImageSource) -> Int { props(s)[kCGImagePropertyOrientation] as? Int ?? 1 }

  /// Giờ chụp ghi trong ảnh, coi là giờ Việt Nam như trang web; 0 nếu không có.
  static func takenAt(_ s: CGImageSource) -> Int {
    let p = props(s)
    let e = p[kCGImagePropertyExifDictionary] as? [CFString: Any], t = p[kCGImagePropertyTIFFDictionary] as? [CFString: Any]
    guard let text = e?[kCGImagePropertyExifDateTimeOriginal] as? String ?? t?[kCGImagePropertyTIFFDateTime] as? String else { return 0 }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(secondsFromGMT: 7 * 3600)
    f.dateFormat = "yyyy:MM:dd HH:mm:ss"
    return f.date(from: text).map { max(0, Int($0.timeIntervalSince1970 * 1000)) } ?? 0
  }

  static func takenAt(_ d: Data) -> Int { CGImageSourceCreateWithData(d as CFData, nil).map(takenAt) ?? 0 }
  static func takenAt(_ f: URL) -> Int { CGImageSourceCreateWithURL(f as CFURL, nil).map(takenAt) ?? 0 }

  private static func props(_ s: CGImageSource) -> [CFString: Any] { CGImageSourceCopyPropertiesAtIndex(s, 0, nil) as? [CFString: Any] ?? [:] }

  /// Thông tin máy và giờ chụp được giữ lại khi thu nhỏ. Chiều xoay thì không, vì ảnh đã được xoay đúng.
  private static func keep(_ s: CGImageSource) -> [CFString: Any] {
    let p = props(s)
    let e = p[kCGImagePropertyExifDictionary] as? [CFString: Any] ?? [:], t = p[kCGImagePropertyTIFFDictionary] as? [CFString: Any] ?? [:]
    let exif: Set<CFString> = [kCGImagePropertyExifDateTimeOriginal, kCGImagePropertyExifExposureTime, kCGImagePropertyExifFNumber, kCGImagePropertyExifISOSpeedRatings, kCGImagePropertyExifFocalLength]
    let tiff: Set<CFString> = [kCGImagePropertyTIFFMake, kCGImagePropertyTIFFModel, kCGImagePropertyTIFFDateTime]
    return [kCGImagePropertyExifDictionary: e.filter { exif.contains($0.key) }, kCGImagePropertyTIFFDictionary: t.filter { tiff.contains($0.key) }]
  }

  /// Đọc ảnh đã xoay đúng chiều, cạnh dài không quá `side`.
  private static func open(_ s: CGImageSource, _ side: Int) -> CGImage? {
    let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: side, kCGImageSourceShouldCacheImmediately: true]
    return CGImageSourceCreateThumbnailAtIndex(s, 0, o as CFDictionary)
  }

  /// Vẽ lại ở hệ màu sRGB để máy nào xem cũng đúng màu.
  private static func scale(_ b: CGImage, _ side: Int) -> CGImage? {
    let k = min(1, Double(side) / Double(max(b.width, b.height)))
    let w = max(1, Int((Double(b.width) * k).rounded())), h = max(1, Int((Double(b.height) * k).rounded()))
    guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: srgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    c.setFillColor(CGColor(gray: 1, alpha: 1))
    c.fill(CGRect(x: 0, y: 0, width: w, height: h))
    c.interpolationQuality = .high
    c.draw(b, in: CGRect(x: 0, y: 0, width: w, height: h))
    return c.makeImage()
  }

  private static func jpeg(_ b: CGImage, _ quality: Double) -> Data? { encode(b, quality, [:], .jpeg) }

  private static func encode(_ b: CGImage, _ quality: Double, _ more: [CFString: Any], _ type: UTType) -> Data? {
    let to = NSMutableData()
    guard let flat = scale(b, max(b.width, b.height)), let w = CGImageDestinationCreateWithData(to, type.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(w, flat, more.merging([kCGImageDestinationLossyCompressionQuality: quality]) { $1 } as CFDictionary)
    return CGImageDestinationFinalize(w) ? to as Data : nil
  }
}
