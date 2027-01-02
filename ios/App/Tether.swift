import Foundation
import ImageCaptureCore

/// Máy ảnh cắm cáp, qua ImageCaptureCore là phần của iOS giữ cổng USB. Mọi việc chạy trên luồng chính.
@MainActor
final class Tether: NSObject {
  enum Gate { case ask, allowed, denied }

  private let browser = ICDeviceBrowser()
  private let log = Diary.shared
  private(set) var link: Link?
  private(set) var gate = Gate.ask
  private var on = false

  func start() async {
    if on { return }
    on = true
    browser.delegate = self
    let control = await answer(#selector(ICDeviceBrowser.requestControlAuthorization(completion:))) { browser.requestControlAuthorization(completion: $0) }
    let contents = await answer(#selector(ICDeviceBrowser.requestContentsAuthorization(completion:))) { browser.requestContentsAuthorization(completion: $0) }
    log.add("quyền máy ảnh: điều khiển \(control.rawValue), xem ảnh \(contents.rawValue)")
    // iOS 26 có lúc không hỏi mà trả lời "chưa quyết": vẫn thử nối, chỉ dừng khi người dùng đã từ chối.
    let all = [control, contents]
    gate = all.contains(.authorized) || !all.contains(where: { $0 == .denied || $0 == .restricted }) ? .allowed : .denied
    if on && gate == .allowed && has(#selector(ICDeviceBrowser.start)) { browser.start() }
  }

  /// Máy ảo iOS 26 thiếu hẳn các lệnh này, gọi là app văng.
  private func has(_ s: Selector) -> Bool {
    if browser.responds(to: s) { return true }
    log.add("iOS không có lệnh \(s)")
    return false
  }

  /// Chờ iOS trả lời về quyền. iOS gọi lại từ luồng nào cũng được, có khi gọi hai lần hoặc không gọi.
  private func answer(_ s: Selector, _ ask: (@escaping @Sendable (ICAuthorizationStatus) -> Void) -> Void) async -> ICAuthorizationStatus {
    if !has(s) { return .notDetermined }
    let once = Once<ICAuthorizationStatus>()
    let r: ICAuthorizationStatus? = try? await withCheckedThrowingContinuation { c in
      once.c = c
      ask { once.finish(.success($0)) }
      DispatchQueue.main.asyncAfter(deadline: .now() + 60) { once.finish(.success(.notDetermined)) }
    }
    return r ?? .notDetermined
  }

  func stop() {
    if !on { return }
    on = false
    if has(#selector(ICDeviceBrowser.stop)) { browser.stop() }
    link?.close()
    link = nil
  }

  /// Một máy ảnh đang cắm.
  @MainActor
  final class Link: NSObject, PtpLink {
    let device: ICCameraDevice
    private let log = Diary.shared
    private var id: UInt32 = 0
    private(set) var opened = false
    private(set) var failure: Error?
    private(set) var listed = false
    var gone = false
    var heard: ((Int, Int) -> Void)?
    /// Ảnh JPEG mới do iOS báo, dùng khi iOS không cho gửi lệnh thẳng.
    private(set) var fresh: [ICCameraFile] = []
    private(set) var odd: [String] = []

    init(_ d: ICCameraDevice) {
      device = d
      super.init()
      d.delegate = self
    }

    func open() async throws {
      if !opened {
        failure = nil
        begin()
        for _ in 0..<150 where !opened && failure == nil && !gone { try await Task.sleep(for: .milliseconds(100)) }
      }
      if let failure { throw Trouble("iOS không mở được máy ảnh: \(failure.localizedDescription)") }
      if !opened { throw Trouble("Máy ảnh không trả lời.") }
    }

    private func begin() { device.requestOpenSession() }
    func close() { if opened && !gone { device.requestCloseSession() } }

    func run(_ code: Int, _ params: [UInt32], _ data: Data?) async throws -> PtpReply {
      if gone { throw Trouble("Máy ảnh đã rút cáp.") }
      id += 1
      let command = Ptp.command(code, params, id: id)
      let once = Once<(Data, Data)>()
      let (a, b): (Data, Data) = try await withCheckedThrowingContinuation { c in
        once.c = c
        device.requestSendPTPCommand(command, outData: data) { @Sendable a, b, e in
          if let e { once.finish(.failure(e)) } else { once.finish(.success((a, b))) }
        }
        // Máy treo hoặc bị rút cáp giữa chừng thì iOS có thể không bao giờ trả lời.
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { once.finish(.failure(Trouble("Máy ảnh không trả lời."))) }
      }
      return try Ptp.reply(code, a, b)
    }

    func pop() -> ICCameraFile? { fresh.isEmpty ? nil : fresh.removeFirst() }
    func popOdd() -> String? { odd.isEmpty ? nil : odd.removeFirst() }

    /// Lấy ảnh theo đường của iOS.
    func read(_ f: ICCameraFile) async throws -> Data {
      let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      defer { try? FileManager.default.removeItem(at: dir) }
      let name: String = try await withCheckedThrowingContinuation { c in
        _ = f.requestDownload(options: [.downloadsDirectoryURL: dir, .overwrite: true]) { @Sendable name, e in
          if let e { c.resume(throwing: e) } else { c.resume(returning: name ?? f.name ?? "") }
        }
      }
      return try Data(contentsOf: dir.appendingPathComponent(name))
    }

    fileprivate func added(_ all: [ICCameraItem]) {
      // Trước khi iOS đọc xong thẻ, ảnh được báo là ảnh cũ.
      guard listed else { return }
      for case let f as ICCameraFile in all {
        let name = f.name ?? ""
        if Camera.jpegName(name) { fresh.append(f) } else { odd.append(name) }
      }
    }

    fileprivate func ready() {
      if !listed { log.add("iOS đọc xong thẻ, \(device.mediaFiles?.count ?? 0) file") }
      listed = true
    }

    fileprivate func opened(_ e: Error?) {
      log.add("mở máy ảnh: " + (e.map { "\(($0 as NSError).code) \($0.localizedDescription)" } ?? "được"))
      failure = e
      opened = e == nil
    }

    fileprivate func closed() { opened = false }
  }

  private final class Once<T>: @unchecked Sendable {
    var c: CheckedContinuation<T, Error>?
    private let lock = NSLock()
    func finish(_ r: Result<T, Error>) {
      let x = lock.withLock { () -> CheckedContinuation<T, Error>? in
        defer { c = nil }
        return c
      }
      x?.resume(with: r)
    }
  }
}

extension Tether: ICDeviceBrowserDelegate {
  nonisolated func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
    DispatchQueue.main.async {
      guard let d = device as? ICCameraDevice, self.on else { return }
      self.log.add("cắm \(d.name ?? "máy ảnh")")
      self.link = Link(d)
    }
  }

  nonisolated func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) {
    DispatchQueue.main.async {
      guard let l = self.link, l.device === device else { return }
      self.log.add("rút \(device.name ?? "máy ảnh")")
      l.gone = true
      self.link = nil
    }
  }
}

extension Tether.Link: ICCameraDeviceDelegate {
  nonisolated func device(_ device: ICDevice, didOpenSessionWithError error: Error?) { DispatchQueue.main.async { self.opened(error) } }
  nonisolated func device(_ device: ICDevice, didCloseSessionWithError error: Error?) { DispatchQueue.main.async { self.closed() } }
  nonisolated func didRemove(_ device: ICDevice) { DispatchQueue.main.async { self.gone = true } }
  nonisolated func cameraDevice(_ camera: ICCameraDevice, didAdd items: [ICCameraItem]) { DispatchQueue.main.async { self.added(items) } }
  nonisolated func deviceDidBecomeReady(withCompleteContentCatalog device: ICCameraDevice) { DispatchQueue.main.async { self.ready() } }
  nonisolated func cameraDevice(_ camera: ICCameraDevice, didReceivePTPEvent eventData: Data) {
    let d = Data(eventData)
    // Gói sự kiện: độ dài, loại 4, mã, số thứ tự, tham số.
    if d.count >= 12 { DispatchQueue.main.async { self.heard?(d.u16(6), d.u32(12)) } }
  }

  nonisolated func cameraDevice(_ camera: ICCameraDevice, didRemove items: [ICCameraItem]) {}
  nonisolated func cameraDevice(_ camera: ICCameraDevice, didRenameItems items: [ICCameraItem]) {}
  nonisolated func cameraDevice(_ camera: ICCameraDevice, didReceiveThumbnail thumbnail: CGImage?, for item: ICCameraItem, error: Error?) {}
  nonisolated func cameraDevice(_ camera: ICCameraDevice, didReceiveMetadata metadata: [AnyHashable: Any]?, for item: ICCameraItem, error: Error?) {}
  nonisolated func cameraDeviceDidChangeCapability(_ camera: ICCameraDevice) {}
  nonisolated func cameraDeviceDidRemoveAccessRestriction(_ device: ICDevice) {}
  nonisolated func cameraDeviceDidEnableAccessRestriction(_ device: ICDevice) {}
}
