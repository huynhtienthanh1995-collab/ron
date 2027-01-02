import Foundation

/// Nhật ký ngắn, để người dùng gửi lại khi có lỗi. Có thêm bản trên đĩa của lần mở này và lần trước, đọc được qua cáp. Không ghi mật khẩu hay mã đăng nhập.
final class Diary: @unchecked Sendable {
  static let shared = Diary()
  private let lock = NSLock()
  private var lines: [String] = []
  private let start = Date()
  private let file: FileHandle?
  private var room = 1 << 20

  private init() {
    let d = URL.applicationSupportDirectory.appendingPathComponent("nhat-ky"), fm = FileManager.default
    let now = d.appendingPathComponent("nay.txt"), old = d.appendingPathComponent("truoc.txt")
    try? fm.createDirectory(at: d, withIntermediateDirectories: true)
    try? fm.removeItem(at: old)
    try? fm.moveItem(at: now, to: old)
    fm.createFile(atPath: now.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    file = try? FileHandle(forWritingTo: now)
  }

  func add(_ s: String) {
    lock.withLock {
      let line = String(format: "%.1f ", -start.timeIntervalSinceNow) + s
      lines.append(line)
      let d = Data((line + "\n").utf8)
      if room > d.count {
        room -= d.count
        try? file?.write(contentsOf: d)
      }
      if lines.count > 500 { lines.remove(at: 100) }
    }
  }

  var text: String { lock.withLock { lines.joined(separator: "\n") } }
}

func hex<T: BinaryInteger>(_ v: T) -> String { "0x" + String(v, radix: 16) }
