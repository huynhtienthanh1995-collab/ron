import Foundation

/// Máy chủ hiểu nhưng từ chối, kèm lời giải thích cho người dùng.
struct Refused: LocalizedError {
  let status: Int
  let text: String
  var errorDescription: String? { text }
}

/// Lỗi có sẵn lời giải thích cho người dùng.
struct Trouble: LocalizedError {
  let text: String
  init(_ text: String) { self.text = text }
  var errorDescription: String? { text }
}

struct Event: Codable, Hashable, Identifiable {
  var id: String
  var title: String
  var count = 0
  var up = false
  var link = ""

  init?(_ j: [String: Any]) {
    guard let id = j["id"] as? String else { return nil }
    self.id = id
    title = j["title"] as? String ?? "Sự kiện chưa đặt tên"
    count = j["count"] as? Int ?? 0
    up = j["up"] as? Bool ?? false
    link = j["link"] as? String ?? ""
  }
}

/// Gọi máy chủ ảnh sự kiện, cùng các đường dẫn với trang /anh và app Android.
struct Api {
  static let server = "https://photo.ronentertainment.com"
  /// Cùng máy chủ đó, đi thẳng tới NAS. Đường qua Cloudflare vòng ra nước ngoài, có lúc nghẽn còn vài trăm KB mỗi giây.
  static let nas = "https://ronentertainment.synology.me:8443"
  let base: String
  let token: String?
  /// Đường thẳng để gửi ảnh; không đi được (Wi-Fi chặn cổng lạ, NAS đổi cổng) thì tự về `base`.
  let near: String?

  init(base: String, token: String?, near: String? = nil) {
    self.base = base
    self.token = token
    self.near = near ?? (base == Api.server ? Api.nas : nil)
  }

  typealias Json = [String: Any]

  func get(_ name: String) async throws -> Json { try await call("GET", name, nil, nil) }

  func post(_ name: String, _ body: Json) async throws -> Json {
    try await call("POST", name, "application/json", JSONSerialization.data(withJSONObject: body))
  }

  /// Hai lệnh gửi ảnh. Đứng im quá patience giây thì bỏ, để lần sau gửi trên kết nối mới.
  func begin(_ body: Json, patience: Double) async throws -> Json {
    try await push("upload-start", "application/json", JSONSerialization.data(withJSONObject: body), patience)
  }

  func send(event: String, id: String, file: String, at: Int, data: Data, patience: Double) async throws -> Json {
    try await push("upload?event=\(event)&id=\(id)&file=\(file)&at=\(at)", "application/octet-stream", data, patience)
  }

  private func push(_ name: String, _ type: String, _ body: Data, _ patience: Double) async throws -> Json {
    guard let near, Door.shared.open else { return try await call("POST", name, type, body, patience) }
    do {
      let j = try await call("POST", name, type, body, min(6, patience), at: near)
      Door.shared.worked()
      return j
    } catch let e as URLError where e.code != .cancelled && e.code != .notConnectedToInternet {
      Door.shared.shut(e.errorCode)
      return try await call("POST", name, type, body, patience)
    }
  }

  /// Nhớ đường thẳng có đi được không.
  private final class Door: @unchecked Sendable {
    static let shared = Door()
    private let lock = NSLock()
    private var until = Date.distantPast, told = false
    var open: Bool { lock.withLock { until.timeIntervalSinceNow < 0 } }
    func worked() {
      if lock.withLock({ defer { told = true }; return told }) { return }
      Diary.shared.add("gửi thẳng tới NAS được")
    }
    /// Năm phút sau mới thử lại, để mỗi ảnh không phải chờ hỏng một lần.
    func shut(_ code: Int) {
      lock.withLock {
        until = Date() + 300
        told = false
      }
      Diary.shared.add("không gửi thẳng tới NAS được (\(code)), đi qua Cloudflare")
    }
    func reset() { lock.withLock { until = .distantPast } }
  }

  /// Máy vừa đổi đường mạng: kết nối cũ có thể treo cả phút mà không báo lỗi. Bỏ các lần gửi ảnh đang dở, việc sau đi trên kết nối mới.
  static func moved() {
    Door.shared.reset()
    asks.renew(asks.now, cancel: false)
    sends.renew(sends.now, cancel: true)
  }

  /// Ảnh nhỏ của album. Đường dẫn này công khai nên không gửi mã đăng nhập.
  func picture(_ path: String) async throws -> Data { try await fetch(path, signed: false) }

  /// Ảnh nhỏ trong Thùng rác: chỉ tài khoản chính xem được.
  func trashPicture(_ id: String) async throws -> Data { try await fetch("/api/photos/trash-pic?id=\(id)", signed: true) }

  private func request(_ path: String, _ at: String? = nil) throws -> URLRequest {
    guard let u = URL(string: (at ?? base) + path) else { throw Trouble("Địa chỉ trang ảnh không đúng.") }
    var r = URLRequest(url: u)
    r.cachePolicy = .reloadIgnoringLocalCacheData
    return r
  }

  private func fetch(_ path: String, signed: Bool) async throws -> Data {
    var r = try request(path)
    if signed, let token { r.setValue("Photos \(token)", forHTTPHeaderField: "authorization") }
    let (d, a) = try await Api.asks.now.data(for: r)
    let status = (a as? HTTPURLResponse)?.statusCode ?? 0
    guard status == 200 else { throw Refused(status: status, text: "Máy chủ trả lời \(status).") }
    return d
  }

  private func call(_ method: String, _ name: String, _ type: String?, _ body: Data?, _ patience: Double? = nil, at: String? = nil) async throws -> Json {
    var r = try request("/api/photos/" + name, at)
    r.httpMethod = method
    r.timeoutInterval = 60
    if let token { r.setValue("Photos \(token)", forHTTPHeaderField: "authorization") }
    if let type { r.setValue(type, forHTTPHeaderField: "content-type") }
    let (d, a): (Data, URLResponse)
    if let body, let patience { (d, a) = try await Api.watched(r, body, patience) }
    else if let body { (d, a) = try await Api.asks.now.upload(for: r, from: body) }
    else { (d, a) = try await Api.asks.now.data(for: r) }
    let status = (a as? HTTPURLResponse)?.statusCode ?? 0
    // Trang đăng nhập của Wi-Fi công cộng, lỗi của proxy: coi như mạng lỗi để còn thử lại.
    guard let j = try? JSONSerialization.jsonObject(with: d) as? Json else {
      Diary.shared.add("trả lời lạ \(name.prefix { $0 != "?" }): \(status) \(a.mimeType ?? "") \(d.count) byte")
      throw URLError(.cannotParseResponse)
    }
    guard status == 200 else { throw Refused(status: status, text: j["error"] as? String ?? "Có lỗi, hãy thử lại.") }
    return j
  }

  /// Gửi và canh. Gần như không nhúc nhích (dưới crawl byte mỗi giây) thì gửi thêm một bản trên kết nối mới, bên nào xong trước thì lấy: có khi chỉ kết nối cũ bị nghẽn chứ mạng vẫn tốt.
  /// Máy chủ nhận trùng một đoạn thì bỏ qua. Không đẩy thêm được byte nào, cũng không có trả lời, thì coi như kết nối đã chết.
  private static func watched(_ r: URLRequest, _ body: Data, _ patience: Double) async throws -> (Data, URLResponse) {
    let session = sends.now, pulse = Pulse(), name = r.url?.lastPathComponent ?? ""
    enum Out { case first(Data, URLResponse), second(Data, URLResponse), dead, skip }
    return try await withThrowingTaskGroup(of: Out.self) { g in
      defer { g.cancelAll() }
      g.addTask {
        let (d, a) = try await session.upload(for: r, from: body, delegate: pulse)
        return .first(d, a)
      }
      g.addTask {
        while pulse.idle < patience { try await Task.sleep(for: .milliseconds(300)) }
        return .dead
      }
      g.addTask {
        try await Task.sleep(for: .seconds(5))
        while pulse.rate > crawl { try await Task.sleep(for: .seconds(1)) }
        // Mạng yếu thật thì gửi hai bản chỉ làm chậm thêm: lần trước không ăn thua thì nghỉ một phút.
        if !Hedge.shared.free { return .skip }
        pulse.split()
        Diary.shared.add("gửi chậm \(name), \(pulse.told), thử thêm kết nối mới")
        sends.renew(session, cancel: false)
        let (d, a) = try await sends.now.upload(for: r, from: body, delegate: pulse)
        return .second(d, a)
      }
      while let x = try await g.next() {
        switch x {
        case .skip: continue
        case let .first(d, a):
          if pulse.both { Hedge.shared.rest() }
          return (d, a)
        case let .second(d, a):
          Diary.shared.add("kết nối mới xong trước \(name), \(pulse.told)")
          return (d, a)
        case .dead:
          Diary.shared.add("mạng đứng \(name): \(Int(pulse.idle)) giây không nhúc nhích, \(pulse.told), nối lại")
          sends.renew(session, cancel: false)
          throw URLError(.timedOut)
        }
      }
      throw URLError(.timedOut)
    }
  }

  private static let crawl = 30_000.0

  private final class Hedge: @unchecked Sendable {
    static let shared = Hedge()
    private let lock = NSLock()
    private var until = Date.distantPast
    var free: Bool { lock.withLock { until.timeIntervalSinceNow < 0 } }
    func rest() { lock.withLock { until = Date() + 60 } }
  }

  /// Theo dõi byte đi ra: lần cuối còn thấy, và đã đi được bao nhiêu.
  private final class Pulse: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private let lock = NSLock(), start = Date()
    private var last = Date(), most: Int64 = 0, twice = false
    var rate: Double { lock.withLock { Double(most) / max(0.1, age) } }
    var both: Bool { lock.withLock { twice } }
    func split() { lock.withLock { twice = true } }
    var idle: Double { lock.withLock { -last.timeIntervalSinceNow } }
    var age: Double { -start.timeIntervalSinceNow }
    var told: String { lock.withLock { "\(most / 1024) KB sau \(String(format: "%.1f", age)) giây" } }
    func urlSession(_ s: URLSession, task: URLSessionTask, didSendBodyData n: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
      lock.withLock {
        last = Date()
        most = max(most, totalBytesSent)
      }
    }
  }

  /// Một nhóm kết nối thay mới được.
  private final class Line: @unchecked Sendable {
    private let lock = NSLock()
    private var session = Api.fresh()
    var now: URLSession { lock.withLock { session } }

    /// Chỉ thay khi old còn đang dùng, để nhiều lần gửi cùng kẹt không thay đi thay lại.
    func renew(_ old: URLSession, cancel: Bool) {
      let mine = lock.withLock { () -> Bool in
        if session !== old { return false }
        session = Api.fresh()
        return true
      }
      if !mine { return }
      if cancel { old.getAllTasks { $0.forEach { $0.cancel() } } }
      // Đóng ngay thì việc vừa cầm nhóm cũ mà chưa kịp gửi sẽ làm app văng.
      DispatchQueue.global().asyncAfter(deadline: .now() + 10) { old.finishTasksAndInvalidate() }
    }
  }

  /// Gửi ảnh đi riêng, để đổi mạng thì bỏ được mà không đụng việc khác.
  private static let asks = Line(), sends = Line()

  /// Không đi theo chuyển hướng: mã đăng nhập chỉ được gửi tới đúng máy chủ này.
  private final class Straight: NSObject, URLSessionTaskDelegate {
    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }

    /// Ghi lại đường truyền của các lần gửi hỏng hoặc chậm, để biết kẹt do mạng, do VPN hay do máy chủ. Không ghi địa chỉ hay mã đăng nhập.
    func urlSession(_ s: URLSession, task: URLSessionTask, didFinishCollecting m: URLSessionTaskMetrics) {
      // Rời màn hình album thì cả loạt ảnh nhỏ bị bỏ: không phải lỗi mạng.
      if (task.error as? URLError)?.code == .cancelled { return }
      let bad = task.error != nil, time = m.taskInterval.duration
      guard bad || time > 5, let t = m.transactionMetrics.last else { return }
      func ms(_ a: Date?, _ b: Date?) -> String { a.flatMap { a in b.map { String(Int($0.timeIntervalSince(a) * 1000)) } } ?? "-" }
      let link = (t.isCellular ? "di động" : "wifi") + (t.isProxyConnection ? ", qua proxy" : "") + (t.isConstrained ? ", tiết kiệm dữ liệu" : "") + (t.isReusedConnection ? ", nối lại" : "") + (task.originalRequest?.url?.port == 8443 ? ", thẳng NAS" : "")
      Diary.shared.add("mạng \(bad ? "hỏng" : "chậm") \(task.originalRequest?.url?.lastPathComponent ?? ""): \(String(format: "%.1f", time)) giây, \(t.networkProtocolName ?? "chưa nối") (\(link)), gửi \(task.countOfBytesSent / 1024)/\(max(0, task.countOfBytesExpectedToSend) / 1024) KB, dns \(ms(t.domainLookupStartDate, t.domainLookupEndDate)), nối \(ms(t.connectStartDate, t.connectEndDate)), chờ trả lời \(ms(t.requestEndDate, t.responseStartDate)) ms")
    }
  }

  private static func fresh() -> URLSession {
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 30
    c.httpMaximumConnectionsPerHost = 8
    c.httpShouldSetCookies = false
    // Trên iPhone thật, gửi ảnh qua HTTP/3 bị ngắt liên tục (-1005), lệnh ngắn thì vẫn chạy. HTTP/3 bắt buộc TLS 1.3, nên chặn ở 1.2 là về HTTP/2.
    c.tlsMaximumSupportedProtocolVersion = .TLSv12
    return URLSession(configuration: c, delegate: Straight(), delegateQueue: nil)
  }

  /// Lời báo cho người dùng khi gọi máy chủ không được.
  static func why(_ e: Error) -> String {
    if e is URLError { return "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại." }
    return e.localizedDescription
  }
}
