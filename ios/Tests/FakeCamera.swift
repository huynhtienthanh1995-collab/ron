import Foundation
@testable import RonBooth

/// Máy ảnh giả lập, trả lời giống android/test/FakeCamera.java nhưng ở mức lệnh, vì iOS lo phần gói USB.
final class FakeCamera: PtpLink {
  struct Shot {
    var name: String, format: Int, data: Data
    var handle: UInt32 = 0
  }

  enum Kind { case sony, lumix, canon, other }

  let kind: Kind, maker: String, name: String
  var mode = true, noQueue = false, card = true, dead = false, odd = false
  /// Lumix thật báo mã ổ như không có thẻ dù thẻ đang có ảnh.
  var hidden = false
  /// Lumix không chịu lưu cả hai nơi.
  var single = false
  var target: Int, busy = 0, early = 0, remote = 0
  var queue: [Shot] = [], cards: [Shot] = [], errors: [String] = []
  private var news = Data(), phase = 1

  init(_ kind: Kind, _ maker: String, _ name: String) {
    self.kind = kind
    self.maker = maker
    self.name = name
    target = kind == .sony ? 16 : 0
    noQueue = kind == .canon || kind == .other
    // Lần đầu Canon gửi cài đặt.
    for x in [16, 0xc189, 0xd101, 0] { news.put(UInt32(x)) }
  }

  func shoot(_ all: Shot...) {
    for var s in all {
      if !noQueue && target != (kind == .sony ? 16 : 0) { queue.append(s) }
      if kind != .sony && card {
        s.handle = UInt32(0x5100_0001 + cards.count)
        cards.append(s)
        if kind == .canon {
          for x in [UInt32(44), 0xc181, s.handle] { news.put(x) }
          news.append(Data(count: 32))
        }
      }
    }
  }

  /// Canon đang đặt chỉ gửi ra ngoài: ảnh không ghi thẻ.
  func direct(_ s: Shot) {
    var s = s
    s.handle = 0x77
    queue.append(s)
    let n = Data(s.name.utf8) + Data(count: 4)
    for x in [UInt32(28 + n.count), 0xc186, 0x77, UInt32(s.format), 0, UInt32(s.data.count), 0] { news.put(x) }
    news.append(n)
  }

  func run(_ code: Int, _ params: [UInt32], _ data: Data?) async throws -> PtpReply {
    if dead { throw Trouble("rút cáp") }
    var o = Data()
    let r = answer(code, params, data, &o)
    // Qua đúng phần tách gói như khi iOS đưa về.
    var end = Data()
    end.put(UInt32(12))
    end.put(UInt16(3))
    end.put(UInt16(r))
    end.put(UInt32(9))
    return try Ptp.reply(code, o, end)
  }

  private func text(_ o: inout Data, _ s: String) {
    o.append(UInt8(s.utf16.count + 1))
    for c in Array(s.utf16) + [0] { o.put(c) }
  }

  private func list(_ o: inout Data, _ all: [Int]) {
    o.put(UInt32(all.count))
    for x in all { o.put(UInt16(x)) }
  }

  private func prop(_ o: inout Data, _ code: Int, _ type: Int, _ size: Int, _ value: UInt64) {
    o.put(UInt16(code))
    o.put(UInt16(type))
    o.append(contentsOf: [1, 1])
    num(&o, size, 0)
    num(&o, size, value)
  }

  private func num(_ o: inout Data, _ size: Int, _ v: UInt64) { for i in 0..<size { o.append(UInt8(truncatingIfNeeded: v >> UInt64(8 * i))) } }

  private func answer(_ code: Int, _ p: [UInt32], _ data: Data?, _ o: inout Data) -> Int {
    let ok = 0x2001
    switch code {
    case 0x1001:
      o.put(UInt16(100))
      o.put(UInt32(6))
      o.put(UInt16(100))
      text(&o, "ext")
      o.put(UInt16(0))
      list(&o, kind == .sony && mode ? [0x1001, 0x9201, 0x9209] : kind == .canon ? [0x1001, 0x9114, 0x911d] : name.contains("LEICA") ? [0x1001, 0x9005] : [0x1001])
      for _ in 0..<4 { list(&o, []) }
      text(&o, maker)
      text(&o, name)
      return ok
    case 0x1002, 0x1003:
      errors.append("app không được tự mở hay đóng phiên, iOS giữ phiên")
      return ok
    case 0x1008, 0x1009:
      let shot: UInt32 = kind == .sony ? 0xffff_c001 : 0x1234_5678
      guard var f = p[0] == shot ? queue.first : cards.first(where: { $0.handle == p[0] }) else {
        if kind == .sony { errors.append("hỏi ảnh khi máy chưa có ảnh: máy thật sẽ treo") }
        return 0x2009
      }
      if early > 0 {
        early -= 1
        f.data = Data()
      }
      if code == 0x1009 {
        o = f.data
        if p[0] == shot { queue.removeFirst() }
        return ok
      }
      num(&o, 4, 1)
      num(&o, 2, UInt64(f.format))
      num(&o, 2, 0)
      num(&o, 4, UInt64(f.data.count))
      o.append(Data(count: 40))
      text(&o, f.name)
      return ok
    default: break
    }
    switch kind {
    case .sony:
      switch code {
      case 0x9201:
        if Int(p[0]) != phase { errors.append("sai thứ tự kết nối") }
        phase += 1
        return ok
      case 0x9202:
        o.put(UInt16(300))
        list(&o, [0xd215])
        return p[0] == 300 ? ok : 0x201d
      case 0x9209:
        if phase != 4 { errors.append("hỏi thông số khi chưa kết nối xong") }
        num(&o, 8, 5)
        num(&o, 2, 0xd2f0)
        num(&o, 2, 0xffff)
        num(&o, 2, 256)
        text(&o, "x")
        text(&o, "tên")
        num(&o, 1, 0)
        prop(&o, 0xd20d, 6, 4, 0xffff_ffff)
        num(&o, 1, 1)
        num(&o, 12, 9)
        if odd {
          prop(&o, 0xd2ff, 0x33, 2, 1)
          num(&o, 1, 0)
        }
        prop(&o, 0xd222, 4, 2, UInt64(target))
        num(&o, 1, 2)
        for _ in 0..<2 { for x in [3, 1, 16, 17] { num(&o, 2, UInt64(x)) } }
        prop(&o, 0xd215, 4, 2, queue.isEmpty ? 0 : UInt64(0x8000 + queue.count))
        num(&o, 1, 0)
        return ok
      case 0x9205:
        if p[0] == 0xd222 { target = Int(data![0]) }
        return ok
      default: break
      }
    case .canon:
      switch code {
      case 0x9114:
        remote = Int(p[0])
        return ok
      case 0x9115, 0x911d, 0x9117: return ok
      case 0x9104:
        o = queue.removeFirst().data
        return ok
      case 0x9116:
        if remote < 1 { errors.append("hỏi ảnh khi chưa vào chế độ điều khiển") }
        busy -= 1
        if busy >= 0 { return 0x2019 }
        o = news
        news = Data()
        num(&o, 8, 8)
        return ok
      default: break
      }
    case .lumix, .other:
      switch code {
      case 0x9005, 0x9006, 0x9102, 0x9103: return ok
      case 0x1004:
        for x in [2, card && !hidden ? 0x10001 : 0x10000, 0x20000] { o.put(UInt32(x)) }
        return ok
      case 0x1007:
        o.put(UInt32(cards.count))
        for c in cards { o.put(c.handle) }
        return ok
      case 0x940a:
        if !mode { return 0x2005 }
        for x in [0x0800_0090, 4, 0, 0x0800_0091, 2] { o.put(UInt32(x)) }
        o.put(UInt16(target))
        return ok
      case 0x940b:
        if data![8] == 2 && single { return 0x201c }
        target = Int(data![8])
        if target == 1 { errors.append("đặt không lưu thẻ") }
        return ok
      default: break
      }
    }
    errors.append("lệnh lạ \(hex(code))")
    return 0x2005
  }
}
