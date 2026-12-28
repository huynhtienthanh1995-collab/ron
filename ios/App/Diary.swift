import Foundation

/// Nhật ký ngắn trong bộ nhớ, để người dùng gửi lại khi có lỗi. Không ghi mật khẩu hay mã đăng nhập.
final class Diary: @unchecked Sendable {
  static let shared = Diary()
  private let lock = NSLock()
  private var lines: [String] = []
  private let start = Date()

  func add(_ s: String) {
    lock.withLock {
      lines.append(String(format: "%.1f ", -start.timeIntervalSinceNow) + s)
      if lines.count > 500 { lines.remove(at: 100) }
    }
  }

  var text: String { lock.withLock { lines.joined(separator: "\n") } }
}

func hex<T: BinaryInteger>(_ v: T) -> String { "0x" + String(v, radix: 16) }
