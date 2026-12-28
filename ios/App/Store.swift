import Foundation

/// Ảnh chờ lên web, nằm trong bộ nhớ riêng của app: hàng/<mã sự kiện>/<giờ nhận>~<tên ảnh>. Tắt app hay hết pin vẫn còn.
final class Store: @unchecked Sendable {
  struct Shot: Hashable, Sendable {
    let file: URL
    let event: String
    let name: String
    let at: Int
    var key: String { event + "/" + file.lastPathComponent }
  }

  /// Chừa lại để máy còn chụp được.
  private static let room = 300 << 20
  private let dir: URL
  private let lock = NSLock()
  private var lastAt = 0

  init(_ dir: URL) {
    self.dir = dir
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    // Ảnh chờ có thể nặng vài GB và sẽ lên web, không cần sao lưu vào iCloud.
    var v = URLResourceValues()
    v.isExcludedFromBackup = true
    var d = dir
    try? d.setResourceValues(v)
  }

  static func now() -> Int { Int(Date().timeIntervalSince1970 * 1000) }

  static func clean(_ name: String) -> String {
    String(name.map { "\\/:*?\"<>|~".contains($0) || $0.unicodeScalars.contains { CharacterSet.controlCharacters.contains($0) } ? "_" : $0 })
  }

  /// Cất một ảnh vừa chụp. Mỗi ảnh có giờ nhận riêng nên hai ảnh trùng tên không đè nhau.
  func keep(_ data: Data, event: String, name: String) throws {
    try lock.withLock {
      lastAt = max(lastAt + 1, Store.now())
      try write(data, event: event, file: "\(lastAt)~\(Store.clean(name))")
    }
  }

  /// Ảnh có sẵn: giữ giờ chụp của ảnh, để chọn lại lần nữa máy chủ biết là ảnh cũ. Trả về false nếu ảnh đã nằm trong hàng chờ.
  func keep(_ data: Data, event: String, name: String, at: Int) throws -> Bool {
    try lock.withLock {
      var at = at
      while true {
        let file = "\(at)~\(Store.clean(name))"
        let to = dir.appendingPathComponent(event).appendingPathComponent(file)
        guard let size = Store.size(to) else {
          try write(data, event: event, file: file)
          return true
        }
        if size == data.count { return false }
        at += 1
      }
    }
  }

  private func write(_ data: Data, event: String, file: String) throws {
    let d = dir.appendingPathComponent(event)
    try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
    let free = (try? FileManager.default.attributesOfFileSystem(forPath: d.path)[.systemFreeSize] as? Int) ?? nil
    if let free, free < Store.room + data.count { throw Trouble("Máy sắp hết chỗ trống. Đợi ảnh lên web bớt rồi thử lại.") }
    do {
      // atomic: ghi ra file tạm rồi mới đổi tên, nên hàng chờ không bao giờ có ảnh dở dang.
      try data.write(to: d.appendingPathComponent(file), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      throw Trouble("Không cất được ảnh vào máy.")
    }
  }

  static func size(_ f: URL) -> Int? { (try? FileManager.default.attributesOfItem(atPath: f.path)[.size] as? Int) ?? nil }

  /// Mọi ảnh chờ, cũ trước.
  func all() -> [Shot] {
    let fm = FileManager.default
    var out: [Shot] = []
    for e in (try? fm.contentsOfDirectory(atPath: dir.path)) ?? [] {
      let d = dir.appendingPathComponent(e)
      for f in ((try? fm.contentsOfDirectory(atPath: d.path)) ?? []).sorted() {
        guard let cut = f.firstIndex(of: "~"), let at = Int(f[..<cut]) else { continue }
        out.append(Shot(file: d.appendingPathComponent(f), event: e, name: String(f[f.index(after: cut)...]), at: at))
      }
    }
    return out.sorted { $0.at < $1.at }
  }
}
