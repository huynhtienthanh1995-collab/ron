import Network
import Observation
import SwiftUI
import UIKit

/// Trạng thái chung của app: phiên đăng nhập, sự kiện đang mở, việc chụp và tải ảnh.
@MainActor @Observable
final class Model {
  enum Tab: Hashable { case shoot, photos, events, settings }
  enum Cable { case idle, waiting, connecting, ready, denied, error }

  struct Pic: Identifiable {
    let id: String
    let name: String
    let image: UIImage
  }

  var tab = Tab.events
  private(set) var token: String?
  private(set) var server: String
  private(set) var owner: Bool
  /// Freelancer chỉ chụp vào sự kiện được giao, máy chủ không cho tạo sự kiện.
  private(set) var limited: Bool
  private(set) var side: Int
  private(set) var event: Event?

  /// Đang nghe máy ảnh cắm cáp.
  private(set) var shooting = false
  private(set) var cable = Cable.idle
  private(set) var message = ""
  private(set) var camera = ""
  private(set) var got = 0
  private(set) var sent = 0
  private(set) var skipped = 0
  private(set) var trashed = 0
  private(set) var picking = 0
  private(set) var pickFailed = 0
  private(set) var pickError = ""
  private(set) var trouble: String?
  private(set) var login = false
  private(set) var bad: [String: String] = [:]
  private(set) var speed = 0.0
  private(set) var waiting = 0
  private(set) var waitingAll = 0
  private(set) var recent: [Pic] = []
  var toast: String?

  @ObservationIgnored private let store: Store
  @ObservationIgnored private var uploader: Uploader!
  @ObservationIgnored private let tether = Tether()
  @ObservationIgnored private var loop: Task<Void, Never>?
  @ObservationIgnored private var turn = 0
  @ObservationIgnored private let net = NWPathMonitor()
  /// Đường mạng lần trước, chỉ đụng tới trong hàng `roads`.
  nonisolated(unsafe) private static var road = ""
  private static let roads = DispatchQueue(label: "duong-mang")
  @ObservationIgnored private var night = UIBackgroundTaskIdentifier.invalid
  @ObservationIgnored private let prefs = UserDefaults.standard

  init() {
    #if DEBUG
    let env = ProcessInfo.processInfo.environment
    #else
    let env: [String: String] = [:]
    #endif
    // Bài thử trên máy ảo mở app như vừa mới cài.
    if env["RON_FRESH"] != nil {
      for k in ["server", "owner", "limited", "side", "last", "signed"] { prefs.removeObject(forKey: k) }
      Secret.save(nil)
    }
    server = env["RON_SERVER"] ?? prefs.string(forKey: "server") ?? Api.server
    owner = prefs.object(forKey: "owner") as? Bool ?? true
    limited = prefs.bool(forKey: "limited")
    side = prefs.integer(forKey: "side")
    // Gỡ app thì iOS vẫn giữ mã trong Keychain, nên chỉ tin khi app còn nhớ là đã đăng nhập.
    token = prefs.bool(forKey: "signed") ? Secret.read() : nil
    event = prefs.data(forKey: "last").flatMap { try? JSONDecoder().decode(Event.self, from: $0) }
    store = Store(URL.applicationSupportDirectory.appendingPathComponent("hang"))
    uploader = Uploader(store: store, api: Api(base: server, token: token), side: side) { [weak self] in self?.heard($0) }
    let up = uploader!
    if token != nil { Task { await up.start() } } else { Task { await up.signedOut(); await up.start() } }
    net.pathUpdateHandler = { p in
      // Tên cổng cho biết đang đi Wi-Fi (en), di động (pdp_ip) hay qua VPN (utun, ipsec).
      // iOS báo lại liên tục dù không có gì đổi: chỉ ghi và chỉ gửi lại khi đổi thật.
      let now = "\(p.status), \(p.availableInterfaces.map(\.name).joined(separator: " ")), VPN \(p.usesInterfaceType(.other)), đắt \(p.isExpensive), hạn chế \(p.isConstrained)"
      if now == Model.road { return }
      Model.road = now
      Diary.shared.add("đường mạng: " + now)
      if p.status == .satisfied { Task { await up.wake() } }
    }
    net.start(queue: Model.roads)
    count()
  }

  var api: Api { Api(base: server, token: token) }

  func say(_ s: String) { toast = s }

  // MARK: Phiên đăng nhập

  /// Địa chỉ hợp lệ là https; máy ảo được dùng máy chủ thử trên chính máy tính.
  static func address(_ s: String) -> String? {
    var a = s.trimmingCharacters(in: .whitespacesAndNewlines)
    while a.hasSuffix("/") { a.removeLast() }
    if a.hasSuffix("/anh") { a.removeLast(4) }
    #if targetEnvironment(simulator)
    if a.hasPrefix("http://localhost:") { return a }
    #endif
    return a.hasPrefix("https://") && URL(string: a)?.host() != nil ? a : nil
  }

  func signIn(server s: String, name: String, password: String) async throws {
    guard let base = Model.address(s) else { throw Trouble("Địa chỉ trang ảnh phải bắt đầu bằng https://") }
    let j = try await Api(base: base, token: nil).post("login", ["name": name, "password": password, "keep": true])
    guard let t = j["token"] as? String else { throw Trouble("Máy chủ trả lời lạ.") }
    server = base
    token = t
    Secret.save(t)
    prefs.set(base, forKey: "server")
    prefs.set(true, forKey: "signed")
    login = false
    trouble = nil
    await uploader.signedIn(api)
  }

  func signOut() {
    let a = api
    stopShooting()
    token = nil
    event = nil
    Secret.save(nil)
    limited = false
    prefs.removeObject(forKey: "limited")
    prefs.removeObject(forKey: "signed")
    prefs.removeObject(forKey: "last")
    tab = .events
    Task {
      await uploader.signedOut()
      // Không gọi được thì phiên tự hết hạn sau 30 ngày.
      _ = try? await a.post("logout", [:])
    }
  }

  /// Máy chủ báo phiên đã hết: về màn đăng nhập, ảnh chờ vẫn giữ.
  func expired() { login = true }

  func know(owner: Bool, limited: Bool) {
    self.owner = owner
    self.limited = limited
    prefs.set(owner, forKey: "owner")
    prefs.set(limited, forKey: "limited")
  }

  func resize(_ side: Int) {
    self.side = side
    prefs.set(side, forKey: "side")
    Task { await uploader.resize(side) }
  }

  // MARK: Sự kiện

  /// Trả về false khi đang chụp vào sự kiện khác.
  func open(_ e: Event) -> Bool {
    if e.id != event?.id {
      if shooting || picking > 0 { return false }
      got = 0
      sent = 0
      skipped = 0
      trashed = 0
      recent = []
    }
    event = e
    prefs.set(try? JSONEncoder().encode(e), forKey: "last")
    count()
    return true
  }

  /// Link album. Máy chủ chưa đặt tên miền riêng cho khách thì trả về link không kèm tên miền: dùng địa chỉ trang ảnh.
  func link(_ e: Event) -> String { e.link.hasPrefix("/") ? server + e.link : e.link }

  /// Link của một ảnh, cùng tên miền với link album: …/e/<sự kiện> thành …/a/<ảnh>.
  func link(_ e: Event, photo id: String) -> String? {
    let l = link(e)
    return l.range(of: "/e/", options: .backwards).map { String(l[..<$0.lowerBound]) + "/a/" + id }
  }

  // MARK: Ảnh vào hàng chờ

  private func count() {
    let all = store.all()
    waitingAll = all.count
    waiting = all.filter { $0.event == event?.id }.count
    // Khoá màn hình là iOS dừng app, nên giữ màn hình sáng khi đang chụp hoặc còn ảnh chưa gửi xong.
    UIApplication.shared.isIdleTimerDisabled = shooting || picking > 0 || (waitingAll > bad.count && !login && token != nil)
  }

  private func added() {
    got += 1
    count()
    Task { await uploader.wake() }
  }

  /// Ảnh vừa chụp bằng camera của máy.
  func shot(_ d: Data) {
    guard let e = event else { return }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyyMMdd_HHmmss_SSS"
    do {
      try store.keep(d, event: e.id, name: "IP_\(f.string(from: Date())).jpg")
      added()
    } catch { say(Api.why(error)) }
  }

  /// Ảnh chọn từ thư viện, chép từng ảnh một.
  func pick(_ all: [() async throws -> (Data, String)]) {
    guard let e = event, !all.isEmpty else { return }
    if picking == 0 {
      pickFailed = 0
      pickError = ""
    }
    picking += all.count
    count()
    Task {
      for load in all {
        do {
          let (d, name) = try await load()
          guard let x = try await Images.work({ Images.ready(d, name: name) }) else { throw Trouble("Không đọc được ảnh này.") }
          let at = Images.takenAt(x.data)
          let new = try store.keep(x.data, event: e.id, name: x.name, at: at > 0 ? at : Store.now())
          picking -= 1
          if new { added() }
        } catch {
          Diary.shared.add("chép ảnh: \(error)")
          picking -= 1
          pickFailed += 1
          pickError = error is Trouble ? error.localizedDescription : "Không đọc được ảnh. Nếu ảnh nằm trên iCloud, hãy kiểm tra mạng."
        }
      }
      count()
    }
  }

  // MARK: Đưa lên web

  private func heard(_ n: Uploader.News) {
    switch n {
    case let .sent(s, id, thumb):
      if s.event == event?.id {
        sent += 1
        if let i = thumb.flatMap(UIImage.init(data:)) { recent.insert(Pic(id: id, name: s.name, image: i), at: 0) }
        if recent.count > 18 { recent.removeLast() }
      }
    case let .trashed(s):
      if s.event == event?.id { trashed += 1 }
    case let .changed(t, l, b, v):
      trouble = t
      login = l
      bad = b
      speed = v
    }
    count()
    if waitingAll == 0 { endNight() }
  }

  func retry() { Task { await uploader.retry() } }

  /// Bỏ ảnh vừa xoá khỏi hàng ảnh mới.
  func forget(_ ids: Set<String>) { recent.removeAll { ids.contains($0.id) } }

  // MARK: Ra vào app

  func phase(_ p: ScenePhase) {
    if p == .background {
      // iOS cho app chạy thêm chừng nửa phút để gửi nốt ảnh.
      if waitingAll > 0 && night == .invalid { night = UIApplication.shared.beginBackgroundTask { [weak self] in MainActor.assumeIsolated { self?.endNight() } } }
    } else if p == .active {
      endNight()
      count()
      Task { await uploader.wake() }
    }
  }

  private func endNight() {
    if night == .invalid { return }
    UIApplication.shared.endBackgroundTask(night)
    night = .invalid
  }

  // MARK: Máy ảnh cắm cáp

  func startShooting() {
    if shooting || event == nil { return }
    shooting = true
    set(.waiting)
    count()
    turn += 1
    let mine = turn, before = loop
    // Đợi lần chụp trước đóng máy ảnh xong mới mở lại.
    loop = Task {
      await before?.value
      await listen(mine)
    }
  }

  func stopShooting() {
    shooting = false
    set(.idle)
    count()
  }

  private func set(_ c: Cable, _ m: String = "") {
    cable = c
    message = m
  }

  private func on(_ mine: Int) -> Bool { shooting && mine == turn }

  private func listen(_ mine: Int) async {
    await tether.start()
    var stuck: Tether.Link?
    while on(mine) {
      if tether.gate == .denied {
        set(.denied)
      } else if let l = tether.link, l !== stuck {
        set(.connecting)
        do { try await serve(l, mine) } catch let e as Stop {
          Diary.shared.add("dừng: \(e.text)")
          // Lỗi cần người dùng sửa trên máy ảnh: chờ rút cáp cắm lại mới thử tiếp.
          stuck = l
          if on(mine) { set(.error, e.text) }
        } catch {
          Diary.shared.add("lỗi: \((error as NSError).code) \(error.localizedDescription)")
          if on(mine) && !l.gone { set(.error, error.localizedDescription + " Đang thử lại…") }
          try? await Task.sleep(for: .seconds(1.5))
        }
      } else if tether.link == nil {
        stuck = nil
        set(.waiting)
      }
      try? await Task.sleep(for: .milliseconds(500))
    }
    tether.stop()
  }

  private func serve(_ l: Tether.Link, _ mine: Int) async throws {
    try await l.open()
    let c: Camera
    do {
      c = try await Camera.open(l, self)
    } catch let e as Stop {
      throw e
    } catch {
      // iOS không cho gửi lệnh thẳng tới máy ảnh này: dùng danh sách ảnh mới do iOS báo.
      Diary.shared.add("gửi lệnh không được: \((error as NSError).code) \(error.localizedDescription)")
      if l.gone { throw error }
      try await follow(l, mine)
      return
    }
    camera = c.model
    l.heard = { c.event($0, $1) }
    defer { l.heard = nil }
    while on(mine) && !l.gone {
      let more = try await c.poll()
      if !on(mine) { break }
      set(.ready, c.hint)
      if !more { try await Task.sleep(for: .seconds(c.pause)) }
    }
    if !l.gone { try? await c.close() }
  }

  private func follow(_ l: Tether.Link, _ mine: Int) async throws {
    camera = l.device.name ?? "máy ảnh"
    while on(mine) && !l.gone {
      while let name = l.popOdd() { skipped(name) }
      if let f = l.pop() { try await save(Store.clean(f.name ?? "anh.jpg"), l.read(f)) } else {
        if on(mine) { set(l.listed ? .ready : .connecting) }
        try await Task.sleep(for: .milliseconds(400))
      }
    }
  }
}

extension Model: Shots {
  func save(_ name: String, _ data: Data) async throws {
    guard let e = event else { return }
    try store.keep(data, event: e.id, name: name)
    added()
  }

  func skipped(_ name: String) { skipped += 1 }
}

/// Mã đăng nhập nằm trong Keychain của iOS.
enum Secret {
  private static let key: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "ron", kSecAttrAccount: "token"]

  static func read() -> String? {
    var out: CFTypeRef?
    SecItemCopyMatching(key.merging([kSecReturnData: true]) { $1 } as CFDictionary, &out)
    return (out as? Data).map { String(decoding: $0, as: UTF8.self) }
  }

  static func save(_ s: String?) {
    SecItemDelete(key as CFDictionary)
    guard let s else { return }
    let r = SecItemAdd(key.merging([kSecValueData: Data(s.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
    if r != errSecSuccess { Diary.shared.add("không cất được phiên đăng nhập: \(r)") }
  }
}
