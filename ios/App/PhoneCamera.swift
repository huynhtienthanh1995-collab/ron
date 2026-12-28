import AVFoundation
import Photos
import SwiftUI

/// Camera của iPhone, iPad. Chỉ ảnh chụp trong màn này mới lên album, ảnh khác trong máy không bị đụng tới.
@MainActor @Observable
final class PhoneCamera: NSObject {
  enum State { case starting, ready, denied, missing }

  private(set) var state = State.starting
  private(set) var front = false
  private(set) var zooms: [CGFloat] = []
  private(set) var zoom: CGFloat = 1
  private(set) var busy = 0
  private(set) var blink = false
  var flash = false
  /// Không cất được vào ứng dụng Ảnh vì chưa có quyền. Ảnh vẫn lên web.
  private(set) var unsaved = false
  @ObservationIgnored var took: ((Data) -> Void)?

  @ObservationIgnored let session = AVCaptureSession()
  @ObservationIgnored private let output = AVCapturePhotoOutput()
  @ObservationIgnored private let queue = DispatchQueue(label: "camera")
  @ObservationIgnored private var device: AVCaptureDevice?
  /// Số phóng của ống kính tiêu chuẩn: máy có ống góc rộng thì 1x trên màn hình ứng với 2 của thiết bị.
  @ObservationIgnored private var unit: CGFloat = 1
  @ObservationIgnored private var shots: [Int64: Shot] = [:]
  @ObservationIgnored private var turner: AVCaptureDevice.RotationCoordinator?
  @ObservationIgnored weak var layer: AVCaptureVideoPreviewLayer?

  func start() async {
    #if targetEnvironment(simulator)
    state = .ready
    zooms = [1, 2]
    #else
    guard await AVCaptureDevice.requestAccess(for: .video) else {
      state = .denied
      return
    }
    use(front: false)
    #endif
    if await PHPhotoLibrary.requestAuthorization(for: .addOnly) != .authorized { unsaved = true }
  }

  func stop() {
    let s = session
    queue.async { if s.isRunning { s.stopRunning() } }
  }

  func flip() { use(front: !front) }

  private func use(front f: Bool) {
    let kinds: [AVCaptureDevice.DeviceType] = f ? [.builtInTrueDepthCamera, .builtInWideAngleCamera] : [.builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera]
    let found = kinds.lazy.compactMap { AVCaptureDevice.default($0, for: .video, position: f ? .front : .back) }.first ?? AVCaptureDevice.default(for: .video)
    guard let d = found, let input = try? AVCaptureDeviceInput(device: d) else {
      if device == nil { state = .missing }
      return
    }
    session.beginConfiguration()
    session.sessionPreset = .photo
    for i in session.inputs { session.removeInput(i) }
    if session.canAddInput(input) { session.addInput(input) }
    if session.outputs.isEmpty && session.canAddOutput(output) { session.addOutput(output) }
    output.maxPhotoQualityPrioritization = .quality
    // 12 đến 24 triệu điểm: đủ in A3 mà gửi lên web nhanh.
    let sizes = d.activeFormat.supportedMaxPhotoDimensions.filter { Int($0.width) * Int($0.height) <= 25_000_000 }
    if let big = sizes.max(by: { Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height) }) { output.maxPhotoDimensions = big }
    session.commitConfiguration()
    device = d
    front = d.position == .front
    let wide = d.constituentDevices.first?.deviceType == .builtInUltraWideCamera
    unit = wide ? CGFloat(truncating: d.virtualDeviceSwitchOverVideoZoomFactors.first ?? 2) : 1
    zooms = []
    if !front {
      if wide { zooms.append(0.5) }
      zooms += [1, 2]
      if let last = d.virtualDeviceSwitchOverVideoZoomFactors.last {
        let far = CGFloat(truncating: last) / unit
        if far > 2 { zooms.append(far) }
      }
    }
    zoom(to: 1)
    follow()
    state = .ready
    let s = session
    queue.async { if !s.isRunning { s.startRunning() } }
  }

  /// Giữ hình xem trước và ảnh chụp đúng chiều cầm máy.
  func follow() {
    guard let device, let layer else { return }
    let t = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: layer)
    turner = t
    turn()
  }

  func turn() {
    guard let t = turner, let c = layer?.connection else { return }
    let a = t.videoRotationAngleForHorizonLevelPreview
    if c.isVideoRotationAngleSupported(a) && c.videoRotationAngle != a { c.videoRotationAngle = a }
  }

  func zoom(to z: CGFloat) {
    guard let d = device, (try? d.lockForConfiguration()) != nil else {
      zoom = z
      return
    }
    let v = min(max(z * unit, d.minAvailableVideoZoomFactor), min(d.maxAvailableVideoZoomFactor, 10 * unit))
    d.videoZoomFactor = v
    d.unlockForConfiguration()
    zoom = v / unit
  }

  /// Lấy nét và đo sáng ở chỗ vừa chạm.
  func focus(_ p: CGPoint) {
    guard let d = device, let at = layer?.captureDevicePointConverted(fromLayerPoint: p), (try? d.lockForConfiguration()) != nil else { return }
    if d.isFocusPointOfInterestSupported && d.isFocusModeSupported(.continuousAutoFocus) {
      d.focusPointOfInterest = at
      d.focusMode = .continuousAutoFocus
    }
    if d.isExposurePointOfInterestSupported && d.isExposureModeSupported(.continuousAutoExposure) {
      d.exposurePointOfInterest = at
      d.exposureMode = .continuousAutoExposure
    }
    d.unlockForConfiguration()
  }

  func shoot() {
    blink = true
    Task {
      try? await Task.sleep(for: .milliseconds(90))
      blink = false
    }
    #if targetEnvironment(simulator)
    got(PhoneCamera.sample())
    #else
    guard state == .ready, session.isRunning, busy < 4 else { return }
    let s = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
    s.photoQualityPrioritization = .balanced
    s.maxPhotoDimensions = output.maxPhotoDimensions
    s.flashMode = flash && output.supportedFlashModes.contains(.on) ? .on : .off
    if let c = output.connection(with: .video) {
      if let a = turner?.videoRotationAngleForHorizonLevelCapture, c.isVideoRotationAngleSupported(a) { c.videoRotationAngle = a }
    }
    let one = Shot { [weak self] id, d in
      self?.shots[id] = nil
      self?.busy -= 1
      if let d { self?.got(d) }
    }
    shots[s.uniqueID] = one
    busy += 1
    output.capturePhoto(with: s, delegate: one)
    #endif
  }

  private func got(_ d: Data) {
    took?(d)
    if unsaved { return }
    PHPhotoLibrary.shared().performChanges { PHAssetCreationRequest.forAsset().addResource(with: .photo, data: d, options: nil) } completionHandler: { ok, e in
      if !ok { Diary.shared.add("cất vào Ảnh: \(e?.localizedDescription ?? "không được")") }
    }
  }

  private final class Shot: NSObject, AVCapturePhotoCaptureDelegate {
    private let done: @MainActor (Int64, Data?) -> Void
    private var data: Data?
    init(_ done: @escaping @MainActor (Int64, Data?) -> Void) { self.done = done }

    func photoOutput(_ o: AVCapturePhotoOutput, didFinishProcessingPhoto p: AVCapturePhoto, error: Error?) {
      if let error { Diary.shared.add("chụp: \(error.localizedDescription)") }
      data = p.fileDataRepresentation()
    }

    func photoOutput(_ o: AVCapturePhotoOutput, didFinishCaptureFor s: AVCaptureResolvedPhotoSettings, error: Error?) {
      let id = s.uniqueID, d = data, done = done
      DispatchQueue.main.async { done(id, d) }
    }
  }

  #if targetEnvironment(simulator)
  /// Máy ảo không có camera: vẽ một ảnh để thử đường tải lên.
  static func sample() -> Data {
    let f = UIGraphicsImageRendererFormat()
    f.scale = 1
    return UIGraphicsImageRenderer(size: CGSize(width: 4032, height: 3024), format: f).jpegData(withCompressionQuality: 0.9) { c in
      let hue = CGFloat.random(in: 0...1)
      let colors = [UIColor(hue: hue, saturation: 0.7, brightness: 0.95, alpha: 1).cgColor, UIColor(hue: (hue + 0.18).truncatingRemainder(dividingBy: 1), saturation: 0.8, brightness: 0.45, alpha: 1).cgColor]
      let g = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray, locations: nil)!
      c.cgContext.drawLinearGradient(g, start: .zero, end: CGPoint(x: 4032, y: 3024), options: [])
      UIColor.white.withAlphaComponent(0.85).setFill()
      for x in [1400, 2016, 2632] { c.cgContext.fillEllipse(in: CGRect(x: x - 200, y: 1100, width: 400, height: 400)) }
      for x in [1400, 2016, 2632] { c.cgContext.fillEllipse(in: CGRect(x: x - 330, y: 1560, width: 660, height: 1200)) }
    }
  }
  #endif
}

private struct Preview: UIViewRepresentable {
  let camera: PhoneCamera

  final class Screen: UIView {
    var camera: PhoneCamera?
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var video: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    override func layoutSubviews() {
      super.layoutSubviews()
      camera?.turn()
    }
  }

  func makeUIView(context: Context) -> Screen {
    let v = Screen()
    v.camera = camera
    v.video.session = camera.session
    v.video.videoGravity = .resizeAspect
    camera.layer = v.video
    camera.follow()
    return v
  }

  func updateUIView(_ v: Screen, context: Context) {}
}

struct CameraView: View {
  @Environment(Model.self) private var model
  @Environment(\.dismiss) private var dismiss
  @State private var camera = PhoneCamera()
  @State private var from: CGFloat?

  var body: some View {
    ZStack {
      Color.black.ignoresSafeArea()
      switch camera.state {
      case .denied:
        note("App chưa được dùng camera", "Mở Cài đặt của máy, bật Camera cho RonBooth.", settings: true)
      case .missing:
        note("Không mở được camera", "Đóng app khác đang dùng camera rồi thử lại.", settings: false)
      default:
        Preview(camera: camera)
          .ignoresSafeArea()
          .gesture(SpatialTapGesture().onEnded { camera.focus($0.location) })
          .simultaneousGesture(MagnifyGesture().onChanged { v in
            if from == nil { from = camera.zoom }
            camera.zoom(to: (from ?? 1) * v.magnification)
          }.onEnded { _ in from = nil })
          .accessibilityHidden(true)
        if camera.blink { Color.black.ignoresSafeArea() }
      }
      VStack {
        HStack {
          Button { dismiss() } label: { Image(systemName: "xmark").round() }.accessibilityLabel("Đóng camera")
          Spacer()
          Text(count).font(.subheadline.weight(.semibold)).padding(.horizontal, 14).padding(.vertical, 8).background(.black.opacity(0.55), in: Capsule())
            .accessibilityIdentifier("dem")
          Spacer()
          Button { camera.flash.toggle() } label: { Image(systemName: camera.flash ? "bolt.fill" : "bolt.slash.fill").round(camera.flash) }
            .accessibilityLabel(camera.flash ? "Tắt đèn flash" : "Bật đèn flash")
        }
        Spacer()
        if let t = model.trouble { hint(t) }
        if camera.unsaved && camera.state == .ready { hint("Ảnh chỉ lên web, không lưu vào ứng dụng Ảnh vì chưa có quyền.") }
        if camera.state == .ready {
          HStack(spacing: 10) {
            ForEach(camera.zooms, id: \.self) { z in
              let on = abs(camera.zoom - z) < 0.05
              Button { camera.zoom(to: z) } label: {
                Text(name(z)).font(.subheadline.weight(.bold)).foregroundStyle(on ? Look.accent : .white).frame(width: 44, height: 44).background(.black.opacity(0.55), in: Circle())
              }
            }
          }.padding(.bottom, 10)
        }
        HStack {
          Group {
            if let p = model.recent.first {
              Image(uiImage: p.image).resizable().scaledToFill().frame(width: 58, height: 58).clipShape(RoundedRectangle(cornerRadius: 10))
            } else { Color.clear.frame(width: 58, height: 58) }
          }.accessibilityHidden(true)
          Spacer()
          Button { camera.shoot() } label: {
            Circle().fill(.white).frame(width: 68, height: 68).padding(5).overlay(Circle().stroke(.white, lineWidth: 4))
          }
          .disabled(camera.state != .ready)
          .accessibilityLabel("Chụp ảnh")
          .keyboardShortcut(.space, modifiers: [])
          Spacer()
          Button { camera.flip() } label: { Image(systemName: "arrow.triangle.2.circlepath.camera").round() }
            .frame(width: 58).accessibilityLabel("Đổi camera trước, sau")
        }
      }
      .padding(20)
    }
    .foregroundStyle(.white)
    .statusBarHidden()
    .persistentSystemOverlays(.hidden)
    .task {
      camera.took = { [weak model] in model?.shot($0) }
      await camera.start()
    }
    .onDisappear { camera.stop() }
  }

  private var count: String { "\(model.sent) đã lên web" + (model.waiting > 0 ? ", \(model.waiting) đang gửi" : "") + (model.desk.isEmpty ? "" : ", \(model.desk.count) chờ chỉnh") }

  private func name(_ z: CGFloat) -> String { (z == z.rounded() ? String(Int(z)) : String(format: "%.1f", z).replacingOccurrences(of: ".", with: ",")) + "x" }

  private func hint(_ s: String) -> some View {
    Text(s).font(.footnote).multilineTextAlignment(.center).padding(.horizontal, 14).padding(.vertical, 8).background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 12)).padding(.bottom, 8)
  }

  private func note(_ title: String, _ text: String, settings: Bool) -> some View {
    VStack(spacing: 12) {
      Text(title).font(.title3.bold())
      Text(text).multilineTextAlignment(.center).foregroundStyle(Look.soft)
      if settings { Button("Mở Cài đặt") { UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!) }.buttonStyle(Big(main: true)).frame(maxWidth: 260) }
    }.padding(30)
  }
}

private extension Image {
  func round(_ on: Bool = false) -> some View {
    font(.system(size: 19, weight: .semibold)).foregroundStyle(on ? Look.accent : .white).frame(width: 48, height: 48).background(.black.opacity(0.55), in: Circle())
  }
}
