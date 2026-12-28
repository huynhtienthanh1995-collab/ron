import CoreTransferable
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

struct ShootView: View {
  @Environment(Model.self) private var model
  @State private var camera = false
  @State private var picker = false
  @State private var chosen: [PhotosPickerItem] = []
  @State private var code: Code?
  @State private var login = false
  @State private var doomed: String?
  @State private var draft: Store.Shot?

  var body: some View {
    Page(wide: true) {
      if let e = model.event {
        Text(e.title).font(.title2.bold())
        card
        if !model.desk.isEmpty {
          Text("Chờ chỉnh: \(model.desk.count) ảnh").font(.headline).padding(.top, 6)
          ScrollView(.horizontal, showsIndicators: false) {
            LazyHStack(spacing: 6) {
              ForEach(model.desk, id: \.key) { s in
                Button { draft = s } label: { DraftTile(file: s.file).frame(width: 132, height: 88) }.buttonStyle(.plain).accessibilityLabel("Chờ chỉnh \(s.name)")
              }
            }
          }.frame(height: 88)
          Button("Chỉnh và gửi") { draft = model.desk.first }.buttonStyle(Big(main: true))
        }
        controls(e)
        if !model.recent.isEmpty {
          Text("Vừa lên web").font(.subheadline.weight(.semibold)).foregroundStyle(Look.soft).padding(.top, 6)
          Tiles {
            ForEach(model.recent) { p in
              Button { show(e, p) } label: { Tile(image: p.image) }.buttonStyle(.plain).accessibilityLabel(p.name)
            }
          }
        }
      } else { NoEvent() }
    }
    .toolbar(.hidden, for: .navigationBar)
    .fullScreenCover(isPresented: $camera) { CameraView() }
    .fullScreenCover(item: $code) { CodeView(code: $0) }
    .fullScreenCover(item: $draft) { RetouchView(start: $0) }
    .sheet(isPresented: $login) { LoginView(again: true) }
    .photosPicker(isPresented: $picker, selection: $chosen, maxSelectionCount: 200, matching: .images, preferredItemEncoding: .current)
    .onChange(of: chosen) {
      if chosen.isEmpty { return }
      model.pick(chosen.map { i in
        { guard let f = try await i.loadTransferable(type: Picked.self) else { throw Trouble("Không đọc được ảnh này.") }
          return (f.data, f.name) }
      })
      chosen = []
    }
    .deleting($doomed)
  }

  private func show(_ e: Event, _ p: Model.Pic) {
    guard let l = model.link(e, photo: p.id) else { return }
    code = Code(title: e.title, how: "Quét mã để tải ảnh này", link: l, image: p.image) { doomed = p.id }
  }

  private var card: some View {
    let (head, text, line) = status
    return VStack(alignment: .leading, spacing: 8) {
      Text(head).font(.title3.bold())
      if !text.isEmpty { Text(text).font(.subheadline).foregroundStyle(Look.soft) }
      HStack {
        number(max(model.got, model.sent, model.waiting), "đã nhận")
        number(model.sent, "đã lên web")
        number(model.waiting, "đang chờ gửi")
      }.padding(.top, 8)
    }
    .padding(18)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Look.card, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(line))
  }

  private func number(_ n: Int, _ what: String) -> some View {
    VStack(spacing: 0) {
      Text(String(n)).font(.system(size: 36, weight: .bold)).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1)
      Text(what).font(.footnote).foregroundStyle(Look.soft)
    }
    .frame(maxWidth: .infinity)
    .accessibilityElement(children: .ignore).accessibilityLabel("\(n) \(what)")
  }

  private var status: (String, String, Color) {
    switch model.cable {
    case .idle: ("Sẵn sàng", "Chụp bằng \(device), chọn ảnh có sẵn, hoặc nối máy ảnh qua cáp. Ảnh tự lên album này.", Look.line)
    case .waiting: ("Đang chờ máy ảnh", "Cắm cáp từ máy ảnh vào \(device). Lần đầu thì xem Cách đặt máy ảnh trong tab Cài đặt.", Look.line)
    case .connecting: ("Đang kết nối máy ảnh…", "Thẻ nhớ nhiều ảnh thì bước này có thể lâu.", Look.line)
    case .ready: ("Đã nối \(model.camera)", "Cứ chụp trên máy ảnh, từng tấm tự lên web. Giữ app này mở và để màn hình sáng.", Look.good)
    case .denied: ("Chưa có quyền dùng máy ảnh", "Mở Cài đặt của máy, bật Camera cho RonBooth, rồi bấm nối lại.", Look.bad)
    case .error: ("Chưa nối được máy ảnh", model.message, Look.bad)
    }
  }

  private var device: String { UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone" }

  private var notes: [String] {
    var s: [String] = []
    if model.cable == .ready && !model.message.isEmpty { s.append(model.message) }
    if model.picking > 0 { s.append("Đang chép \(model.picking) ảnh từ thư viện…") }
    if model.pickFailed > 0 { s.append("\(model.pickFailed) ảnh không lấy được: \(model.pickError)") }
    if model.trashed > 0 { s.append("\(model.trashed) ảnh đã bị xoá khỏi album trước đó nên không lên lại. Tài khoản chính lấy lại được trong Thùng rác, ở tab Ảnh.") }
    if model.login { s.append("Phiên đăng nhập đã hết. Ảnh vẫn được giữ trong máy, đăng nhập lại thì tự lên tiếp.") }
    else if model.waitingAll > 0, let t = model.trouble { s.append(t) }
    if let b = model.bad.values.first { s.append("\(model.bad.count) ảnh không lên được: \(b)") }
    if model.skipped > 0 { s.append("\(model.skipped) file RAW hoặc HEIF không gửi lên web, chỉ nằm trên thẻ nhớ máy ảnh. App gửi JPEG, nên hãy để máy chụp JPEG hoặc RAW+JPEG.") }
    return s
  }

  @ViewBuilder private func controls(_ e: Event) -> some View {
    if model.waiting > 0 {
      Text((model.speed > 0 ? "Đang gửi khoảng \(String(format: "%.1f", model.speed / 1e6).replacingOccurrences(of: ".", with: ",")) MB mỗi giây. " : "Đang gửi ảnh… ") + "Giữ app mở tới khi gửi xong.").font(.footnote).foregroundStyle(Look.soft)
    }
    if !notes.isEmpty { Text(notes.joined(separator: "\n")).font(.subheadline).foregroundStyle(Look.bad) }
    if model.login { Button("Đăng nhập lại") { login = true }.buttonStyle(Big(main: true)) }
    if !model.bad.isEmpty { Button("Thử lại ảnh lỗi") { model.retry() }.buttonStyle(Big()) }
    Button("Chụp bằng \(device)") { camera = true }.buttonStyle(Big(main: model.desk.isEmpty))
    HStack(spacing: 10) {
      Button("Chọn ảnh có sẵn") { picker = true }.buttonStyle(Big())
      if model.link(e).contains("/e/") { Button("Mã QR sự kiện") { code = .event(e, model) }.buttonStyle(Big()) }
    }
    if model.cable == .denied { Button("Mở Cài đặt của máy") { UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!) }.buttonStyle(Big()) }
    Button(model.shooting ? "Ngừng nối máy ảnh" : "Nối máy ảnh qua cáp (thử nghiệm)") { model.shooting ? model.stopShooting() : model.startShooting() }.buttonStyle(Big())
  }
}

extension Code {
  @MainActor static func event(_ e: Event, _ m: Model) -> Code { Code(title: e.title, how: "Quét mã để xem tất cả ảnh", link: m.link(e)) }
}

/// Ảnh chọn trong thư viện, giữ tên file.
struct Picked: Transferable {
  let data: Data
  let name: String

  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(importedContentType: .image) { f in
      Picked(data: try Data(contentsOf: f.file), name: f.file.lastPathComponent)
    }
  }
}

private struct DraftTile: View {
  let file: URL
  @State private var image: UIImage?
  var body: some View {
    Tile(image: image).task(id: file) { if let c = try? await Retouch.work({ Images.quick(file, 320) }) { image = UIImage(cgImage: c) } }
  }
}

struct NoEvent: View {
  @Environment(Model.self) private var model
  var body: some View {
    Text("Chưa chọn sự kiện").font(.title2.bold())
    Text("Chọn hoặc tạo sự kiện trước, rồi quay lại đây.").foregroundStyle(Look.soft)
    Button("Mở danh sách sự kiện") { model.tab = .events }.buttonStyle(Big(main: true))
  }
}

/// Hỏi rồi xoá một ảnh vừa lên web.
private struct Deleting: ViewModifier {
  @Binding var id: String?
  @Environment(Model.self) private var model

  func body(content: Content) -> some View {
    content.alert("Xoá ảnh này?", isPresented: Binding { id != nil } set: { if !$0 { id = nil } }, presenting: id) { x in
      Button("Huỷ", role: .cancel) {}
      Button("Xoá", role: .destructive) {
        Task { if await model.trash([x]) { model.say("Đã xoá 1 ảnh.") } }
      }
    } message: { _ in Text(Model.trashNote) }
  }
}

extension View {
  func deleting(_ id: Binding<String?>) -> some View { modifier(Deleting(id: id)) }
}

extension Model {
  static let trashNote = "Khách sẽ không xem được nữa. Ảnh nằm trong Thùng rác 30 ngày, trong thời gian đó tài khoản chính lấy lại được. Ảnh trong máy ảnh và trong máy này không bị xoá."

  /// Xoá như trên trang ảnh: ảnh vào Thùng rác, chưa mất hẳn.
  func trash(_ ids: Set<String>) async -> Bool {
    guard let e = event else { return false }
    do {
      _ = try await api.post("trash", ["event": e.id, "ids": Array(ids)])
      forget(ids)
      return true
    } catch {
      say(Api.why(error))
      return false
    }
  }
}
