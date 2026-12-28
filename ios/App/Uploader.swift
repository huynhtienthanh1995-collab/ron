import Foundation

/// Đưa ảnh chờ lên web theo hai bước: bản xem của mọi ảnh đi trước để ảnh hiện trên web ngay, ảnh gốc gửi tiếp phía sau.
/// Mất mạng thì thử mãi; ảnh chỉ bị xoá khỏi hàng chờ khi máy chủ đã nhận đủ ảnh gốc.
actor Uploader {
  enum News {
    /// Ảnh vừa hiện trên web. Ảnh gốc có thể còn đang gửi.
    case sent(Store.Shot, id: String, thumb: Data?)
    /// Ảnh này từng ở trong album và đã bị xoá, nên không đưa lên lại.
    case trashed(Store.Shot)
    /// trouble là lời báo lỗi chung, nil khi bình thường.
    case changed(trouble: String?, login: Bool, bad: [String: String], speed: Double)
  }

  private struct Plan {
    var id: String, file: String
    var have: Int
    var early: Bool
    /// Máy chủ bản cũ chỉ cho ảnh hiện khi có ảnh gốc: giữ ảnh nhỏ tới lúc đó.
    var thumb: Data?
  }

  /// Máy chủ nhận mỗi đoạn tối đa 9 MB.
  private static let most = 4 << 20, least = 256 << 10
  /// Cỡ đoạn đang dùng: chừng 3 giây gửi, để ảnh gốc nhường đường kịp cho bản xem của ảnh vừa chụp, và mất ít khi đứt giữa chừng.
  private var chunk = 1 << 20
  private let store: Store
  private let watch: @MainActor (News) -> Void
  private let log = Diary.shared
  private var api: Api
  private var side: Int
  private var busy: Set<String> = [], told: Set<String> = []
  private var bad: [String: String] = [:]
  private var plans: [String: Plan] = [:]
  private var rush = 0
  private var login = false, stopped = false
  /// Lần gửi gần nhất bị lỗi mạng.
  private var slow = false
  /// Tốc độ gửi đo được, byte mỗi giây; nil khi chưa biết.
  private var rate: Double?
  /// Đường lên hẹp: bản xem nhẹ hơn và gửi từng tấm, ảnh gốc chờ hết bản xem.
  private var narrow: Bool { rate.map { $0 < 400_000 } ?? false }
  /// Đứng im chừng này giây là nối lại. Mạng quá yếu thì chờ lâu dần, kẻo bỏ dở mãi.
  private let calm: Double
  private var patience: Double
  /// Số lần đổi đường mạng.
  private var era = 0
  private var flow: [(from: Date, to: Date, bytes: Int)] = []
  private var waiters: [Int: CheckedContinuation<Void, Never>] = [:]
  private var ticket = 0

  init(store: Store, api: Api, side: Int, patience: Double = 12, watch: @escaping @MainActor (News) -> Void) {
    self.store = store
    self.api = api
    self.side = side
    calm = patience
    self.patience = patience
    self.watch = watch
  }

  func start() {
    // Luồng đầu chỉ gửi bản xem, để ảnh vừa chụp không phải chờ ảnh gốc của các ảnh trước.
    for i in 0..<3 { Task { await work(quick: i == 0) } }
  }

  func stop() {
    stopped = true
    wake()
  }

  /// Có ảnh mới hoặc có mạng lại.
  func wake() {
    let all = waiters.values
    waiters = [:]
    for c in all { c.resume() }
  }

  /// Máy đổi từ Wi-Fi sang di động hay ngược lại: gửi lại ngay trên mạng mới, không chờ kết nối cũ hết giờ.
  func moved() {
    era += 1
    slow = false
    rate = nil
    patience = calm
    chunk = 1 << 20
    Api.moved()
    wake()
  }

  func signedIn(_ a: Api) {
    api = a
    login = false
    wake()
  }

  /// Chưa đăng nhập: giữ ảnh trong máy, đừng gửi gì.
  func signedOut() { login = true }

  func resize(_ side: Int) { self.side = side }

  func retry() {
    bad = [:]
    plans = plans.filter { busy.contains($0.key) }
    wake()
  }

  private func rest(_ seconds: Double) async {
    if stopped { return }
    ticket += 1
    let id = ticket
    await withCheckedContinuation { c in
      waiters[id] = c
      Task {
        try? await Task.sleep(for: .seconds(seconds))
        waiters.removeValue(forKey: id)?.resume()
      }
    }
  }

  private func take(_ s: Store.Shot) -> Bool { bad[s.key] == nil && busy.insert(s.key).inserted }

  /// Bản xem: ảnh mới nhất trước, để khách vừa chụp xong thấy ngay. Ảnh gốc: cũ trước.
  private func next(quick: Bool) async -> Store.Shot? {
    while !stopped {
      if !login {
        let all = store.all()
        // Mạng yếu: dồn cả đường truyền cho một bản xem, thay vì chia ba rồi cùng quá giờ.
        if !quick && (slow || narrow) && all.contains(where: { plans[$0.key] == nil && bad[$0.key] == nil }) {
          await rest(5)
          continue
        }
        if !quick, let s = all.first(where: { plans[$0.key] != nil && take($0) }) { return s }
        if let s = all.last(where: { plans[$0.key] == nil && take($0) }) { return s }
      }
      await rest(5)
    }
    return nil
  }

  private func work(quick: Bool) async {
    var fails = 0
    while let s = await next(quick: quick) {
      let old = era
      var trouble: String?
      var pause = 0.0
      do {
        if let p = plans[s.key] { try await original(s, p) } else { try await prepare(s) }
        fails = 0
        slow = false
      } catch let e as Refused {
        slow = false
        log.add("lên web \(s.name): \(e.status) \(e.text)")
        if e.status == 401 {
          login = true
          trouble = e.text
        } else if e.status == 507 || e.status == 429 || e.status >= 500 {
          trouble = e.text
          pause = e.status == 507 ? 60 : 10
        } else if e.status == 409 || e.status == 410 {
          // Máy chủ quên ảnh đang nhận dở: gửi lại từ đầu, quá vài lần thì coi là lỗi.
          pause = 2
          fails += 1
          if fails > 3 { bad[s.key] = e.text }
        } else { bad[s.key] = e.text }
      } catch let e as Trouble {
        bad[s.key] = e.text
      } catch let e as URLError where e.code == .cancelled {
        log.add("đổi mạng, gửi lại \(s.name)")
        fails = 0
        pause = 0.3
      } catch {
        log.add("lên web \(s.name): \((error as NSError).code) \(error.localizedDescription)")
        trouble = Uploader.why(error)
        slow = true
        chunk = max(Uploader.least, chunk / 4)
        rate = rate.map { $0 / 4 }
        if (error as? URLError)?.code == .timedOut { patience = min(60, patience * 2) }
        fails += 1
        pause = min(15, 1.5 * pow(2, Double(min(fails, 4))))
      }
      busy.remove(s.key)
      wake()
      await watch(.changed(trouble: trouble, login: login, bad: bad, speed: speed()))
      // Đang nghỉ mà đổi mạng thì thử lại luôn.
      let end = Date() + pause
      while end.timeIntervalSinceNow > 0 && old == era && !stopped { try? await Task.sleep(for: .milliseconds(200)) }
    }
  }

  /// Nói rõ kẹt ở đâu, để biết nên đổi mạng, bật quyền hay báo lỗi.
  static func why(_ e: Error) -> String {
    let wait = " Ảnh vẫn giữ trong máy, có mạng lại thì tự lên."
    guard let u = e as? URLError else { return "Chưa gửi được ảnh, app đang thử lại (lỗi \((e as NSError).code))." }
    switch u.code {
    case .notConnectedToInternet: return "Máy đang không có mạng." + wait
    case .dataNotAllowed: return "RonBooth chưa được dùng dữ liệu di động. Vào Cài đặt của máy, mục Di động, bật RonBooth, hoặc dùng Wi-Fi."
    case .timedOut, .networkConnectionLost: return "Mạng yếu, gửi chưa kịp. Hãy thử Wi-Fi hoặc chỗ sóng khoẻ hơn." + wait
    default: return "Chưa kết nối được máy chủ ảnh (lỗi \(u.errorCode))." + wait
    }
  }

  /// Tốc độ gửi trong 15 giây qua, byte mỗi giây; 0 khi chưa đo được.
  private func speed() -> Double {
    flow.removeAll { $0.to.timeIntervalSinceNow < -15 }
    guard let from = flow.map(\.from).min(), from.timeIntervalSinceNow < -0.5 else { return 0 }
    return Double(flow.reduce(0) { $0 + $1.bytes }) / -from.timeIntervalSinceNow
  }

  private func send(_ s: Store.Shot, _ id: String, _ file: String, _ at: Int, _ data: Data) async throws -> Api.Json {
    let from = Date()
    let r = try await api.send(event: s.event, id: id, file: file, at: at, data: data, patience: patience)
    flow.append((from, Date(), data.count))
    let took = -from.timeIntervalSinceNow
    if took < 4 { patience = calm }
    if data.count > 100_000 {
      let now = Double(data.count) / max(0.01, took), was = narrow
      rate = rate.map { ($0 + now) / 2 } ?? now
      chunk = min(Uploader.most, max(Uploader.least, Int(min(rate!, 1e8) * 3)))
      if narrow != was { log.add("đường lên \(narrow ? "hẹp" : "thoáng"), \(Int(rate! / 1024)) KB mỗi giây") }
    }
    return r
  }

  private func tell(_ s: Store.Shot, _ id: String, _ thumb: Data?) async {
    if told.insert(s.key).inserted { await watch(.sent(s, id: id, thumb: thumb)) }
  }

  private func done(_ s: Store.Shot) {
    do { try FileManager.default.removeItem(at: s.file) } catch {
      log.add("không xoá được \(s.name)")
      return
    }
    told.remove(s.key)
  }

  /// Bước 1: báo máy chủ và gửi bản xem.
  private func prepare(_ s: Store.Shot) async throws {
    let from = Date()
    rush += 1
    defer { rush -= 1 }
    let side = side
    let before = Store.size(s.file) ?? 0
    let taken = try await Images.work { () -> Int in
      try Images.fit(s.file, side)
      return Images.takenAt(s.file)
    }
    let size = Store.size(s.file) ?? 0
    let r = try await api.begin(["event": s.event, "name": s.name, "size": size, "modified": s.at, "at": taken > 0 ? taken : s.at], patience: patience)
    let state = r["state"] as? String
    if state == "trash" {
      done(s)
      await watch(.trashed(s))
      return
    }
    guard let id = r["id"] as? String else { throw Trouble("Máy chủ trả lời lạ.") }
    let fresh = state == "new", ready = r["small"] as? Bool ?? false
    var small: (view: Data, thumb: Data)?
    // Gửi lại sau khi rớt mạng, máy chủ đã có bản xem: khỏi mở ảnh lần nữa.
    if !told.contains(s.key) || (fresh && !ready) {
      let light = narrow
      small = try await Images.work { Images.small(s.file, light: light) }
      if small == nil { throw Trouble("Không đọc được ảnh này.") }
    }
    if !fresh {
      await tell(s, id, small?.thumb)
      done(s)
      return
    }
    if !ready, let small {
      _ = try await send(s, id, "xem.jpg", 0, small.view)
      _ = try await send(s, id, "thumb.jpg", 0, small.thumb)
    }
    guard let file = r["file"] as? String else { throw Trouble("Máy chủ trả lời lạ.") }
    let p = Plan(id: id, file: file, have: r["have"] as? Int ?? 0, early: r["early"] as? Bool ?? false, thumb: small?.thumb)
    if p.early { await tell(s, id, p.thumb) }
    plans[s.key] = p
    log.add("bản xem \(s.name) \(Int(-from.timeIntervalSinceNow * 1000)) ms, ảnh \(before / 1024)\(size < before ? " > \(size / 1024)" : "") KB")
  }

  /// Bước 2: gửi ảnh gốc từng đoạn. Lỗi giữa chừng thì hỏi lại máy chủ đã nhận tới đâu rồi gửi tiếp.
  private func original(_ s: Store.Shot, _ p: Plan) async throws {
    defer { plans[s.key] = nil }
    let from = Date(), size = Store.size(s.file) ?? 0
    let f = try FileHandle(forReadingFrom: s.file)
    defer { try? f.close() }
    var have = p.have, end = false
    while !end {
      for _ in 0..<150 where p.early && rush > 0 && !stopped { try? await Task.sleep(for: .milliseconds(200)) }
      if stopped { throw CancellationError() }
      try f.seek(toOffset: UInt64(have))
      let b = try f.read(upToCount: chunk) ?? Data()
      let r = try await send(s, p.id, p.file, have, b)
      guard let now = r["have"] as? Int else { throw URLError(.cannotParseResponse) }
      have = now
      end = r["done"] as? Bool ?? false
      if !end && have >= size { throw URLError(.cannotParseResponse) }
    }
    await tell(s, p.id, p.thumb)
    done(s)
    log.add("ảnh gốc \(s.name) \(size / 1024) KB, \(Int(-from.timeIntervalSinceNow * 1000)) ms")
  }
}
