import Observation
import UIKit

/// Đường nối với app Ron360 trên máy tính: chờ lệnh quay, báo đã quay, gửi hình ngắm và gửi clip.
/// Clip nằm trong máy tới khi máy tính báo nhận đủ, nên rớt mạng giữa chừng không mất clip.
@MainActor @Observable
final class Link {
  enum State { case connecting, connected, lost }

  private(set) var base: URL?
  private(set) var state = State.connecting
  private(set) var pending = 0
  /// Phần đã gửi của clip đang gửi, nil khi không gửi gì.
  private(set) var sending: Double?
  private(set) var trouble: String?

  @ObservationIgnored private var listening: Task<Void, Never>?
  @ObservationIgnored private var uploading: Task<Void, Never>?
  @ObservationIgnored private var previewBusy = false
  @ObservationIgnored private let web: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.waitsForConnectivity = false
    c.allowsCellularAccess = false
    c.timeoutIntervalForRequest = 30
    c.timeoutIntervalForResource = 600
    c.httpMaximumConnectionsPerHost = 4
    return URLSession(configuration: c)
  }()

  private nonisolated static let box = URL.documentsDirectory.appending(path: "ChoGui", directoryHint: .isDirectory)

  init() {
    try? FileManager.default.createDirectory(at: Link.box, withIntermediateDirectories: true)
    if let s = UserDefaults.standard.string(forKey: "may") { base = Link.address(s) }
    pending = Link.waiting().count
  }

  /// Mã QR trên máy tính là địa chỉ trang gửi clip: http://192.168.1.5:3600/gui/<mã>. App dùng đường riêng /may/<mã>.
  nonisolated static func address(_ text: String) -> URL? {
    guard let u = URL(string: text), u.scheme == "http", let host = u.host(), u.pathComponents.count >= 3, ["gui", "may"].contains(u.pathComponents[1]) else { return nil }
    return URL(string: "http://\(host):\(u.port ?? 80)/may/\(u.pathComponents[2])")
  }

  func pair(_ text: String) -> Bool {
    guard let u = Link.address(text) else { return false }
    UserDefaults.standard.set(u.absoluteString, forKey: "may")
    state = .connecting
    base = u
    return true
  }

  func unpair() {
    stop()
    UserDefaults.standard.removeObject(forKey: "may")
    base = nil
  }

  // MARK: Chờ lệnh

  func start(_ camera: Camera) {
    stop()
    listening = Task { [weak self] in
      while !Task.isCancelled { await self?.listen(camera) }
    }
    sendWaiting()
  }

  func stop() {
    listening?.cancel()
    listening = nil
    uploading?.cancel()
    uploading = nil
    sending = nil
  }

  private struct Command: Decodable { let cmd: String; let id: String?; let giay: Double? }

  private func listen(_ camera: Camera) async {
    guard let base else { return }
    let level = UIDevice.current.batteryLevel
    var query = [URLQueryItem(name: "ten", value: UIDevice.current.name), URLQueryItem(name: "san", value: camera.state == .ready ? "1" : "0"), URLQueryItem(name: "fps", value: String(camera.fps))]
    if level >= 0 { query.append(URLQueryItem(name: "pin", value: String(Int((level * 100).rounded())))) }
    do {
      let (data, answer) = try await web.data(from: base.appending(path: "cho").appending(queryItems: query))
      guard (answer as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
      let command = try JSONDecoder().decode(Command.self, from: data)
      if state != .connected {
        state = .connected
        sendWaiting()
      }
      if command.cmd == "quay", let id = command.id { await shoot(id, command.giay ?? 10, camera) }
    } catch {
      if Task.isCancelled { return }
      state = .lost
      try? await Task.sleep(for: .seconds(1.5))
    }
  }

  private func shoot(_ id: String, _ seconds: Double, _ camera: Camera) async {
    trouble = nil
    do {
      let file = try await camera.record(seconds) { [weak self] in
        Task { await self?.post("bat-dau", id: id) }
      }
      try FileManager.default.moveItem(at: file, to: Link.box.appending(path: "\(id).mov"))
      sendWaiting()
    } catch {
      trouble = error.localizedDescription
      await post("loi", id: id, body: Data(error.localizedDescription.utf8))
    }
  }

  private func post(_ path: String, id: String, body: Data = Data()) async {
    guard let base else { return }
    var r = URLRequest(url: base.appending(path: path).appending(queryItems: [URLQueryItem(name: "id", value: id)]))
    r.httpMethod = "POST"
    // Lệnh nhỏ mà quan trọng, rớt thì gửi lại vài lần.
    for _ in 0..<4 {
      if let (_, a) = try? await web.upload(for: r, from: body), (a as? HTTPURLResponse)?.statusCode == 200 { return }
      try? await Task.sleep(for: .milliseconds(300))
    }
  }

  /// Bỏ qua khi hình trước chưa gửi xong, để mạng yếu không bị dồn.
  func preview(_ jpeg: Data) {
    guard let base, state == .connected, sending == nil, !previewBusy else { return }
    previewBusy = true
    var r = URLRequest(url: base.appending(path: "hinh"))
    r.httpMethod = "POST"
    r.timeoutInterval = 4
    Task {
      _ = try? await web.upload(for: r, from: jpeg)
      previewBusy = false
    }
  }

  // MARK: Gửi clip

  private nonisolated static func waiting() -> [URL] {
    let all = (try? FileManager.default.contentsOfDirectory(at: box, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
    let when = { (u: URL) in (try? u.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast }
    return all.filter { $0.pathExtension == "mov" }.sorted { when($0) < when($1) }
  }

  private func sendWaiting() {
    pending = Link.waiting().count
    guard uploading == nil, pending > 0 else { return }
    uploading = Task { [weak self] in
      while !Task.isCancelled, let file = Link.waiting().first {
        guard let self else { return }
        if await self.send(file) { try? FileManager.default.removeItem(at: file) } else { try? await Task.sleep(for: .seconds(2)) }
        self.pending = Link.waiting().count
      }
      if !Task.isCancelled { self?.uploading = nil }
    }
  }

  private func send(_ file: URL) async -> Bool {
    guard let base else { return false }
    let id = file.deletingPathExtension().lastPathComponent
    var r = URLRequest(url: base.appending(path: "clip").appending(queryItems: [URLQueryItem(name: "id", value: id)]))
    r.httpMethod = "POST"
    r.setValue("clip.mov", forHTTPHeaderField: "X-Name")
    sending = 0
    defer { sending = nil }
    let watch = Progress { [weak self] p in Task { @MainActor in if self?.sending != nil { self?.sending = p } } }
    guard let (_, a) = try? await web.upload(for: r, fromFile: file, delegate: watch) else { return false }
    return (a as? HTTPURLResponse)?.statusCode == 200
  }

  private final class Progress: NSObject, URLSessionTaskDelegate {
    private let tell: @Sendable (Double) -> Void
    init(_ tell: @escaping @Sendable (Double) -> Void) { self.tell = tell }
    func urlSession(_ s: URLSession, task: URLSessionTask, didSendBodyData n: Int64, totalBytesSent sent: Int64, totalBytesExpectedToSend all: Int64) {
      if all > 0 { tell(Double(sent) / Double(all)) }
    }
  }
}
