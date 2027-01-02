import ImageIO
import Network
import UniformTypeIdentifiers
import XCTest
@testable import RonBooth

/// Chạy với máy chủ thật mở tạm trên máy tính (ios/test/run.mjs).
final class UploadTests: XCTestCase {
  let base = ProcessInfo.processInfo.environment["RON_SERVER"] ?? ""

  func picture(_ w: Int, _ h: Int, type: UTType = .jpeg, place: Bool = false, date: String? = nil, turn: Int = 1) -> Data {
    let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.displayP3)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    c.setFillColor(CGColor(red: .random(in: 0...1), green: 0.5, blue: 0.2, alpha: 1))
    c.fill(CGRect(x: 0, y: 0, width: w, height: h))
    let d = NSMutableData()
    let to = CGImageDestinationCreateWithData(d, type.identifier as CFString, 1, nil)!
    var p: [CFString: Any] = [kCGImagePropertyOrientation: turn]
    if place { p[kCGImagePropertyGPSDictionary] = [kCGImagePropertyGPSLatitude: 10.77, kCGImagePropertyGPSLatitudeRef: "N", kCGImagePropertyGPSLongitude: 106.7, kCGImagePropertyGPSLongitudeRef: "E"] }
    if let date { p[kCGImagePropertyExifDictionary] = [kCGImagePropertyExifDateTimeOriginal: date] }
    CGImageDestinationAddImage(to, c.makeImage()!, p as CFDictionary)
    XCTAssertTrue(CGImageDestinationFinalize(to))
    return d as Data
  }

  func size(_ d: Data) -> [Int] {
    let i = UIImage(data: d)!
    return [Int(i.size.width), Int(i.size.height)]
  }

  func testImages() throws {
    let when = "2026:12:28 10:15:00", at = 1_798_427_700_000
    for type in [UTType.jpeg, .png, .heic] {
      let d = picture(3000, 2000, type: type, place: true, date: when, turn: 6)
      let x = try XCTUnwrap(Images.ready(d, name: "IMG_1.HEIC"), type.identifier)
      XCTAssertEqual(x.name, type == .png ? "IMG_1.png" : "IMG_1.jpg")
      XCTAssertFalse(Images.hasPlace(x.data), "còn vị trí chụp trong \(type.identifier)")
      XCTAssertEqual(Images.takenAt(x.data), at, type.identifier)
      XCTAssertEqual(size(x.data), [2000, 3000])
      if type == .jpeg { XCTAssertEqual(x.data.suffix(500), d.suffix(500), "JPEG không được nén lại") }
    }
    XCTAssertTrue(Images.hasPlace(picture(100, 100, place: true)))
    XCTAssertEqual(Images.ready(picture(10, 10), name: "a.JPG")?.name, "a.JPG")
    XCTAssertNil(Images.ready(Data([1, 2, 3]), name: "a.jpg"))

    let f = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID()).jpg")
    try picture(3000, 2000, date: when, turn: 6).write(to: f)
    let small = try XCTUnwrap(Images.small(f))
    XCTAssertEqual(size(small.view), [1365, 2048])
    XCTAssertEqual(size(small.thumb), [320, 480])
    let light = try XCTUnwrap(Images.small(f, light: true))
    XCTAssertEqual(size(light.view), [1067, 1600])
    XCTAssertEqual(size(light.thumb), [320, 480])
    try Images.fit(f, 2400)
    XCTAssertEqual(size(try Data(contentsOf: f)), [1600, 2400])
    XCTAssertEqual(Images.takenAt(f), at)
    let once = try Data(contentsOf: f)
    try Images.fit(f, 2400)
    XCTAssertEqual(try Data(contentsOf: f), once)
  }

  func testQr() throws {
    let link = "https://photo.ronentertainment.com/a/abcDEF123_-abcDEF1234"
    let i = try XCTUnwrap(Qr.draw(link)?.cgImage)
    // Thêm viền trắng như màn hình thật.
    let c = CGContext(data: nil, width: i.width + 200, height: i.height + 200, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    c.setFillColor(CGColor(gray: 1, alpha: 1))
    c.fill(CGRect(x: 0, y: 0, width: i.width + 200, height: i.height + 200))
    c.draw(i, in: CGRect(x: 100, y: 100, width: i.width, height: i.height))
    let found = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: nil)?.features(in: CIImage(cgImage: c.makeImage()!)) ?? []
    XCTAssertEqual((found.first as? CIQRCodeFeature)?.messageString, link)
  }

  @MainActor final class Heard {
    var sent: [String] = [], late: [String] = [], trash: [String] = [], login = false, bad: [String: String] = [:]
    func hear(_ n: Uploader.News) {
      switch n {
      case let .sent(s, _, thumb):
        sent.append(s.name)
        XCTAssertNotNil(thumb)
        if !FileManager.default.fileExists(atPath: s.file.path) { late.append(s.name) }
      case let .trashed(s): trash.append(s.name)
      case let .changed(_, l, b, _):
        login = l
        bad = b
      }
    }
  }

  func until(_ what: String, _ f: () async -> Bool) async throws {
    for _ in 0..<200 {
      if await f() { return }
      try await Task.sleep(for: .milliseconds(100))
    }
    XCTFail("chờ quá lâu: \(what)")
  }

  @MainActor func testUpload() async throws {
    try XCTSkipIf(base.isEmpty, "cần máy chủ thử")
    let token = try await Api(base: base, token: nil).post("login", ["name": "admin", "password": "admin12345", "keep": true])["token"] as! String
    let api = Api(base: base, token: token)
    let event = try await api.post("event", ["action": "create", "title": "Thử app iPhone"])["id"] as! String
    let store = Store(FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    // Một ảnh nặng hơn 4 MB để phải gửi nhiều đoạn: thêm phần thừa phía sau JPEG.
    try store.keep(picture(4000, 3000) + bytes(9_000_000), event: event, name: "Ảnh số 0.JPG")
    for i in 1..<5 { try store.keep(picture(600 + i, 400), event: event, name: "Ảnh số \(i).JPG") }
    try store.keep(Data([1, 2, 3]), event: event, name: "hong.JPG")

    // Phiên hết hạn: giữ ảnh, đăng nhập lại thì lên tiếp.
    let h = Heard()
    var up = Uploader(store: store, api: Api(base: base, token: "sai-sai-sai-sai-sai-sai"), side: 0) { h.hear($0) }
    await up.start()
    try await until("hết phiên") { h.login }
    XCTAssertEqual(h.sent, [])
    XCTAssertEqual(store.all().count, 6)
    await up.signedIn(api)
    try await until("lên hết") { store.all().count == 1 && !h.bad.isEmpty }
    await up.stop()
    XCTAssertEqual(h.sent.count, 5)
    XCTAssertEqual(h.late, [], "ảnh phải hiện trên web trước khi gửi xong ảnh gốc")
    XCTAssertEqual(Array(h.bad.values), ["Không đọc được ảnh này."])
    XCTAssertEqual(store.all().map(\.name), ["hong.JPG"])
    try FileManager.default.removeItem(at: store.all()[0].file)
    let total = { try await api.post("shots", ["event": event])["total"] as! Int }
    var n = try await total()
    XCTAssertEqual(n, 5)

    // Ảnh chọn có sẵn: chọn lại lần nữa không thành hai ảnh, ảnh đã xoá khỏi album không tự lên lại.
    let pick = picture(500, 500)
    for round in 0..<3 {
      if round == 2 {
        let ids = (try await api.post("shots", ["event": event])["items"] as! [Api.Json]).filter { $0["name"] as? String == "CHON.JPG" }.map { $0["id"] as! String }
        XCTAssertEqual(ids.count, 1)
        _ = try await api.post("trash", ["event": event, "ids": ids])
      }
      XCTAssertTrue(try store.keep(pick, event: event, name: "CHON.JPG", at: 1_798_427_700_000))
      XCTAssertFalse(try store.keep(pick, event: event, name: "CHON.JPG", at: 1_798_427_700_000))
      h.sent = []
      up = Uploader(store: store, api: api, side: 0) { h.hear($0) }
      await up.start()
      try await until("chọn lần \(round)") { store.all().isEmpty }
      await up.stop()
      try await Task.sleep(for: .milliseconds(200))
      XCTAssertEqual(h.sent, round == 2 ? [] : ["CHON.JPG"])
      XCTAssertEqual(h.trash, round == 2 ? ["CHON.JPG"] : [])
      n = try await total()
      XCTAssertEqual(n, round == 2 ? 5 : 6)
    }

    // Mất mạng: giữ nguyên ảnh. Có mạng lại thì tự lên, kèm thu nhỏ theo cỡ đã chọn.
    try store.keep(picture(3000, 2000), event: event, name: "mat-mang.JPG")
    h.sent = []
    up = Uploader(store: store, api: Api(base: "http://localhost:9", token: token), side: 2048) { h.hear($0) }
    await up.start()
    try await Task.sleep(for: .seconds(1))
    XCTAssertEqual(store.all().count, 1)
    XCTAssertEqual(h.sent, [])
    await up.signedIn(api)
    try await until("có mạng lại") { store.all().isEmpty }
    await up.stop()
    XCTAssertEqual(h.sent, ["mat-mang.JPG"])
  }

  /// Đứng giữa app và máy chủ. Kết nối mở lúc dead thì nuốt hết, không bao giờ trả lời, như Wi-Fi vừa mất sóng.
  final class Relay: @unchecked Sendable {
    let door: NWListener, to: NWEndpoint.Port, queue = DispatchQueue(label: "relay")
    private var dead: Bool, slow = 0, held: [NWConnection] = [], count = 0, free = Date()
    /// rate: byte mỗi giây cho cả chiều gửi lên, 0 là không hãm.
    init(_ port: Int, dead: Bool = true, rate: Int = 0) throws {
      self.dead = dead
      slow = rate
      to = NWEndpoint.Port(rawValue: UInt16(port))!
      door = try NWListener(using: .tcp)
      door.newConnectionHandler = { [weak self] c in
        guard let self else { return }
        held.append(c)
        c.start(queue: queue)
        if self.dead {
          count += 1
          return
        }
        let far = NWConnection(host: "localhost", port: to, using: .tcp)
        held.append(far)
        far.start(queue: queue)
        pipe(c, far, self.slow)
        pipe(far, c)
      }
      door.start(queue: queue)
    }
    var stuck: Int { queue.sync { count } }
    func heal() { queue.sync { dead = false } }
    private func pipe(_ a: NWConnection, _ b: NWConnection, _ rate: Int = 0) {
      a.receive(minimumIncompleteLength: 1, maximumLength: rate > 0 ? 1 << 14 : 1 << 16) { d, _, end, e in
        if let d { b.send(content: d, completion: .contentProcessed { _ in }) }
        if end || e != nil { b.send(content: nil, isComplete: true, completion: .contentProcessed { _ in }) } else if rate > 0, let d {
          // Mọi kết nối chung một đường hẹp.
          self.free = max(self.free, Date()) + Double(d.count) / Double(rate)
          self.queue.asyncAfter(deadline: .now() + self.free.timeIntervalSinceNow) { self.pipe(a, b, rate) }
        } else { self.pipe(a, b, rate) }
      }
    }
  }

  @MainActor func testStuck() async throws {
    try XCTSkipIf(base.isEmpty, "cần máy chủ thử")
    let token = try await Api(base: base, token: nil).post("login", ["name": "admin", "password": "admin12345", "keep": true])["token"] as! String
    let event = try await Api(base: base, token: token).post("event", ["action": "create", "title": "Thử đổi mạng"])["id"] as! String
    // Lần đầu: app biết máy đổi mạng. Lần sau: không ai báo, app phải tự thấy kết nối đứng im.
    for told in [true, false] {
      let relay = try Relay(URL(string: base)!.port!)
      defer { relay.door.cancel() }
      try await until("mở cổng") { (relay.door.port?.rawValue ?? 0) != 0 }
      let store = Store(FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
      for i in 0..<4 { try store.keep(picture(900 + i, 700), event: event, name: "KET\(told)\(i).JPG") }
      let h = Heard()
      let up = Uploader(store: store, api: Api(base: "http://localhost:\(relay.door.port!.rawValue)", token: token), side: 0, patience: told ? 60 : 2) { h.hear($0) }
      await up.start()
      try await until("kẹt") { relay.stuck > 0 }
      try await Task.sleep(for: .milliseconds(500))
      XCTAssertEqual(h.sent, [])
      relay.heal()
      let from = Date()
      if told { await up.moved() }
      try await until("gửi lại, báo \(told)") { store.all().isEmpty }
      print("GUI LAI báo \(told): \(Int(-from.timeIntervalSinceNow * 1000)) ms")
      if told { XCTAssertLessThan(-from.timeIntervalSinceNow, 6) }
      await up.stop()
      XCTAssertEqual(h.sent.count, 4)
      XCTAssertEqual(h.bad, [:])
    }
  }

  /// Mạng hẹp 200 KB mỗi giây: ảnh vừa chụp phải lên trước ảnh gốc đang gửi dở.
  @MainActor func testNarrow() async throws {
    try XCTSkipIf(base.isEmpty, "cần máy chủ thử")
    let token = try await Api(base: base, token: nil).post("login", ["name": "admin", "password": "admin12345", "keep": true])["token"] as! String
    let event = try await Api(base: base, token: token).post("event", ["action": "create", "title": "Thử mạng hẹp"])["id"] as! String
    let relay = try Relay(URL(string: base)!.port!, dead: false, rate: 200_000)
    defer { relay.door.cancel() }
    try await until("mở cổng") { (relay.door.port?.rawValue ?? 0) != 0 }
    let store = Store(FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    try store.keep(picture(1000, 700) + bytes(4_000_000), event: event, name: "NANG.JPG")
    let h = Heard()
    let up = Uploader(store: store, api: Api(base: "http://localhost:\(relay.door.port!.rawValue)", token: token), side: 0) { h.hear($0) }
    await up.start()
    try await until("bản xem đầu") { h.sent == ["NANG.JPG"] }
    // Đợi đoạn đầu của ảnh gốc xong để app biết mạng hẹp.
    try await Task.sleep(for: .seconds(8))
    let from = Date()
    try store.keep(picture(1000, 701), event: event, name: "MOI.JPG")
    await up.wake()
    try await until("ảnh mới") { h.sent.contains("MOI.JPG") }
    print("MANG HEP ảnh mới lên sau \(Int(-from.timeIntervalSinceNow * 1000)) ms")
    XCTAssertLessThan(-from.timeIntervalSinceNow, 8)
    XCTAssertTrue(store.all().contains { $0.name == "NANG.JPG" }, "ảnh gốc nặng phải còn đang gửi")
    await up.stop()
    XCTAssertEqual(h.bad, [:])
  }

  /// Có đường thẳng thì ảnh đi đường thẳng; đường thẳng im lặng thì tự về đường thường.
  @MainActor func testNear() async throws {
    try XCTSkipIf(base.isEmpty, "cần máy chủ thử")
    let token = try await Api(base: base, token: nil).post("login", ["name": "admin", "password": "admin12345", "keep": true])["token"] as! String
    let event = try await Api(base: base, token: token).post("event", ["action": "create", "title": "Thử đường thẳng"])["id"] as! String
    XCTAssertEqual(Api(base: Api.server, token: nil).near, Api.nas)
    XCTAssertNil(Api(base: base, token: nil).near)
    for dead in [false, true] {
      Api.moved()
      let relay = try Relay(URL(string: base)!.port!, dead: dead)
      defer { relay.door.cancel() }
      try await until("mở cổng") { (relay.door.port?.rawValue ?? 0) != 0 }
      let near = "http://localhost:\(relay.door.port!.rawValue)"
      let store = Store(FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
      for i in 0..<3 { try store.keep(picture(800 + i, 600), event: event, name: "THANG\(dead)\(i).JPG") }
      let h = Heard()
      // Đường thường hỏng hẳn khi thử đường thẳng tốt: ảnh lên được nghĩa là đã đi đường thẳng.
      let up = Uploader(store: store, api: Api(base: dead ? base : "http://localhost:9", token: token, near: near), side: 0) { h.hear($0) }
      await up.start()
      try await until("lên hết, đường thẳng \(dead ? "hỏng" : "tốt")") { store.all().isEmpty }
      await up.stop()
      XCTAssertEqual(h.sent.count, 3)
      XCTAssertEqual(relay.stuck > 0, dead)
    }
    Api.moved()
  }

  @MainActor func testAddress() {
    XCTAssertEqual(Model.address(" https://photo.ronentertainment.com/anh/ "), "https://photo.ronentertainment.com")
    XCTAssertNil(Model.address("http://photo.ronentertainment.com"))
    XCTAssertNil(Model.address("https://"))
  }
}
