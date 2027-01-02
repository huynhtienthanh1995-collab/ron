import SwiftUI

struct SettingsView: View {
  @Environment(Model.self) private var model
  @State private var help = false
  @State private var leaving = false
  @State private var tuning = false

  private static let sizes = [(0, "Ảnh gốc, giữ nguyên chất lượng"), (4000, "Cạnh dài 4000, in đẹp tới khổ A3"), (3000, "Cạnh dài 3000, in đẹp tới khổ A4"), (2048, "Cạnh dài 2048, chỉ để xem và đăng mạng")]

  var body: some View {
    Page {
      Text("Cài đặt").font(.title.bold())
      head("Chụp và gửi ảnh")
      Menu {
        Picker("Cỡ ảnh gửi lên web", selection: Binding { model.side } set: { model.resize($0) }) {
          ForEach(Self.sizes, id: \.0) { Text($0.1).tag($0.0) }
        }
      } label: { Text("Cỡ ảnh: \(model.side == 0 ? "Gốc" : String(model.side))") }.buttonStyle(Big())
      Button("Cách đặt máy ảnh") { help = true }.buttonStyle(Big())
      head("Chỉnh ảnh sau khi chụp")
      Menu {
        Picker("Chỉnh ảnh sau khi chụp", selection: Binding { model.retouching } set: { model.retouch($0) }) {
          ForEach(Model.Retouching.allCases, id: \.self) { Text(Self.ways[$0]!).tag($0) }
        }
      } label: { Text("Chỉnh ảnh: \(Self.ways[model.retouching]!)") }.buttonStyle(Big())
      switch model.retouching {
      case .off: note("Sáng, tối, ấm, lạnh, mịn da, son môi và má hồng. Đang tắt: ảnh lên web đúng như lúc chụp.")
      case .auto:
        Button("Đặt mức chỉnh") { tuning = true }.buttonStyle(Big(main: !model.tone.isOn))
        note(model.tone.isOn ? "Mọi ảnh mới được chỉnh theo mức đã đặt rồi tự lên web. Ảnh trong thẻ máy ảnh và trong ứng dụng Ảnh giữ nguyên." : "Chưa đặt mức nào nên ảnh vẫn lên web đúng như lúc chụp.")
      case .each: note("Ảnh mới nằm ở mục Chờ chỉnh trong tab Chụp. Bạn chỉnh rồi bấm gửi thì ảnh mới lên web.")
      }
      head("Khác")
      ShareLink(item: diary, subject: Text("Nhật ký RonBooth")) { Text("Gửi nhật ký lỗi") }.buttonStyle(Big())
      Button("Đăng xuất") { leaving = true }.buttonStyle(Big())
      Text("Bản \(Self.version)").font(.footnote).foregroundStyle(Look.soft)
    }
    .toolbar(.hidden, for: .navigationBar)
    .sheet(isPresented: $help) { HelpView() }
    .fullScreenCover(isPresented: $tuning) { RetouchView(start: nil) }
    .alert("Đăng xuất?", isPresented: $leaving) {
      Button("Huỷ", role: .cancel) {}
      Button("Đăng xuất", role: .destructive) { model.signOut() }
    } message: { if model.waitingAll > 0 { Text("Còn \(model.waitingAll) ảnh chưa lên web. Ảnh được giữ trong máy và lên tiếp khi bạn đăng nhập lại.") } }
  }

  private static let ways: [Model.Retouching: String] = [.off: "Tắt", .auto: "Tự chỉnh mọi ảnh", .each: "Xem và chỉnh từng tấm"]

  private func note(_ s: String) -> some View { Text(s).font(.footnote).foregroundStyle(Look.soft) }

  private func head(_ s: String) -> some View { Text(s).font(.subheadline.weight(.semibold)).foregroundStyle(Look.soft).padding(.top, 12) }

  private static var version: String {
    let i = Bundle.main.infoDictionary
    return "\(i?["CFBundleShortVersionString"] ?? "") (\(i?["CFBundleVersion"] ?? ""))"
  }

  private var diary: String {
    let d = UIDevice.current
    return "Bản \(Self.version), \(d.model), \(d.systemName) \(d.systemVersion)\n" + Diary.shared.text
  }
}

struct HelpView: View {
  @Environment(\.dismiss) private var dismiss

  private static let steps: [(String, [String])] = [
    ("Cáp", ["Máy có cổng USB-C (iPhone 15 trở lên, iPad đời mới): cắm thẳng cáp USB-C truyền được dữ liệu.", "Máy có cổng Lightning: cần đầu chuyển Lightning to USB 3 Camera Adapter của Apple.", "Khi iOS hỏi quyền, chọn Cho phép."]),
    ("Sony A7 IV", ["MENU → Network → Cnct./Remote Sht. → Remote Shoot Function → Remote Shooting: On. Máy chưa lên phần mềm mới thì mục này tên là PC Remote.", "Cũng trong Cnct./Remote Sht. → Remote Shoot Setting: Still Img. Save Dest. chọn Dest.+Camera, Save Image Size chọn Original.", "Nếu chụp RAW+JPEG: RAW+J Save Image chọn JPEG Only cho nhanh.", "Cắm cáp, chọn Remote Shooting trên màn hình máy ảnh."]),
    ("Panasonic Lumix (S5IIX, S1II)", ["Cắm cáp, chọn PC(Tether) trên màn hình máy ảnh.", "Để chất lượng ảnh là JPEG cho nhanh. RAW+JPEG cũng được, app chỉ gửi JPEG."]),
    ("Leica SL3-S", ["MENU → USB Mode chọn PTP. Tắt sạc qua USB nếu có mục này.", "Lắp thẻ nhớ, đặt ảnh JPG hoặc DNG+JPG, rồi cắm cáp."]),
    ("Canon 70D, M50", ["Tắt Wi-Fi trên máy ảnh, vì đang bật Wi-Fi thì cổng USB không chạy.", "Lắp thẻ nhớ, đặt ảnh JPEG hoặc RAW+JPEG, tắt Auto power off.", "Hai máy này không có cổng Type-C. 70D dùng cáp Mini USB, M50 dùng cáp Micro USB."]),
  ]

  var body: some View {
    Page {
      Text("Cách đặt máy ảnh").font(.title2.bold()).padding(.top, 8)
      Text("Phần nối máy ảnh qua cáp trên iPhone, iPad còn đang thử nghiệm. Hãy thử ở nhà trước khi mang đi sự kiện.").foregroundStyle(Look.soft)
      ForEach(Self.steps, id: \.0) { s in
        Text(s.0).font(.headline).padding(.top, 10)
        ForEach(Array(s.1.enumerated()), id: \.0) { i, t in Text("\(i + 1). \(t)") }
      }
      Button("Đóng") { dismiss() }.buttonStyle(Big(main: true)).padding(.top, 12)
    }
  }
}
