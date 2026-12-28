import UIKit
import XCTest
@testable import RonBooth

/// ba-nguoi.jpg là ảnh mẫu có sẵn của trang quản lý, người trong ảnh không có thật.
final class RetouchTests: XCTestCase {
  func model() throws -> (URL, CGImage) {
    let u = try XCTUnwrap(Bundle(for: RetouchTests.self).url(forResource: "ba-nguoi", withExtension: "jpg"))
    return (u, try XCTUnwrap(Images.quick(u, 1024)))
  }

  /// Điểm ảnh 8 bit sRGB, 4 byte mỗi điểm.
  func pixels(_ i: CGImage) -> [UInt8] {
    var p = [UInt8](repeating: 0, count: i.width * i.height * 4)
    let c = CGContext(data: &p, width: i.width, height: i.height, bitsPerComponent: 8, bytesPerRow: i.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    c.draw(i, in: CGRect(x: 0, y: 0, width: i.width, height: i.height))
    return p
  }

  /// Màu trung bình trong ô vuông quanh một điểm (tỉ lệ 0...1).
  func mean(_ i: CGImage, _ at: CGPoint, _ r: Int = 3) -> [Double] {
    let p = pixels(i), x = Int(at.x * CGFloat(i.width)), y = Int(at.y * CGFloat(i.height))
    var s = [0.0, 0, 0], n = 0.0
    for b in y - r...y + r { for a in x - r...x + r {
      for c in 0..<3 { s[c] += Double(p[(b * i.width + a) * 4 + c]) }
      n += 1
    } }
    return s.map { $0 / n }
  }

  func show(_ i: CGImage, _ name: String) {
    let a = XCTAttachment(image: UIImage(cgImage: i))
    a.name = name
    a.lifetime = .keepAlways
    add(a)
  }

  func testTone() throws {
    // Mức 0 giữ nguyên, và cùng số với bảng tra của bản Windows.
    let same = Retouch.table(Tone())
    for i in 0..<256 { XCTAssertEqual(Double(same[i * 3]), Double(i) / 255, accuracy: 1e-5) }
    let (_, b) = try model()
    let wall = CGPoint(x: 0.5, y: 0.1), was = mean(b, wall)
    for t in [Tone(light: 100), Tone(light: -100), Tone(warm: 100), Tone(warm: -60)] {
      let i = try XCTUnwrap(Retouch.apply(b, t)), now = mean(i, wall), table = Retouch.table(t)
      for c in 0..<3 { XCTAssertEqual(now[c], Double(table[Int(was[c].rounded()) * 3 + c]) * 255, accuracy: 3, "\(t) kênh \(c)") }
      XCTAssertEqual([i.width, i.height], [b.width, b.height])
    }
    show(b, "chinh-0-goc")
    show(try XCTUnwrap(Retouch.apply(b, Tone(light: 50, warm: 40))), "chinh-1-sang-am")
    show(try XCTUnwrap(Retouch.apply(b, Tone(light: -50, warm: -40))), "chinh-2-toi-lanh")
  }

  func testSkin() throws {
    let (_, b) = try model()
    let i = try XCTUnwrap(Retouch.apply(b, Tone(smooth: 10)))
    show(i, "chinh-3-min-da")
    /// Độ gợn: chênh lệch trung bình giữa hai điểm cạnh nhau.
    func rough(_ i: CGImage, _ r: CGRect) -> Double {
      let p = pixels(i)
      var s = 0.0, n = 0.0
      for y in Int(r.minY)..<Int(r.maxY) { for x in Int(r.minX)..<Int(r.maxX) {
        s += abs(Double(p[(y * i.width + x) * 4 + 1]) - Double(p[(y * i.width + x + 1) * 4 + 1]))
        n += 1
      } }
      return s / n
    }
    // Trán người bên phải mịn đi, áo xanh không đổi.
    let brow = CGRect(x: 690, y: 145, width: 50, height: 25), shirt = CGRect(x: 700, y: 450, width: 100, height: 100)
    XCTAssertLessThan(rough(i, brow), rough(b, brow) * 0.8)
    XCTAssertEqual(rough(i, shirt), rough(b, shirt), accuracy: 0.3)
  }

  func testMakeup() throws {
    let (_, b) = try model()
    let faces = Retouch.find(b)
    XCTAssertEqual(faces.count, 3, "phải thấy ba khuôn mặt")
    guard faces.count == 3 else { return }
    var t = Tone(lips: 100, blush: 100, shade: "do", faces: faces)
    show(try XCTUnwrap(Retouch.apply(b, t)), "chinh-4-trang-diem-dam")
    t.lips = 50
    t.blush = 50
    t.shade = "hong"
    t.smooth = 5
    show(try XCTUnwrap(Retouch.apply(b, t)), "chinh-5-trang-diem-vua")
    // Chỉ người ở giữa: má và môi hồng lên, hai người bên cạnh và phông giữ nguyên.
    t = Tone(lips: 100, blush: 100, faces: faces)
    t.faces![0].off = true
    t.faces![2].off = true
    let i = try XCTUnwrap(Retouch.apply(b, t))
    show(i, "chinh-6-chi-nguoi-giua")
    func red(_ i: CGImage, _ p: CGPoint) -> Double { let m = mean(i, p); return m[0] - m[1] }
    for c in faces[1].cheeks { XCTAssertGreaterThan(red(i, c), red(b, c) + 6) }
    for p in faces[0].cheeks + faces[2].cheeks + [CGPoint(x: 0.5, y: 0.1)] {
      for (x, y) in zip(mean(i, p), mean(b, p)) { XCTAssertEqual(x, y, accuracy: 1.5) }
    }
    // Mặt nằm đúng chỗ trong ảnh.
    for (f, x) in zip(faces, [0.33, 0.51, 0.70]) { XCTAssertEqual(f.box.midX, x, accuracy: 0.04) }
  }

  func testFile() throws {
    let (u, _) = try model()
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let desk = Store(root.appendingPathComponent("a")), line = Store(root.appendingPathComponent("b"))
    let d = try Data(contentsOf: u)
    let s = try XCTUnwrap(desk.place(d, event: "sk", name: "A.jpg", at: 5))
    XCTAssertNil(try desk.place(d, event: "sk", name: "A.jpg", at: 5))
    try line.keep(Data([1]), event: "sk", name: "A.jpg", at: 5)
    let t = Tone(light: 60, lips: 40)
    try line.accept(s, tone: t)
    XCTAssertTrue(desk.all().isEmpty)
    let moved = try XCTUnwrap(line.all().last)
    XCTAssertEqual([line.all().count, moved.at], [2, 6], "ảnh trùng giờ và tên không được đè nhau")
    XCTAssertEqual(Tone.attached(to: moved.file), t)
    try Images.fit(moved.file, 800)
    let once = try Data(contentsOf: moved.file)
    XCTAssertNotEqual(once, d)
    XCTAssertNil(Tone.attached(to: moved.file))
    XCTAssertEqual(Images.quick(moved.file, 5000)?.width, 800)
    try Images.fit(moved.file, 800)
    XCTAssertEqual(try Data(contentsOf: moved.file), once, "không được chỉnh hai lần")
    XCTAssertEqual(line.all().count, 2)
  }

  /// Ảnh 24 triệu điểm như máy ảnh thật.
  func testBig() throws {
    let (_, b) = try model()
    let f = UIGraphicsImageRendererFormat()
    f.scale = 1
    let d = UIGraphicsImageRenderer(size: CGSize(width: 6000, height: 4000), format: f).jpegData(withCompressionQuality: 0.9) { _ in UIImage(cgImage: b).draw(in: CGRect(x: 0, y: 0, width: 6000, height: 4000)) }
    let u = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID()).jpg")
    try d.write(to: u)
    try Tone(light: 30, warm: 20, smooth: 6, lips: 60, blush: 60).attach(to: u)
    let from = Date()
    try Images.fit(u, 0)
    print("CHINH 24MP \(Int(-from.timeIntervalSinceNow * 1000)) ms")
    let x = try XCTUnwrap(Images.quick(u, 9000))
    XCTAssertEqual([x.width, x.height], [6000, 4000])
    show(try XCTUnwrap(Images.quick(u, 1024)), "chinh-7-anh-lon")
  }
}
