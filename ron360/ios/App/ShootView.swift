import AVFoundation
import SwiftUI

struct ShootView: View {
  @Environment(Link.self) private var link
  @Environment(\.scenePhase) private var phase
  @State private var camera = Camera()
  @State private var asking = false

  var body: some View {
    ZStack {
      Color.black.ignoresSafeArea()
      Screen(session: camera.session).ignoresSafeArea().accessibilityHidden(true)
      if camera.recording { Rectangle().stroke(.red, lineWidth: 14).ignoresSafeArea() }
      VStack(spacing: 10) {
        HStack {
          Label(status.text, systemImage: status.icon).foregroundStyle(status.color).chip()
          Spacer()
          Button("Đổi máy tính") { asking = true }.foregroundStyle(.white).chip().disabled(camera.recording)
        }
        if let note { Text(note).multilineTextAlignment(.center).chip() }
        Spacer()
        if camera.recording { Text("Đang quay").font(.title.bold()).foregroundStyle(.red).chip() }
        if let p = link.sending {
          VStack(spacing: 6) {
            Text("Đang gửi clip sang máy tính")
            ProgressView(value: p).tint(accent).frame(width: 220)
          }.chip()
        } else if link.pending > 0 { Text("\(link.pending) clip chờ gửi").chip() }
        HStack(spacing: 14) {
          ForEach(Camera.lenses) { l in
            Button(l.id) { change(l) }
              .font(.headline).foregroundStyle(camera.lens == l ? accent : .white)
              .frame(width: 58, height: 58).background(.black.opacity(0.6), in: Circle())
              .disabled(camera.recording)
          }
        }
        if camera.fps > 0 { Text("1080p, \(camera.fps) hình/giây").font(.footnote).chip() }
      }
      .padding(18)
    }
    .foregroundStyle(.white)
    .confirmationDialog("Nối với máy tính khác?", isPresented: $asking, titleVisibility: .visible) {
      Button("Quét mã mới") {
        camera.stop()
        link.unpair()
      }
      Button("Thôi", role: .cancel) {}
    }
    .onChange(of: phase, initial: true) { _, now in
      if now == .active { open() } else if now == .background {
        link.stop()
        camera.stop()
      }
    }
    // Báo ngay cho máy tính khi camera vừa sẵn sàng hoặc vừa bị app khác chiếm.
    .onChange(of: camera.state) { if phase == .active && !camera.recording { link.start(camera) } }
    .onDisappear { camera.stop() }
  }

  private func open() {
    camera.onPreview = { [weak link] in link?.preview($0) }
    Task {
      await camera.start()
      link.start(camera)
    }
  }

  private func change(_ l: Camera.Lens) {
    Task {
      await camera.use(l)
      link.start(camera)
    }
  }

  private var status: (text: String, icon: String, color: Color) {
    switch link.state {
    case .connected: ("Đã nối máy tính", "checkmark.circle.fill", .green)
    case .connecting: ("Đang nối máy tính", "arrow.triangle.2.circlepath", .white)
    case .lost: ("Chưa thấy máy tính", "wifi.exclamationmark", .orange)
    }
  }

  private var note: String? {
    switch camera.state {
    case .denied: return "App chưa được dùng camera. Mở Cài đặt, chọn Ron360, bật Camera."
    case .missing: return "Không mở được camera."
    case .interrupted: return "Camera đang bị app khác dùng."
    default: break
    }
    if link.state == .lost { return "Kiểm tra iPhone và máy tính chung Wi-Fi, app Ron360 trên máy tính đang mở, và Ron360 được phép dùng Mạng cục bộ trong Cài đặt. Máy tính vừa đổi Wi-Fi thì quét lại mã." }
    return link.trouble
  }
}

private struct Screen: UIViewRepresentable {
  let session: AVCaptureSession

  final class Video: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var video: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
  }

  func makeUIView(context: Context) -> Video {
    let v = Video()
    v.video.session = session
    v.video.videoGravity = .resizeAspect
    return v
  }

  func updateUIView(_ v: Video, context: Context) {}
}

extension View {
  func chip() -> some View {
    font(.subheadline.weight(.semibold)).padding(.horizontal, 14).padding(.vertical, 9).background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 14))
  }
}
