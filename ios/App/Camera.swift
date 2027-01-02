import Foundation

struct PtpReply {
  var code: Int
  var data = Data()
  var ok: Bool { code == Ptp.ok }
}

/// Đường gửi lệnh tới máy ảnh. Trên iPhone, iOS giữ cổng USB và chuyển lệnh giúp app.
protocol PtpLink: AnyObject {
  func run(_ code: Int, _ params: [UInt32], _ data: Data?) async throws -> PtpReply
}

enum Ptp {
  static let ok = 0x2001, busy = 0x2019, notSupported = 0x2005

  /// Gói lệnh: độ dài, loại 1, mã lệnh, số thứ tự, các tham số.
  static func command(_ code: Int, _ params: [UInt32], id: UInt32) -> Data {
    var b = Data()
    b.put(UInt32(12 + params.count * 4))
    b.put(UInt16(1))
    b.put(UInt16(truncatingIfNeeded: code))
    b.put(id)
    for p in params { b.put(p) }
    return b
  }

  /// Hai khối iOS đưa về: dữ liệu và gói trả lời. Tài liệu của Apple không nói rõ thứ tự và có kèm đầu gói hay không, nên nhận theo nội dung.
  static func reply(_ code: Int, _ a: Data, _ b: Data) throws -> PtpReply {
    let a = Data(a), b = Data(b)
    let (answer, body) = isAnswer(b) ? (b, a) : isAnswer(a) ? (a, b) : (nil, a)
    if a.isEmpty && b.isEmpty { throw Trouble("Máy ảnh ngừng trả lời, có thể vừa bị rút cáp hoặc tắt máy.") }
    guard let answer else { throw Trouble("Máy ảnh trả về gói sai.") }
    var data = body
    if body.count >= 12, body.u16(4) == 2, body.u16(6) == code, body.u32(0) == body.count || body.u32(0) == 0xffff_ffff { data = Data(body.dropFirst(12)) }
    return PtpReply(code: answer.u16(6), data: data)
  }

  private static func isAnswer(_ d: Data) -> Bool { d.count >= 12 && d.count <= 32 && d.u32(0) == d.count && d.u16(4) == 3 }
}

/// Số trong gói PTP, byte thấp trước. Đọc quá cuối thì được 0. Data phải bắt đầu từ vị trí 0.
extension Data {
  func u8(_ at: Int) -> Int { at >= 0 && at < count ? Int(self[startIndex + at]) : 0 }
  func u16(_ at: Int) -> Int { u8(at) | u8(at + 1) << 8 }
  func u32(_ at: Int) -> Int { u16(at) | u16(at + 2) << 16 }
  mutating func put<T: FixedWidthInteger>(_ v: T) { Swift.withUnsafeBytes(of: v.littleEndian) { append(contentsOf: $0) } }
  func text(_ at: Int) -> String {
    let c = (0..<u8(at)).map { UInt16(u16(at + 1 + $0 * 2)) }.filter { $0 != 0 }
    return String(decoding: c, as: UTF16.self)
  }
  func textEnd(_ at: Int) -> Int { at + 1 + u8(at) * 2 }
}

/// Người dùng phải làm gì đó trên máy ảnh, thử lại ngay cũng vậy.
struct Stop: LocalizedError {
  let text: String
  init(_ t: String) { text = t }
  var errorDescription: String? { text }
}

/// Máy ảnh trả lời nhưng chưa đưa đủ ảnh, ví dụ còn đang ghi thẻ. Cáp vẫn nối nên thử lại được ngay.
struct Short: LocalizedError {
  let text: String
  init(_ t: String) { text = t }
  var errorDescription: String? { text }
}

/// Nơi nhận ảnh từ máy ảnh.
protocol Shots: AnyObject {
  func save(_ name: String, _ data: Data) async throws
  func skipped(_ name: String) async
}

/// Nghe máy ảnh báo có ảnh mới rồi kéo ảnh JPEG về. Người chụp bấm máy như thường; app không chụp hộ, không xoá gì trên thẻ.
/// Cùng mã lệnh với android/src/vn/ron/mayanh/Camera.java (theo thư viện mở libgphoto2). Sửa bên này thì xem lại bên kia.
class Camera {
  static let jpeg = 0x3801, folder = 0x3001

  struct Info {
    var code = 0, format = 0, size = 0
    var name = ""
    var isJpeg: Bool { format == Camera.jpeg || Camera.jpegName(name) }
  }

  let ptp: PtpLink
  let shots: Shots
  let log = Diary.shared
  /// Đồng hồ thay được để thử nhanh.
  let sleep: (Double) async throws -> Void
  /// Lời nhắc cho người chụp, trống khi mọi thứ ổn.
  var hint = ""
  var model = ""
  var pause: Double { 0.5 }
  private var taken: Set<String> = []

  required init(_ ptp: PtpLink, _ shots: Shots, _ sleep: @escaping (Double) async throws -> Void) {
    self.ptp = ptp
    self.shots = shots
    self.sleep = sleep
  }

  /// Lấy một ảnh nếu có. Trả về true thì hỏi tiếp ngay.
  func poll() async throws -> Bool { false }
  func start(_ ops: Set<Int>) async throws {}
  /// Máy ảnh báo một sự kiện. `param` là số của ảnh khi mã là 0x4002.
  func event(_ code: Int, _ param: Int) {}
  func close() async throws {}

  static func jpegName(_ n: String) -> Bool { ["jpg", "jpeg"].contains((n as NSString).pathExtension.lowercased()) }

  static func open(_ ptp: PtpLink, _ shots: Shots, sleep: @escaping (Double) async throws -> Void = { try await Task.sleep(for: .seconds($0)) }) async throws -> Camera {
    let r = try await ptp.run(0x1001, [], nil)
    guard r.ok, r.data.count > 12 else { throw Trouble("Không đọc được tên máy ảnh (\(hex(r.code))).") }
    let d = r.data
    var at = d.textEnd(8) + 2
    let n = d.u32(at)
    var ops: Set<Int> = []
    for i in 0..<min(n, 2000) { ops.insert(d.u16(at + 4 + i * 2)) }
    at += 4 + n * 2
    for _ in 0..<4 where at < d.count { at += 4 + d.u32(at) * 2 }
    let maker = d.text(at), model = d.text(d.textEnd(at))
    let who = maker.lowercased()
    Diary.shared.add("máy \(maker) \(model), \(ops.count) lệnh")
    let kind: (type: Camera.Type, brand: String)
    if who.contains("sony") { kind = (Sony.self, "Sony ") }
    else if who.contains("panasonic") { kind = (Lumix.self, "Lumix ") }
    else if who.contains("canon"), ops.contains(0x9114) { kind = (Canon.self, "Canon ") }
    else { kind = (Card.self, who.contains("leica") ? "Leica " : who.contains("canon") ? "Canon " : "") }
    let c = kind.type.init(ptp, shots, sleep)
    c.model = model.lowercased().hasPrefix(kind.brand.lowercased().trimmingCharacters(in: .whitespaces)) ? model : kind.brand + model
    try await c.start(ops)
    return c
  }

  func run(_ code: Int, _ params: UInt32..., data: Data? = nil) async throws -> PtpReply { try await ptp.run(code, params, data) }

  func patient(_ code: Int, _ params: UInt32..., data: Data? = nil) async throws -> PtpReply {
    var i = 0
    while true {
      let r = try await ptp.run(code, params, data)
      if r.code != Ptp.busy || i >= 20 { return r }
      i += 1
      try await sleep(0.15)
    }
  }

  func info(_ handle: UInt32) async throws -> Info {
    let r = try await run(0x1008, handle)
    var f = Info(code: r.code)
    if !r.ok { return f }
    if r.data.count < 12 {
      f.code = 0
      return f
    }
    f.format = r.data.u16(4)
    f.size = r.data.u32(8)
    f.name = r.data.text(52)
    return f
  }

  /// Lấy một file. File không phải JPEG cũng phải đọc hết thì ảnh sau mới hiện ra.
  func take(_ handle: UInt32, _ f: Info, with code: Int = 0x1009) async throws {
    var name = Store.clean(f.name)
    if name.isEmpty { name = "anh-\(Store.now())" }
    if f.isJpeg && !Camera.jpegName(name) { name = (name as NSString).deletingPathExtension + ".jpg" }
    let from = Date()
    let r = try await run(code, handle)
    log.add("lấy \(name) loại \(hex(f.format)) \(hex(r.code)), \(r.data.count)/\(f.size) byte, \(Int(-from.timeIntervalSinceNow * 1000)) ms")
    if !r.ok || r.data.count < 4 || r.data.count < f.size { throw Short("Không lấy đủ ảnh \(name) từ máy ảnh.") }
    if !f.isJpeg { await shots.skipped(name) }
    // Lumix có thể đưa cùng một ảnh qua cả thẻ lẫn hàng đợi. Ảnh không lưu thẻ đều tên CARDLESS nên không so tên được.
    else if f.name.isEmpty || f.name.hasPrefix("CARDLESS") || !taken.contains("\(name) \(r.data.count)") {
      try await shots.save(name, r.data)
      taken.insert("\(name) \(r.data.count)")
    }
  }

  /// Số của mọi file trên thẻ, nil khi máy không cho xem.
  func handles() async throws -> [UInt32]? {
    let r = try await run(0x1007, 0xffff_ffff, 0, 0)
    if !r.ok || r.data.count < 4 { return nil }
    return (0..<min(r.data.u32(0), r.data.count / 4 - 1)).map { UInt32(r.data.u32(4 + $0 * 4)) }.sorted()
  }
}

// MARK: - Sony

final class Sony: Camera {
  /// Ảnh vừa chụp nằm trong bộ nhớ máy ở số này. Hỏi khi máy chưa báo có ảnh thì máy treo.
  private static let shot: UInt32 = 0xffff_c001
  private static let count = 0xd215, dest = 0xd222
  private var last = -1

  override var pause: Double { 0.3 }

  private func need(_ step: UInt32) async throws {
    let r = try await patient(0x9201, step, 0, 0)
    log.add("sony 0x9201 \(step) \(hex(r.code))")
    if !r.ok { throw Trouble("Máy Sony không cho kết nối (\(hex(r.code))).") }
  }

  override func start(_ ops: Set<Int>) async throws {
    if !ops.contains(0x9201) { throw Stop("Máy Sony chưa ở chế độ điều khiển từ xa. Khi cắm cáp, chọn Remote Shooting (hoặc PC Remote) trên màn hình máy ảnh.") }
    try await need(1)
    try await need(2)
    // 300 là bản giao tiếp của máy từ 2020 (A7 IV), 200 là của máy cũ hơn.
    var ready = false
    for i in 0..<6 where !ready {
      let r = i < 4 ? try await patient(0x9202, 300, 1) : try await patient(0x9202, 200)
      log.add("sony bản \(i < 4 ? 300 : 200) \(hex(r.code)) \(r.data.count)")
      ready = r.ok && r.data.count > 2
      if !ready { try await sleep(0.2) }
    }
    if !ready { throw Trouble("Máy Sony không cho kết nối.") }
    try await need(3)
    var p = try await props()
    log.add("nơi lưu \(p[Sony.dest] ?? -1), ảnh chờ \(p[Sony.count] ?? -1)")
    // 16: chỉ thẻ, ảnh không gửi ra. 17: cả thẻ và điện thoại. 1: chỉ điện thoại.
    if p[Sony.dest] == 16 {
      let r = try await run(0x9205, UInt32(Sony.dest), data: Data([17, 0]))
      for _ in 0..<10 where p[Sony.dest] == 16 {
        try await sleep(0.2)
        p = try await props()
      }
      log.add("đổi nơi lưu \(hex(r.code)), máy báo \(p[Sony.dest] ?? -1)")
    }
    if p[Sony.dest] == 16 { hint = "Máy đang chỉ lưu vào thẻ nên ảnh không gửi ra. Trên máy chọn Still Img. Save Dest. là Dest.+Camera." }
    if p[Sony.dest] == 1 { hint = "Máy đang không lưu ảnh vào thẻ nhớ. Nên chọn Still Img. Save Dest. là Dest.+Camera để có bản dự phòng." }
  }

  private func props() async throws -> [Int: Int] {
    let r = try await patient(0x9209)
    if !r.ok { throw Trouble("Không đọc được trạng thái máy Sony (\(hex(r.code))).") }
    return Sony.parse(r.data)
  }

  private struct Odd: Error {}

  private static func width(_ type: Int) throws -> Int {
    switch type & 0xff {
    case 1, 2: return 1
    case 3, 4: return 2
    case 5, 6: return 4
    case 7, 8: return 8
    case 9, 10: return 16
    default: throw Odd()
    }
  }

  private static func skip(_ b: Data, _ at: Int, _ type: Int) throws -> Int {
    if at >= b.count { throw Odd() }
    if type == 0xffff { return b.textEnd(at) }
    if type & 0x4000 != 0 { return at + 4 + b.u32(at) * (try width(type)) }
    return at + (try width(type))
  }

  /// Đọc hai mã cần dùng từ bảng thông số. Đời máy mới ghi thêm danh sách giá trị thứ hai.
  static func parse(_ b: Data) -> [Int: Int] {
    var out: [Int: Int] = [:]
    do {
      var at = 8
      while at + 6 < b.count {
        let code = b.u16(at), type = b.u16(at + 2)
        at = try skip(b, at + 6, type)
        if code == count || code == dest { out[code] = b.u16(at) }
        at = try skip(b, at, type)
        let form = b.u8(at)
        at += 1
        if form == 1 { for _ in 0..<3 { at = try skip(b, at, type) } }
        if form == 2 {
          for round in 0..<2 {
            if at + 2 > b.count || (round == 1 && b.u16(at) >= 0x200) { break }
            let n = b.u16(at)
            at += 2
            for _ in 0..<n { at = try skip(b, at, type) }
          }
        }
      }
    } catch {
      // Bảng có kiểu dữ liệu chưa biết: tìm thẳng hai mã (số nguyên 16 bit), để ảnh vẫn về.
      for i in stride(from: 8, to: max(8, b.count - 9), by: 1) {
        let code = b.u16(i)
        if (code == count || code == dest) && out[code] == nil && b.u16(i + 2) == 4 { out[code] = b.u16(i + 8) }
      }
    }
    return out
  }

  override func poll() async throws -> Bool {
    let n = try await props()[Sony.count] ?? -2
    if n != last { log.add("ảnh chờ \(n < 0 ? "không rõ" : hex(n))") }
    last = n
    if n < 0 || n & 0x8000 == 0 { return false }
    let f = try await info(Sony.shot)
    if f.code != Ptp.ok {
      log.add("thông tin ảnh \(hex(f.code))")
      return false
    }
    try await take(Sony.shot, f)
    return true
  }
}

// MARK: - Panasonic Lumix

final class Lumix: Camera {
  /// Hàng đợi ảnh: lấy xong file đầu, kể cả RAW, thì file sau mới hiện ra.
  private static let shot: UInt32 = 0x1234_5678
  private static let group: UInt32 = 0x0800_0090, targetId: UInt32 = 0x0800_0091, sessionId: UInt32 = 0x0001_0001
  private var session = false, queue = false
  private var old = -1, now = -1, last = 0
  private var seen: Set<UInt32>?
  private var scanAt: Date?

  override var pause: Double { 0.7 }

  private func target() async throws -> Int {
    let r = try await patient(0x940a, Lumix.group)
    if r.code == Ptp.notSupported { throw Stop("Máy Lumix chưa ở chế độ PC(Tether). Chọn USB là PC(Tether) trên máy ảnh rồi rút cáp cắm lại.") }
    var at = 0
    while r.ok && at + 10 <= r.data.count {
      if r.data.u32(at) == Int(Lumix.targetId) { return r.data.u16(at + 8) }
      at += 8 + r.data.u32(at + 4)
    }
    return -1
  }

  private func target(_ value: Int) async throws -> PtpReply {
    var d = Data()
    d.put(Lumix.targetId)
    d.put(UInt32(2))
    d.put(UInt16(value))
    return try await patient(0x940b, 0, data: d)
  }

  override func start(_ ops: Set<Int>) async throws {
    session = try await run(0x9102, Lumix.sessionId).ok
    now = try await target()
    old = now
    let st = try await run(0x1004)
    var card = !st.ok
    for at in stride(from: 4, to: max(4, st.data.count - 3), by: 4) where st.data.u32(at) & 0xffff != 0 { card = true }
    // S1II và S5IIX thật báo không có thẻ dù đang có ảnh trên thẻ: thấy ảnh có sẵn thì vẫn là có thẻ, để ảnh được lưu cả hai nơi.
    seen = try await handles().map(Set.init)
    if seen?.isEmpty == false { card = true }
    // 0: chỉ thẻ, 1: chỉ điện thoại, 2: cả hai. Không bao giờ tự chọn 1: ảnh gốc và RAW phải nằm trên thẻ.
    if now != 2 {
      let r = try await target(2)
      now = try await target()
      log.add("đổi nơi lưu 2 \(hex(r.code)), máy báo \(now)")
    }
    log.add("lumix phiên \(session), nơi lưu \(old) > \(now), thẻ \(card), ảnh có sẵn \(seen?.count ?? -1)")
    if now == 1 { hint = "Máy ảnh đang đặt chỉ gửi ảnh ra ngoài, KHÔNG lưu vào thẻ nhớ. Hãy đổi nơi lưu trên máy ảnh trước khi chụp." }
    else if !card { hint = "Chưa thấy ảnh nào trên thẻ. Kiểm tra máy ảnh đã lắp thẻ nhớ." }
  }

  override func event(_ code: Int, _ param: Int) {
    // Hàng đợi chưa từng có ảnh thì tìm thêm trên thẻ, sau khi đã chờ hàng đợi một lúc.
    if !queue && scanAt == nil { scanAt = Date(timeIntervalSinceNow: 4) }
  }

  override func poll() async throws -> Bool {
    let f = try await info(Lumix.shot)
    if f.code != last { log.add("hàng đợi \(hex(f.code))") }
    last = f.code
    if f.code == Ptp.ok {
      queue = true
      try await take(Lumix.shot, f)
      return true
    }
    // Máy chỉ chịu lưu vào thẻ thì hàng đợi luôn trống: tự dò thẻ, không chờ máy báo.
    if now == 0 && scanAt == nil { scanAt = Date(timeIntervalSinceNow: 3) }
    guard !queue, let known = seen, let at = scanAt, at.timeIntervalSinceNow <= 0 else { return false }
    scanAt = nil
    for h in try await handles() ?? [] where !known.contains(h) {
      let x = try await info(h)
      if x.code != Ptp.ok { continue }
      if x.format == Camera.jpeg { try await take(h, x) } else if x.format != Camera.folder { await shots.skipped(x.name) }
      // Chỉ ghi nhớ khi đã lấy xong, để rớt giữa chừng thì lần dò sau lấy lại.
      seen?.insert(h)
    }
    return false
  }

  override func close() async throws {
    if old >= 0 && old != 1 && old != now { _ = try await target(old) }
    if session { _ = try await run(0x9103, Lumix.sessionId) }
  }
}

// MARK: - Ảnh nằm trên thẻ

/// Ảnh mới trên thẻ đang chờ lấy. Máy có thể báo trước khi ghi xong nên mỗi ảnh được thử vài lần.
class FromCard: Camera {
  private static let tries = 12
  private var waiting: [(handle: UInt32, tries: Int)] = []

  final func found(_ h: UInt32) { if !waiting.contains(where: { $0.handle == h }) { waiting.append((h, 0)) } }

  /// Lấy ảnh chờ đầu tiên.
  final func next() async throws -> Bool {
    guard let first = waiting.first else { return false }
    let h = first.handle
    do {
      let f = try await info(h)
      if f.code != Ptp.ok { throw Short("Không đọc được thông tin ảnh (\(hex(f.code))).") }
      if f.format != Camera.folder {
        if !f.isJpeg { await shots.skipped(f.name) }
        else if f.size < 4 { throw Short("Ảnh \(f.name) chưa ghi xong.") }
        else { try await take(h, f) }
      }
      waiting.removeAll { $0.handle == h }
    } catch let e as Short {
      waiting.removeAll { $0.handle == h }
      let n = first.tries + 1
      log.add("thử lại lần \(n): \(e.text)")
      // Xếp lại cuối hàng để không chặn ảnh khác.
      if n < FromCard.tries { waiting.append((h, n)) } else { hint = "Có ảnh không lấy được từ máy ảnh. Ảnh đó vẫn nằm trên thẻ nhớ." }
      try await sleep(0.4)
    }
    return true
  }
}

/// Canon EOS: người chụp bấm trên máy, ảnh ghi vào thẻ và máy báo số của ảnh mới qua hàng sự kiện riêng của Canon.
final class Canon: FromCard {
  private static let getEvents = 0x9116, keepOnCode = 0x911d
  private var keepOn = false
  private var keptAt = Date.distantPast

  override var pause: Double { 0.3 }

  private func need(_ code: Int, _ value: UInt32) async throws {
    let r = try await patient(code, value)
    log.add("canon \(hex(code)) \(value) \(hex(r.code))")
    if !r.ok { throw Trouble("Máy Canon không cho kết nối (\(hex(r.code))).") }
  }

  override func start(_ ops: Set<Int>) async throws {
    // Dòng EOS M dùng chế độ riêng, trừ M6 Mark II.
    try await need(0x9114, model.contains("EOS M") && !model.contains("M6 Mark II") ? 0x15 : 1)
    try await need(0x9115, 1)
    keepOn = ops.contains(Canon.keepOnCode)
    // Lần đầu máy gửi toàn bộ cài đặt, không phải ảnh mới.
    for _ in 0..<20 { if try await patient(Canon.getEvents).data.count <= 8 { break } }
  }

  override func poll() async throws -> Bool {
    let r = try await patient(Canon.getEvents)
    if !r.ok { throw Trouble("Máy Canon không báo ảnh mới (\(hex(r.code))).") }
    let b = r.data
    var at = 0
    while at + 8 <= b.count {
      let size = b.u32(at), code = b.u32(at + 4)
      if size < 8 || at + size > b.count { break }
      // Có ảnh trên thẻ: file thường, file lớn, tên dài.
      if [0xc181, 0xc1a7, 0xc1b6].contains(code) && size >= 12 { found(UInt32(b.u32(at + 8))) }
      // Máy đang đặt gửi thẳng ra ngoài, không ghi thẻ: lấy bằng lệnh riêng rồi báo đã xong.
      if [0xc186, 0xc1a9].contains(code) && size > 28 {
        let name = (at + 28..<at + size).map { UInt8(b.u8($0)) }.prefix { $0 != 0 }
        let h = UInt32(b.u32(at + 8))
        try await take(h, Info(code: Ptp.ok, format: b.u16(at + 12), size: b.u32(at + 20), name: String(decoding: name, as: UTF8.self)), with: 0x9104)
        _ = try await run(0x9117, h)
      }
      at += size
    }
    if keepOn && keptAt.timeIntervalSinceNow < -10 {
      keptAt = Date()
      keepOn = try await run(Canon.keepOnCode).code != Ptp.notSupported
    }
    return try await next()
  }

  override func close() async throws {
    // Tắt điều khiển, rồi 1 để màn hình máy ảnh sáng lại, như libgphoto2.
    _ = try await run(0x9114, 0)
    _ = try await run(0x9114, 1)
    _ = try await run(0x9115, 0)
  }
}

/// Leica và máy ảnh PTP chuẩn: nghe máy báo có file mới, và dò lại thẻ vài giây một lần phòng khi máy không báo.
final class Card: FromCard {
  private static let every = 4.0
  private var told: [UInt32] = []
  private var seen: Set<UInt32> = []
  private var session = false
  private var scanAt = Date()

  override func start(_ ops: Set<Int>) async throws {
    if model.lowercased().hasPrefix("leica") && ops.contains(0x9005) {
      let r = try await run(0x9005, 0)
      session = r.ok
      log.add("leica phiên \(hex(r.code))")
    }
    guard let all = try await handles() else { throw Stop("Máy ảnh không cho đọc thẻ nhớ. Kiểm tra thẻ và chế độ USB là PTP, rồi rút cáp cắm lại.") }
    seen = Set(all)
    log.add("ảnh có sẵn \(seen.count)")
    scanAt = Date(timeIntervalSinceNow: Card.every)
  }

  override func event(_ code: Int, _ param: Int) {
    if code != 0x4002 { return }
    if param != 0 { told.append(UInt32(param)) } else { scanAt = .distantPast }
  }

  override func poll() async throws -> Bool {
    for h in told where seen.insert(h).inserted { found(h) }
    told = []
    if try await next() { return true }
    if scanAt.timeIntervalSinceNow > 0 { return false }
    let all = try await handles()
    scanAt = Date(timeIntervalSinceNow: Card.every)
    var any = false
    for h in all ?? [] where seen.insert(h).inserted {
      found(h)
      any = true
    }
    return any
  }

  override func close() async throws { if session { _ = try await run(0x9006) } }
}
