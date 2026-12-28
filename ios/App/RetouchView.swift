import SwiftUI

/// Màn chỉnh ảnh: từng tấm đang chờ, hoặc đặt mức tự áp cho mọi ảnh (xem thử trên tấm vừa chụp).
struct RetouchView: View {
  /// nil là đặt mức chung.
  let start: Store.Shot?
  @Environment(Model.self) private var model
  @Environment(\.dismiss) private var dismiss
  @State private var shot: Store.Shot?
  @State private var tone = Tone()
  @State private var base: CGImage?
  @State private var shown: UIImage?
  @State private var plain: UIImage?
  @State private var broken = false
  @State private var beauty = false
  @State private var finding = false
  @State private var holding = false
  @State private var asking = false
  /// Kéo nhanh hơn máy tính kịp thì bỏ các mức ở giữa, chỉ tính mức mới nhất.
  @State private var wanted: Tone?
  @State private var running = false

  private var preset: Bool { start == nil }
  private var file: URL? { preset ? (model.hasSample ? model.sample : nil) : shot?.file }

  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Button(preset ? "Huỷ" : "Để sau") { dismiss() }
        Spacer()
        Text(preset ? "Mức chỉnh chung" : "Chỉnh ảnh, còn \(model.desk.count) tấm").font(.headline)
        Spacer()
        Button("Về gốc") { change { $0 = Tone(shade: $0.shade, faces: $0.faces) } }.disabled(!tone.isOn)
      }.padding(.horizontal, 20).padding(.vertical, 12)
      picture
      ScrollView {
        VStack(alignment: .leading, spacing: 14) { controls }.padding(20).frame(maxWidth: 640).frame(maxWidth: .infinity)
      }.frame(maxHeight: 330)
      buttons.frame(maxWidth: 640).padding(.horizontal, 20).padding(.vertical, 10)
    }
    .foregroundStyle(Look.ink)
    .background { Look.back.ignoresSafeArea() }
    .task(id: file) { await load() }
    .onAppear {
      if shot == nil { shot = start }
    }
    .alert("Bỏ ảnh này?", isPresented: $asking) {
      Button("Huỷ", role: .cancel) {}
      Button("Bỏ ảnh", role: .destructive) {
        guard let s = shot else { return }
        model.discard(s)
        next()
      }
    } message: { Text("Ảnh này sẽ không lên web và bị xoá khỏi app. Ảnh trong thẻ máy ảnh hoặc trong ứng dụng Ảnh vẫn còn.") }
  }

  private var picture: some View {
    ZStack {
      Color.black
      if let i = holding ? plain : shown {
        Image(uiImage: i).resizable().scaledToFit().accessibilityLabel(holding ? "Ảnh gốc" : "Ảnh đang chỉnh")
      } else if file == nil {
        Text("Chụp một tấm rồi quay lại đây để thấy kết quả trên ảnh thật.").multilineTextAlignment(.center).foregroundStyle(Look.soft).padding(30)
      } else if broken { Text("Không đọc được ảnh này.").foregroundStyle(Look.soft) } else { ProgressView() }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .overlay(alignment: .bottom) {
      if shown != nil && tone.isOn { Text(holding ? "Ảnh gốc" : "Nhấn giữ để xem ảnh gốc").font(.footnote).padding(.horizontal, 12).padding(.vertical, 6).background(.black.opacity(0.6), in: Capsule()).padding(8) }
    }
    .contentShape(Rectangle())
    .onLongPressGesture(minimumDuration: 30, perform: {}, onPressingChanged: { holding = $0 })
  }

  @ViewBuilder private var controls: some View {
    Picker("Nhóm", selection: $beauty) {
      Text("Sáng và màu").tag(false)
      Text("Da và trang điểm").tag(true)
    }.pickerStyle(.segmented)
    if !beauty {
      slide("Sáng / tối", \.light, -100...100, 5)
      slide("Ấm / lạnh", \.warm, -100...100, 5)
    } else {
      let faces = tone.faces ?? []
      // Đặt mức chung thì mặt được tìm riêng trong từng ảnh, nên không cần thấy mặt ở ảnh mẫu.
      let can = preset || !faces.isEmpty
      if finding { Text("Đang tìm khuôn mặt…").font(.subheadline).foregroundStyle(Look.soft) }
      else if base != nil && faces.isEmpty { Text(preset ? "Ảnh mẫu không có khuôn mặt nào nên chưa thấy son và má hồng." : "Không thấy khuôn mặt nào trong ảnh để trang điểm.").font(.subheadline).foregroundStyle(Look.soft) }
      slide("Mịn da", \.smooth, 0...10, 1)
      slide("Son môi", \.lips, 0...100, 10).disabled(!can)
      slide("Má hồng", \.blush, 0...100, 10).disabled(!can)
      HStack(spacing: 10) {
        ForEach(Shade.all) { s in
          let on = tone.shade == s.id
          Button { change { $0.shade = s.id } } label: {
            HStack(spacing: 6) {
              Circle().fill(Color(hex: s.lip)).frame(width: 18, height: 18)
              Text(s.label).font(.subheadline.weight(on ? .bold : .regular)).lineLimit(1).minimumScaleFactor(0.8)
            }.frame(maxWidth: .infinity, minHeight: 44).overlay(RoundedRectangle(cornerRadius: 10).stroke(on ? Look.accent : Look.line, lineWidth: on ? 2 : 1)).contentShape(Rectangle())
          }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
        }
      }.disabled(!can)
      if preset { Text("Tự chỉnh thì mọi người trong ảnh đều được trang điểm. Muốn chọn từng người, dùng Xem và chỉnh từng tấm.").font(.footnote).foregroundStyle(Look.soft) }
      if !preset && faces.count > 1 {
        Text("Chạm vào người không muốn trang điểm").font(.subheadline).foregroundStyle(Look.soft)
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 10) {
            ForEach(Array(faces.enumerated()), id: \.0) { n, f in
              Button { change { $0.faces?[n].off.toggle() } } label: { chip(f) }.buttonStyle(.plain)
                .accessibilityLabel("Trang điểm người \(n + 1)").accessibilityValue(f.off ? "Tắt" : "Bật")
            }
          }
        }
      }
    }
  }

  @ViewBuilder private var buttons: some View {
    if preset {
      Button("Lưu mức này") {
        model.remember(tone)
        dismiss()
      }.buttonStyle(Big(main: true))
    } else {
      VStack(spacing: 10) {
        if model.desk.count > 1 {
          Button("Gửi cả \(model.desk.count) ảnh với mức này") {
            guard let s = shot else { return }
            model.remember(tone)
            model.send([s], tone)
            model.send(model.desk, tone.plain)
            dismiss()
          }.buttonStyle(Big())
        }
        HStack(spacing: 10) {
          Button("Bỏ ảnh này") { asking = true }.buttonStyle(Big(color: Look.bad))
          Button("Gửi lên web") {
            guard let s = shot else { return }
            model.remember(tone)
            model.send([s], tone)
            next()
          }.buttonStyle(Big(main: true))
        }
      }.disabled(shot == nil)
    }
  }

  private func slide(_ label: String, _ key: WritableKeyPath<Tone, Double>, _ range: ClosedRange<Double>, _ step: Double) -> some View {
    let v = Int(tone[keyPath: key])
    return VStack(alignment: .leading, spacing: 2) {
      HStack {
        Text(label).font(.subheadline.weight(.semibold))
        Spacer()
        Text(range.lowerBound < 0 && v > 0 ? "+\(v)" : "\(v)").font(.subheadline.monospacedDigit()).foregroundStyle(Look.soft)
      }.accessibilityHidden(true)
      Slider(value: Binding { tone[keyPath: key] } set: { x in change { $0[keyPath: key] = x } }, in: range, step: step).accessibilityLabel(label)
    }
  }

  private func chip(_ f: Face) -> some View {
    let side: CGFloat = 60
    return Group {
      if let b = base {
        let w = CGFloat(b.width), h = CGFloat(b.height), s = max(f.box.width * w, f.box.height * h) * 1.2
        let r = CGRect(x: f.box.midX * w - s / 2, y: f.box.midY * h - s / 2, width: s, height: s)
        if let c = b.cropping(to: r) { Image(decorative: c, scale: 1).resizable().scaledToFill() } else { Look.card }
      }
    }
    .frame(width: side, height: side).clipShape(Circle())
    .opacity(f.off ? 0.35 : 1)
    .overlay(Circle().stroke(f.off ? Look.line : Look.accent, lineWidth: 2))
    .padding(2)
  }

  private func change(_ f: (inout Tone) -> Void) {
    f(&tone)
    render()
  }

  /// Sang ảnh chờ kế tiếp, hết thì đóng.
  private func next() {
    if let s = model.desk.first { shot = s } else { dismiss() }
  }

  private func load() async {
    base = nil
    shown = nil
    broken = false
    // Ảnh sau bắt đầu bằng mức vừa dùng, vì thường chụp cùng một chỗ.
    tone = model.tone
    guard let f = file else { return }
    guard let b = try? await Retouch.work({ Images.quick(f, 1600) }) else {
      if f == file { broken = true }
      return
    }
    if f != file || Task.isCancelled { return }
    base = b
    plain = UIImage(cgImage: b)
    render()
    finding = true
    let faces = (try? await Retouch.work { Retouch.find(b) }) ?? []
    if f != file { return }
    finding = false
    change { $0.faces = faces }
  }

  private func render() {
    wanted = tone
    if running { return }
    running = true
    Task {
      while let t = wanted, let b = base {
        wanted = nil
        // Chưa tìm xong khuôn mặt thì hiện phần sáng, màu trước.
        var now = t
        if now.faces == nil { now.faces = [] }
        let use = now
        let i = use.isOn ? try? await Retouch.work { Retouch.apply(b, use) } : b
        if b === base, let i { shown = UIImage(cgImage: i) }
      }
      running = false
    }
  }
}
