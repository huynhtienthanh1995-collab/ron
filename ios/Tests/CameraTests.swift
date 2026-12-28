import XCTest
@testable import RonBooth

final class Got: Shots {
  var names: [String] = [], skippedNames: [String] = [], data: [Data] = []
  func save(_ name: String, _ d: Data) async throws {
    names.append(name)
    data.append(d)
  }
  func skipped(_ name: String) async { skippedNames.append(name) }
}

func bytes(_ n: Int) -> Data {
  var x = UInt32(truncatingIfNeeded: n) | 1
  var d = Data([0xff, 0xd8, 0xff])
  while d.count < n {
    x = x &* 1_664_525 &+ 1_013_904_223
    d.append(UInt8(x >> 24))
  }
  return d
}

final class CameraTests: XCTestCase {
  func jpg(_ n: String, _ size: Int) -> FakeCamera.Shot { .init(name: n, format: 0x3801, data: bytes(size)) }
  func open(_ f: FakeCamera, _ g: Got) async throws -> Camera { try await Camera.open(f, g) { _ in } }
  func drain(_ c: Camera) async throws { while try await c.poll() {} }

  func testSony() async throws {
    for odd in [false, true] {
      let f = FakeCamera(.sony, "Sony Corporation", "ILCE-7M4"), g = Got()
      f.odd = odd
      let c = try await open(f, g)
      XCTAssertEqual(c.model, "Sony ILCE-7M4")
      XCTAssertEqual(f.target, 17)
      XCTAssertEqual(c.hint, "")
      let early = try await c.poll()
      XCTAssertFalse(early)
      f.shoot(jpg("DSC1.JPG", 3_000_000), .init(name: "DSC2.ARW", format: 0xb101, data: bytes(4000)), jpg("DSC2.JPG", 500))
      try await drain(c)
      XCTAssertEqual(g.names, ["DSC1.JPG", "DSC2.JPG"])
      XCTAssertEqual(g.skippedNames, ["DSC2.ARW"])
      XCTAssertEqual(g.data[0], bytes(3_000_000))
      XCTAssertEqual(f.errors, [])
      f.dead = true
      do {
        _ = try await c.poll()
        XCTFail("rút cáp phải báo lỗi")
      } catch {}
    }
  }

  func testWrongMode() async throws {
    for f in [FakeCamera(.sony, "Sony", "ILCE-7M4"), FakeCamera(.lumix, "Panasonic", "DC-S5M2X")] {
      f.mode = false
      do {
        _ = try await open(f, Got())
        XCTFail("phải nhắc đổi chế độ")
      } catch is Stop {}
    }
  }

  func testLumix() async throws {
    let f = FakeCamera(.lumix, "Panasonic", "DC-S5M2X"), g = Got()
    f.shoot(jpg("CU.JPG", 900))
    let c = try await open(f, g)
    XCTAssertEqual(c.model, "Lumix DC-S5M2X")
    XCTAssertEqual(f.target, 2)
    f.shoot(.init(name: "P1.RW2", format: 0x3000, data: bytes(4000)), jpg("P1.JPG", 70000))
    try await drain(c)
    XCTAssertEqual(g.names, ["P1.JPG"])
    try await c.close()
    XCTAssertEqual(f.target, 0)
    XCTAssertEqual(f.errors, [])
  }

  func testLumixStore() async throws {
    let f = FakeCamera(.lumix, "Panasonic", "DC-S1M2"), g = Got()
    f.hidden = true
    f.shoot(jpg("CU.JPG", 900))
    let c = try await open(f, g)
    XCTAssertEqual(f.target, 2)
    f.shoot(jpg("P1.JPG", 70000))
    try await drain(c)
    XCTAssertEqual(g.names, ["P1.JPG"])
    try await c.close()
    XCTAssertEqual(f.errors, [])
    // Thẻ trống: vẫn lưu cả hai nơi, và nhắc kiểm tra thẻ.
    let e = FakeCamera(.lumix, "Panasonic", "DC-S1M2"), h = Got()
    e.hidden = true
    let d = try await open(e, h)
    XCTAssertEqual(e.target, 2)
    XCTAssertTrue(d.hint.contains("thẻ nhớ"))
    try await d.close()
    // Máy không chịu lưu cả hai nơi: để nguyên trên thẻ và tự lấy ảnh từ thẻ, không bỏ thẻ.
    let x = FakeCamera(.lumix, "Panasonic", "DC-S1M2"), y = Got()
    x.single = true
    x.shoot(jpg("CU.JPG", 900))
    let z = try await open(x, y)
    XCTAssertEqual(x.target, 0)
    x.shoot(.init(name: "P2.RW2", format: 0x3000, data: bytes(4000)), jpg("P2.JPG", 5000))
    for _ in 0..<60 where y.names.isEmpty {
      _ = try await z.poll()
      try await Task.sleep(for: .milliseconds(100))
    }
    XCTAssertEqual(y.names, ["P2.JPG"])
    XCTAssertEqual(x.errors, [])
  }

  func testCanon() async throws {
    for name in ["Canon EOS 70D", "Canon EOS M50"] {
      let f = FakeCamera(.canon, "Canon Inc.", name), g = Got()
      f.shoot(jpg("CU.JPG", 900))
      let c = try await open(f, g)
      XCTAssertEqual(c.model, name)
      XCTAssertEqual(f.remote, name.contains("M50") ? 0x15 : 1)
      try await drain(c)
      XCTAssertEqual(g.names, [])
      f.busy = 3
      f.shoot(.init(name: "IMG_1.CR2", format: 0xb103, data: bytes(5000)), jpg("IMG_1.JPG", 3_000_000), .init(name: "100CANON", format: 0x3001, data: Data()))
      try await drain(c)
      XCTAssertEqual(g.names, ["IMG_1.JPG"])
      XCTAssertEqual(g.skippedNames, ["IMG_1.CR2"])
      f.direct(jpg("IMG_2.JPG", 1012))
      try await drain(c)
      XCTAssertEqual(g.names, ["IMG_1.JPG", "IMG_2.JPG"])
      f.early = 3
      f.shoot(jpg("IMG_3.JPG", 2000), jpg("IMG_4.JPG", 2001))
      try await drain(c)
      XCTAssertEqual(g.names.sorted(), ["IMG_1.JPG", "IMG_2.JPG", "IMG_3.JPG", "IMG_4.JPG"])
      XCTAssertEqual(c.hint, "")
      f.early = 1000
      f.shoot(jpg("HONG.JPG", 2000))
      try await drain(c)
      XCTAssertTrue(c.hint.contains("thẻ nhớ"))
      XCTAssertEqual(f.errors, [])
      try await c.close()
    }
  }

  func testCard() async throws {
    for (maker, name) in [("Leica Camera AG", "LEICA SL3-S"), ("Nikon", "NIKON Z 6")] {
      let f = FakeCamera(.other, maker, name), g = Got()
      f.shoot(jpg("CU.JPG", 900))
      let c = try await open(f, g)
      XCTAssertEqual(c.model, name)
      f.shoot(jpg("L1.JPG", 70000))
      c.event(0x4002, Int(f.cards[1].handle))
      try await drain(c)
      XCTAssertEqual(g.names, ["L1.JPG"])
      // Máy không báo thì dò thẻ vẫn thấy, và không lấy lại ảnh đã lấy.
      f.shoot(.init(name: "L2.DNG", format: 0x3800, data: bytes(3000)), jpg("L2.JPG", 3000))
      try await Task.sleep(for: .seconds(4.1))
      try await drain(c)
      XCTAssertEqual(g.names, ["L1.JPG", "L2.JPG"])
      XCTAssertEqual(f.errors, [])
      try await c.close()
    }
  }

  /// Gói iOS đưa về: khối nào trước cũng được, có hay không có đầu gói cũng được.
  func testReply() throws {
    var end = Data()
    end.put(UInt32(12)); end.put(UInt16(3)); end.put(UInt16(0x2001)); end.put(UInt32(7))
    let body = bytes(100)
    var boxed = Data()
    boxed.put(UInt32(112)); boxed.put(UInt16(2)); boxed.put(UInt16(0x1009)); boxed.put(UInt32(7))
    boxed.append(body)
    for (a, b) in [(body, end), (end, body), (boxed, end), (end, boxed)] {
      let r = try Ptp.reply(0x1009, a, b)
      XCTAssertTrue(r.ok)
      XCTAssertEqual(r.data, body)
    }
    XCTAssertThrowsError(try Ptp.reply(0x1009, body, Data()))
    XCTAssertEqual(Ptp.command(0x1008, [0xffff_c001], id: 5), Data([16, 0, 0, 0, 1, 0, 8, 16, 5, 0, 0, 0, 1, 0xc0, 0xff, 0xff]))
  }
}
