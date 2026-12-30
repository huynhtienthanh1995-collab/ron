import AVFoundation
import SwiftUI

/// Lần đầu mở app: quét mã ở mục Thiết bị trên máy tính.
struct PairView: View {
  @Environment(Link.self) private var link
  @State private var wrong = false
  @State private var denied = false

  var body: some View {
    ZStack {
      Color.black.ignoresSafeArea()
      if !denied { Scanner { wrong = !link.pair($0) }.ignoresSafeArea().accessibilityHidden(true) }
      VStack(spacing: 12) {
        Text("Nối với máy tính").font(.title.bold())
        Text(denied ? "App chưa được dùng camera. Mở Cài đặt, chọn Ron360, bật Camera." : "Mở Ron360 trên máy tính, vào mục Thiết bị, rồi đưa camera vào mã QR ở phần iPhone. Hai máy phải chung Wi-Fi.")
          .multilineTextAlignment(.center)
        if wrong { Text("Mã này không phải của Ron360.").foregroundStyle(.orange) }
        Spacer()
      }
      .foregroundStyle(.white).padding(24)
      .background(LinearGradient(colors: [.black.opacity(0.85), .clear], startPoint: .top, endPoint: .center).ignoresSafeArea())
    }
    .task { denied = await !AVCaptureDevice.requestAccess(for: .video) }
  }
}

private struct Scanner: UIViewControllerRepresentable {
  let found: (String) -> Void

  func makeUIViewController(context: Context) -> Eye { Eye(found) }
  func updateUIViewController(_ v: Eye, context: Context) { v.found = found }

  final class Eye: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var found: (String) -> Void
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "scanner")
    private var layer: AVCaptureVideoPreviewLayer?
    private var last = ""

    init(_ f: @escaping (String) -> Void) {
      found = f
      super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
      super.viewDidLoad()
      let l = AVCaptureVideoPreviewLayer(session: session)
      l.videoGravity = .resizeAspectFill
      view.layer.addSublayer(l)
      layer = l
      Task {
        guard await AVCaptureDevice.requestAccess(for: .video) else { return }
        queue.async { [self] in
          guard let d = AVCaptureDevice.default(for: .video), let i = try? AVCaptureDeviceInput(device: d), session.canAddInput(i) else { return }
          session.addInput(i)
          let o = AVCaptureMetadataOutput()
          guard session.canAddOutput(o) else { return }
          session.addOutput(o)
          o.setMetadataObjectsDelegate(self, queue: .main)
          if o.availableMetadataObjectTypes.contains(.qr) { o.metadataObjectTypes = [.qr] }
          session.startRunning()
        }
      }
    }

    override func viewDidLayoutSubviews() {
      super.viewDidLayoutSubviews()
      layer?.frame = view.bounds
    }

    override func viewDidDisappear(_ animated: Bool) {
      super.viewDidDisappear(animated)
      let s = session
      queue.async { s.stopRunning() }
    }

    func metadataOutput(_ o: AVCaptureMetadataOutput, didOutput all: [AVMetadataObject], from c: AVCaptureConnection) {
      guard let text = (all.first as? AVMetadataMachineReadableCodeObject)?.stringValue, text != last else { return }
      last = text
      found(text)
    }
  }
}
