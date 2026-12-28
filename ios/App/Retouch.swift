import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import Vision

/// Mức chỉnh cho một ảnh, cùng thang với bản Windows (src/shared/tone.ts). 0 là giữ nguyên.
struct Tone: Codable, Equatable, Sendable {
  /// -100 tối hơn, 100 sáng hơn.
  var light = 0.0
  /// -100 lạnh hơn, 100 ấm hơn.
  var warm = 0.0
  /// Mịn da 0...10.
  var smooth = 0.0
  /// Son môi và má hồng 0...100.
  var lips = 0.0
  var blush = 0.0
  var shade = Shade.all[0].id
  /// Khuôn mặt đã tìm thấy; nil là chưa tìm.
  var faces: [Face]?

  var isColored: Bool { light != 0 || warm != 0 }
  var isMadeUp: Bool { lips > 0 || blush > 0 }
  var isOn: Bool { isColored || smooth > 0 || isMadeUp }

  /// Cùng mức nhưng cho ảnh khác: bỏ các khuôn mặt của ảnh này.
  var plain: Tone {
    var t = self
    t.faces = nil
    return t
  }

  // Mức chỉnh đi kèm file ảnh trong hàng chờ. Chỉnh xong thì file mới thay file cũ và không còn mức nữa, nên không bao giờ chỉnh hai lần.
  private static let mark = "vn.ron.chinh"

  func attach(to f: URL) throws {
    let d = try JSONEncoder().encode(self)
    let r = d.withUnsafeBytes { setxattr(f.path, Tone.mark, $0.baseAddress, d.count, 0, 0) }
    if r != 0 { throw Trouble("Không ghi được mức chỉnh vào ảnh.") }
  }

  static func attached(to f: URL) -> Tone? {
    let n = getxattr(f.path, mark, nil, 0, 0, 0)
    if n <= 0 { return nil }
    var d = Data(count: n)
    let r = d.withUnsafeMutableBytes { getxattr(f.path, mark, $0.baseAddress, n, 0, 0) }
    return r == n ? try? JSONDecoder().decode(Tone.self, from: d) : nil
  }
}

struct Shade: Identifiable {
  let id: String, label: String
  let lip: UInt32, blush: UInt32
  /// Môi đậm hơn màu môi thật bao nhiêu: 1 là giữ độ sáng cũ.
  let depth: Double

  static let all = [
    Shade(id: "hong", label: "Hồng", lip: 0xc8465f, blush: 0xe8746f, depth: 0.88),
    Shade(id: "cam", label: "Cam đất", lip: 0xc04a33, blush: 0xe67d58, depth: 0.82),
    Shade(id: "do", label: "Đỏ", lip: 0xb8142a, blush: 0xe4685f, depth: 0.68),
  ]
}

/// Các vùng trang điểm của một khuôn mặt, theo tỉ lệ 0...1 của ảnh, gốc ở góc trên bên trái.
struct Face: Codable, Equatable, Sendable {
  var oval: [CGPoint], lips: [CGPoint], mouth: [CGPoint], cheeks: [CGPoint]
  /// Không trang điểm người này.
  var off = false

  var box: CGRect {
    let x = oval.map(\.x), y = oval.map(\.y)
    guard let a = x.min(), let b = x.max(), let c = y.min(), let d = y.max() else { return .zero }
    return CGRect(x: a, y: c, width: b - a, height: d - c)
  }
}

/// Chỉnh sáng, màu, mịn da và trang điểm ngay trên máy, không gửi ảnh đi đâu. Công thức theo bản Windows để hai bên ra ảnh giống nhau.
enum Retouch {
  private static let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
  /// Tính trên giá trị sRGB như trình duyệt, không phải ánh sáng tuyến tính như mặc định của Core Image.
  private static let context = CIContext(options: [.workingColorSpace: srgb, .cacheIntermediates: false])

  private static let queue = DispatchQueue(label: "chinh-thu", qos: .userInteractive)

  /// Việc của màn chỉnh ảnh đi hàng riêng, không phải chờ ảnh lớn đang gửi.
  static func work<T>(_ f: @escaping () throws -> T?) async throws -> T {
    try await withCheckedThrowingContinuation { c in
      queue.async {
        c.resume(with: Result { try autoreleasepool {
          guard let x = try f() else { throw Trouble("Không đọc được ảnh này.") }
          return x
        } })
      }
    }
  }

  static func apply(_ b: CGImage, _ t: Tone) -> CGImage? {
    var t = t
    if t.isMadeUp && t.faces == nil { t.faces = find(b) }
    let i = CIImage(cgImage: b)
    return context.createCGImage(draw(i, t), from: i.extent, format: .RGBA8, colorSpace: srgb)
  }

  static func draw(_ i: CIImage, _ t: Tone) -> CIImage {
    var o = i
    if t.isColored { o = tone(o, t) }
    if t.smooth > 0 { o = smooth(o, t.smooth) }
    if t.isMadeUp { for f in t.faces ?? [] where !f.off { o = paint(o, f, t, from: i) } }
    return o.cropped(to: i.extent)
  }

  // MARK: Sáng và màu

  static func table(_ t: Tone) -> [Float] {
    func clamp(_ v: Double) -> Double { v.isFinite ? min(100, max(-100, v)) : 0 }
    func linear(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
    func gamma(_ v: Double) -> Double { v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1 / 2.4) - 0.055 }
    let gain = pow(2, clamp(t.light) / 100 * 1.8), shift = clamp(t.warm) / 100 * 0.6
    let r = pow(2, shift), b = pow(2, -shift)
    // Chia lại để đổi nhiệt độ màu không làm ảnh sáng lên hay tối đi.
    let norm = 0.2126 * r + 0.7152 + 0.0722 * b
    var out: [Float] = []
    out.reserveCapacity(768)
    for i in 0..<256 {
      let x = linear(Double(i) / 255)
      // Vùng tối nhân đủ, càng gần trắng càng ít đổi: da và áo trắng không bị cháy.
      let lit = x * gain / (1 + x * (gain - 1))
      for k in [r / norm, 1 / norm, b / norm] { out.append(Float(gamma(min(1, lit * k)))) }
    }
    return out
  }

  private static func curves(_ i: CIImage, _ table: [Float]) -> CIImage {
    let f = CIFilter.colorCurves()
    f.inputImage = i
    f.curvesData = table.withUnsafeBufferPointer { Data(buffer: $0) }
    f.curvesDomain = CIVector(x: 0, y: 1)
    f.colorSpace = srgb
    return f.outputImage ?? i
  }

  private static func tone(_ i: CIImage, _ t: Tone) -> CIImage { curves(i, table(t)) }

  // MARK: Mịn da

  /// Bảng 64 mức mỗi kênh: màu (0...255) vào, mức áp (0...1) ra.
  private static func cube(_ f: (Float, Float, Float) -> Float) -> Data {
    let n = 64, step = Float(255) / 63
    var out = [Float](repeating: 1, count: n * n * n * 4), at = 0
    for b in 0..<n {
      for g in 0..<n {
        for r in 0..<n {
          let v = f(Float(r) * step, Float(g) * step, Float(b) * step)
          out[at] = v
          out[at + 1] = v
          out[at + 2] = v
          at += 4
        }
      }
    }
    return out.withUnsafeBufferPointer { Data(buffer: $0) }
  }

  private static func level(_ i: CIImage, _ table: Data) -> CIImage {
    let c = CIFilter.colorCube()
    c.inputImage = i
    c.cubeDimension = 64
    c.cubeData = table
    return c.outputImage ?? i
  }

  private static func times(_ a: CIImage, _ b: CIImage) -> CIImage {
    let m = CIFilter.multiplyCompositing()
    m.inputImage = a
    m.backgroundImage = b
    return m.outputImage ?? a
  }

  /// Mức giống da của từng màu theo YCbCr, biên mềm.
  private static let skin = cube { r, g, b in
    func soft(_ v: Float, _ lo: Float, _ hi: Float) -> Float {
      if v < lo - 8 || v > hi + 8 { return 0 }
      return v < lo ? (v - lo + 8) / 8 : v > hi ? (hi + 8 - v) / 8 : 1
    }
    let cb: Float = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
    let cr: Float = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
    return soft(cb, 77, 127) * soft(cr, 133, 175)
  }

  /// Trộn với bản làm mờ, chỉ ở vùng có màu da và không phải đường viền: mắt, tóc, mép môi vẫn nét.
  private static func smooth(_ i: CIImage, _ strength: Double) -> CIImage {
    let s = min(10, max(0, strength)), all = i.extent
    let radius = max(1, min(all.width, all.height) / 220 * (0.6 + s / 10))
    let blur = i.clampedToExtent().applyingGaussianBlur(sigma: radius).cropped(to: all)
    let apart = CIFilter.colorAbsoluteDifference()
    apart.inputImage = i
    apart.inputImage2 = blur
    guard let d = apart.outputImage else { return i }
    // Tổng độ lệch ba kênh, 1 ứng với 128 mức; lệch hơn thế thì đã coi là đường viền.
    let k = 255.0 / 128
    let sum = matrix(d, [k, k, k], [k, k, k], [k, k, k])
    let keep = (0..<256).flatMap { n -> [Float] in
      let x = Double(n) / 255 * 128
      let v = Float(exp(-x * x / (3 * 2 * 14 * 14)) * s / 10 * 0.9)
      return [v, v, v]
    }
    return blend(blur, over: i, times(level(i, skin), curves(sum, keep)))
  }

  private static func matrix(_ i: CIImage, _ r: [Double], _ g: [Double], _ b: [Double]) -> CIImage {
    let m = CIFilter.colorMatrix()
    m.inputImage = i
    m.rVector = CIVector(x: r[0], y: r[1], z: r[2], w: 0)
    m.gVector = CIVector(x: g[0], y: g[1], z: g[2], w: 0)
    m.bVector = CIVector(x: b[0], y: b[1], z: b[2], w: 0)
    m.aVector = CIVector(x: 0, y: 0, z: 0, w: 0)
    m.biasVector = CIVector(x: 0, y: 0, z: 0, w: 1)
    return m.outputImage ?? i
  }

  private static func blend(_ top: CIImage, over i: CIImage, _ mask: CIImage?) -> CIImage {
    let f = CIFilter.blendWithMask()
    f.inputImage = top
    f.backgroundImage = i
    f.maskImage = mask
    return f.outputImage ?? i
  }

  // MARK: Trang điểm

  /// Mức được tô son của từng điểm quanh miệng, để son không lem lên răng: khoảng miệng hở mà Vision báo hẹp hơn nụ cười thật nên chỉ trừ khoảng đó là chưa đủ.
  /// So độ đỏ (đỏ trên xanh lá) với chính môi trong ảnh như bản Windows, vì dưới đèn vàng thì răng cũng đậm màu. `lips` theo điểm ảnh, gốc ở góc dưới bên trái.
  private static func spareTeeth(_ i: CIImage, _ lips: [CGPoint]) -> CIImage? {
    guard lips.count > 2 else { return nil }
    let xs = lips.map(\.x), ys = lips.map(\.y), wide = xs.max()! - xs.min()!
    let box = CGRect(x: xs.min()!, y: ys.min()!, width: wide, height: ys.max()! - ys.min()!).insetBy(dx: -wide * 0.1, dy: -wide * 0.1).integral.intersection(i.extent)
    guard box.width >= 4, box.height >= 4 else { return nil }
    let k = min(1, 400 / max(box.width, box.height)), w = Int((box.width * k).rounded(.up)), h = Int((box.height * k).rounded(.up))
    let small = i.clampedToExtent().transformed(by: CGAffineTransform(translationX: -box.minX, y: -box.minY).concatenating(CGAffineTransform(scaleX: k, y: k)))
    var px = [UInt8](repeating: 0, count: w * h * 4), inside = [UInt8](repeating: 0, count: w * h), core = inside
    context.render(small, toBitmap: &px, rowBytes: w * 4, bounds: CGRect(x: 0, y: 0, width: w, height: h), format: .RGBA8, colorSpace: srgb)
    let gray = CGColorSpace(name: CGColorSpace.genericGrayGamma2_2)!
    // Sát viền ngoài của môi thì không có răng: core chừa chỗ đó ra, để môi trên nhạt màu vẫn được tô liền.
    func mouth(_ to: inout [UInt8], rim: CGFloat) { to.withUnsafeMutableBytes { m in
      guard let c = CGContext(data: m.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: gray, bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return }
      c.setFillColor(gray: 1, alpha: 1)
      let edge = CGMutablePath()
      edge.addLines(between: lips.map { CGPoint(x: ($0.x - box.minX) * k, y: ($0.y - box.minY) * k) })
      edge.closeSubpath()
      c.addPath(edge)
      c.fillPath()
      if rim > 0 {
        c.setStrokeColor(gray: 0, alpha: 1)
        c.setLineWidth(rim * 2)
        c.setLineJoin(.round)
        c.addPath(edge)
        c.strokePath()
      }
    } }
    mouth(&inside, rim: 0)
    mouth(&core, rim: wide * k * 0.045)
    func red(_ n: Int) -> Double { (Double(px[n * 4]) + 1) / (Double(px[n * 4 + 1]) + 1) }
    let all = inside.indices.filter { inside[$0] > 200 }.map(red).sorted()
    // Lấy mức ở ba phần tư chứ không ở giữa: khi cười rộng, răng chiếm nhiều chỗ trong vùng này.
    guard !all.isEmpty else { return nil }
    let usual = all[all.count * 3 / 4]
    let out = core.indices.map { n -> UInt8 in
      let lip: Double = min(1, max(0, (red(n) / usual - 0.73) / 0.08))
      let hold: Double = Double(core[n]) * (1 - lip)
      return UInt8(255 - hold)
    }
    guard let d = CGDataProvider(data: Data(out) as CFData),
          let g = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: w, space: gray, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: d, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return nil }
    return CIImage(cgImage: g, options: [.colorSpace: NSNull()]).transformed(by: CGAffineTransform(scaleX: 1 / k, y: 1 / k).concatenating(CGAffineTransform(translationX: box.minX, y: box.minY)))
  }

  private static func paint(_ i: CIImage, _ f: Face, _ t: Tone, from plain: CIImage) -> CIImage {
    let all = i.extent, w = all.width, h = all.height
    // Mặt quay nghiêng thì bề ngang hẹp lại, lấy thêm theo bề cao để má hồng không teo mất.
    let size = max(f.box.width * w, f.box.height * h * 0.7)
    guard size > 4, let shade = Shade.all.first(where: { $0.id == t.shade }) ?? Shade.all.first else { return i }
    // Mặt nạ vẽ riêng trong khung mặt, nới ra một chút cho viền mềm.
    let area = CGRect(x: f.box.minX * w, y: (1 - f.box.maxY) * h, width: f.box.width * w, height: f.box.height * h).insetBy(dx: -size * 0.1, dy: -size * 0.1).integral
    let k = min(1, 700 / max(area.width, area.height))
    func at(_ p: CGPoint) -> CGPoint { CGPoint(x: (p.x * w - area.minX) * k, y: ((1 - p.y) * h - area.minY) * k) }
    let unit = size * k
    var o = i
    func tint(_ amount: Double, _ color: UInt32, _ depth: Double, _ soft: Double, _ gate: CIImage? = nil, _ draw: (CGContext) -> Void) {
      guard amount > 0, let c = CGContext(data: nil, width: max(1, Int(area.width * k)), height: max(1, Int(area.height * k)), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.genericGrayGamma2_2)!, bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return }
      draw(c)
      guard let g = c.makeImage() else { return }
      // Không đổi hệ màu: giá trị trong mặt nạ là mức tô, không phải màu.
      let m = CIImage(cgImage: g, options: [.colorSpace: NSNull()]).applyingGaussianBlur(sigma: soft)
        .transformed(by: CGAffineTransform(scaleX: area.width / CGFloat(g.width), y: area.height / CGFloat(g.height)).concatenating(CGAffineTransform(translationX: area.minX, y: area.minY)))
      var mask = matrix(m, [amount, 0, 0], [amount, 0, 0], [amount, 0, 0]).composited(over: CIImage(color: .black)).cropped(to: all)
      if let gate { mask = times(mask, gate.composited(over: CIImage(color: .black)).cropped(to: all)) }
      // Chỉ mượn sắc của màu son, độ sáng lấy theo chính vùng đó: giữ được bóng, nếp môi, hợp cả da sáng lẫn da ngăm.
      let v = [Double(color >> 16 & 255), Double(color >> 8 & 255), Double(color & 255)]
      let luma = 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2]
      let row = v.map { x in [0.299, 0.587, 0.114].map { $0 * x / luma * depth } }
      let clamp = CIFilter.colorClamp()
      clamp.inputImage = matrix(o, row[0], row[1], row[2])
      o = blend(clamp.outputImage ?? o, over: o, mask)
    }
    func fill(_ c: CGContext, _ p: [CGPoint], _ gray: CGFloat) {
      guard p.count > 2 else { return }
      c.setFillColor(gray: gray, alpha: 1)
      c.addLines(between: p.map(at))
      c.closePath()
      c.fillPath()
    }
    tint(min(100, t.blush) / 100 * 0.38, shade.blush, 0.97, unit * 0.01) { c in
      // Hai quầng mờ dần ở gò má, không lem ra ngoài khuôn mặt.
      c.addLines(between: f.oval.map(at))
      c.closePath()
      c.clip()
      let g = CGGradient(colorSpace: CGColorSpace(name: CGColorSpace.genericGrayGamma2_2)!, colorComponents: [1, 1, 1, 0.72, 1, 0.2, 1, 0], locations: [0, 0.35, 0.7, 1], count: 4)!
      for p in f.cheeks { c.drawRadialGradient(g, startCenter: at(p), startRadius: 0, endCenter: at(p), endRadius: unit * 0.24, options: []) }
    }
    // Xét răng trên màu chưa chỉnh.
    let gate = t.lips > 0 ? spareTeeth(plain, f.lips.map { CGPoint(x: $0.x * w, y: (1 - $0.y) * h) }) : nil
    tint(min(100, t.lips) / 100 * 0.8, shade.lip, shade.depth, max(0.5, unit * 0.008), gate) { c in
      fill(c, f.lips, 1)
      fill(c, f.mouth, 0)
    }
    return o
  }

  // MARK: Tìm khuôn mặt

  /// Tìm khuôn mặt ngay trên máy, xếp từ trái sang phải. Không nhận được thì trả về mảng trống.
  static func find(_ b: CGImage) -> [Face] {
    let r = VNDetectFaceLandmarksRequest()
    #if targetEnvironment(simulator)
    r.usesCPUOnly = true
    #endif
    do { try VNImageRequestHandler(cgImage: b, orientation: .up).perform([r]) } catch {
      Diary.shared.add("tìm khuôn mặt: \((error as NSError).code) \(error.localizedDescription)")
      return []
    }
    return (r.results ?? []).compactMap { face($0, CGFloat(b.width), CGFloat(b.height)) }.sorted { $0.box.midX < $1.box.midX }
  }

  private static func face(_ o: VNFaceObservation, _ w: CGFloat, _ h: CGFloat) -> Face? {
    guard o.confidence > 0.4, let m = o.landmarks, let jaw = m.faceContour, let lips = m.outerLips, let mouth = m.innerLips, let one = m.leftEye, let two = m.rightEye else { return nil }
    let size = CGSize(width: w, height: h)
    func points(_ r: VNFaceLandmarkRegion2D) -> [CGPoint] { r.pointsInImage(imageSize: size).map { CGPoint(x: $0.x, y: h - $0.y) } }
    func mid(_ p: [CGPoint]) -> CGPoint { CGPoint(x: p.map(\.x).reduce(0, +) / CGFloat(p.count), y: p.map(\.y).reduce(0, +) / CGFloat(p.count)) }
    let edge = points(jaw), mouthAll = points(lips), eyes = [mid(points(one)), mid(points(two))].sorted { $0.x < $1.x }
    guard edge.count > 4, mouthAll.count > 4, points(one).count > 2, points(two).count > 2 else { return nil }
    // Viền Vision cho chỉ có từ tai này qua cằm tới tai kia: vẽ thêm vòng trán.
    let a = edge[0], z = edge[edge.count - 1], c = mid([a, z]), chin = edge[edge.count / 2]
    let half = CGPoint(x: (z.x - a.x) / 2, y: (z.y - a.y) / 2), up = CGPoint(x: (c.x - chin.x) * 0.55, y: (c.y - chin.y) * 0.55)
    let top = (1..<12).map { n -> CGPoint in
      let t = Double(n) / 12 * .pi
      return CGPoint(x: c.x + half.x * cos(t) + up.x * sin(t), y: c.y + half.y * cos(t) + up.y * sin(t))
    }
    // Gò má: giữa mắt và khoé miệng cùng bên, nhích ra ngoài.
    let corners = [mouthAll.min { $0.x < $1.x }!, mouthAll.max { $0.x < $1.x }!]
    let across = CGPoint(x: eyes[1].x - eyes[0].x, y: eyes[1].y - eyes[0].y)
    let cheeks = [0, 1].map { n -> CGPoint in
      let out: CGFloat = n == 0 ? -0.2 : 0.2
      return CGPoint(x: (eyes[n].x + corners[n].x) / 2 + across.x * out, y: (eyes[n].y + corners[n].y) / 2 + across.y * out)
    }
    func part(_ p: [CGPoint]) -> [CGPoint] { p.map { CGPoint(x: ($0.x / w * 1e5).rounded() / 1e5, y: ($0.y / h * 1e5).rounded() / 1e5) } }
    return Face(oval: part(edge + top), lips: part(mouthAll), mouth: part(points(mouth)), cheeks: part(cheeks))
  }
}
