import AVFoundation
import CoreImage
import ImageIO
import Observation
import UIKit

/// Quay 1080p đứng ở 120 hình/giây (hoặc mức cao nhất ống kính đó cho phép), không tiếng.
/// Các thuộc tính hiện trên màn hình chỉ đổi trên luồng chính; máy quay chạy trên hàng đợi riêng.
@Observable
final class Camera: NSObject {
  enum State { case starting, ready, denied, missing, interrupted }
  struct Lens: Identifiable, Equatable { let id: String; let kind: AVCaptureDevice.DeviceType }
  struct Trouble: LocalizedError { let errorDescription: String? }

  static let lenses = [Lens(id: "0,5x", kind: .builtInUltraWideCamera), Lens(id: "1x", kind: .builtInWideAngleCamera)]
    .filter { AVCaptureDevice.default($0.kind, for: .video, position: .back) != nil }

  private(set) var state = State.starting
  private(set) var fps = 0
  private(set) var lens: Lens?
  private(set) var recording = false

  @ObservationIgnored let session = AVCaptureSession()
  @ObservationIgnored var onPreview: ((Data) -> Void)?
  @ObservationIgnored private let movie = AVCaptureMovieFileOutput()
  @ObservationIgnored private let frames = AVCaptureVideoDataOutput()
  @ObservationIgnored private let queue = DispatchQueue(label: "camera")
  @ObservationIgnored private let look = DispatchQueue(label: "preview")
  @ObservationIgnored private let painter = CIContext(options: [.cacheIntermediates: false])
  @ObservationIgnored private var lastLook = CFAbsoluteTime(0)
  @ObservationIgnored private var started: (() -> Void)?
  @ObservationIgnored private var finished: CheckedContinuation<URL, Error>?
  @ObservationIgnored private var watching = false

  @MainActor
  func start() async {
    #if targetEnvironment(simulator)
    fps = 120
    state = .ready
    #else
    guard await AVCaptureDevice.requestAccess(for: .video) else {
      state = .denied
      return
    }
    watch()
    let saved = UserDefaults.standard.string(forKey: "ong-kinh")
    guard let l = lens ?? Camera.lenses.first(where: { $0.id == saved }) ?? Camera.lenses.last else {
      state = .missing
      return
    }
    await use(l)
    #endif
  }

  func stop() {
    queue.async { [session] in if session.isRunning { session.stopRunning() } }
  }

  @MainActor
  func use(_ l: Lens) async {
    guard !recording else { return }
    let rate = await withCheckedContinuation { (k: CheckedContinuation<Int?, Never>) in
      queue.async { k.resume(returning: self.configure(l)) }
    }
    guard let rate else {
      state = .missing
      return
    }
    UserDefaults.standard.set(l.id, forKey: "ong-kinh")
    lens = l
    fps = rate
    state = .ready
  }

  /// Trả về số hình mỗi giây đã đặt được, nil khi không mở được ống kính.
  private func configure(_ l: Lens) -> Int? {
    guard let d = AVCaptureDevice.default(l.kind, for: .video, position: .back), let input = try? AVCaptureDeviceInput(device: d) else { return nil }
    session.beginConfiguration()
    for i in session.inputs { session.removeInput(i) }
    guard session.canAddInput(input) else {
      session.commitConfiguration()
      return nil
    }
    session.addInput(input)
    if !session.outputs.contains(movie), session.canAddOutput(movie) { session.addOutput(movie) }
    if !session.outputs.contains(frames), session.canAddOutput(frames) {
      frames.alwaysDiscardsLateVideoFrames = true
      frames.setSampleBufferDelegate(self, queue: look)
      session.addOutput(frames)
    }

    // Chọn kiểu 1080p thường (không HDR) chạy được 120 hình; có nhiều kiểu thì lấy kiểu vừa đủ để hình tốt hơn.
    func top(_ f: AVCaptureDevice.Format) -> Double { f.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0 }
    let plain = d.formats.filter { f in
      let s = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
      let kind = CMFormatDescriptionGetMediaSubType(f.formatDescription)
      return s.width == 1920 && s.height == 1080 && (kind == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange || kind == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange)
    }
    let best = plain.filter { top($0) >= 120 }.min { top($0) < top($1) } ?? plain.max { top($0) < top($1) }
    var rate = 30
    if let best, (try? d.lockForConfiguration()) != nil {
      d.activeFormat = best
      rate = Int(min(120, top(best)))
      let one = CMTime(value: 1, timescale: CMTimeScale(rate))
      d.activeVideoMinFrameDuration = one
      d.activeVideoMaxFrameDuration = one
      if d.isFocusModeSupported(.continuousAutoFocus) { d.focusMode = .continuousAutoFocus }
      if d.isExposureModeSupported(.continuousAutoExposure) { d.exposureMode = .continuousAutoExposure }
      d.unlockForConfiguration()
    }
    if let c = movie.connection(with: .video) {
      // Máy gắn đứng trên cần: khoá cứng chiều dọc, không theo cảm biến vì lực ly tâm làm nó nhận nhầm.
      if c.isVideoRotationAngleSupported(90) { c.videoRotationAngle = 90 }
      if c.isVideoStabilizationSupported { c.preferredVideoStabilizationMode = d.activeFormat.isVideoStabilizationModeSupported(.standard) ? .standard : .off }
      if movie.availableVideoCodecTypes.contains(.h264) { movie.setOutputSettings([AVVideoCodecKey: AVVideoCodecType.h264], for: c) }
    }
    session.commitConfiguration()
    if !session.isRunning { session.startRunning() }
    return rate
  }

  @MainActor
  private func watch() {
    guard !watching else { return }
    watching = true
    let center = NotificationCenter.default
    center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: .main) { [weak self] _ in self?.state = .interrupted }
    center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: .main) { [weak self] _ in self?.state = .ready }
    center.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main) { [weak self] _ in
      guard let self else { return }
      self.queue.async { if !self.session.isRunning { self.session.startRunning() } }
    }
  }

  /// Quay đúng số giây rồi trả về file tạm. `onStart` chạy lúc hình đầu tiên được ghi.
  @MainActor
  func record(_ seconds: Double, onStart: @escaping () -> Void) async throws -> URL {
    guard state == .ready, !recording else { throw Trouble(errorDescription: "Camera chưa sẵn sàng.") }
    recording = true
    defer { recording = false }
    let file = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).mov")
    #if targetEnvironment(simulator)
    onStart()
    try await Camera.sample(file, seconds)
    return file
    #else
    return try await withCheckedThrowingContinuation { k in
      queue.async {
        guard self.session.isRunning, self.movie.connection(with: .video) != nil, !self.movie.isRecording else {
          k.resume(throwing: Trouble(errorDescription: "Camera chưa sẵn sàng."))
          return
        }
        self.started = onStart
        self.finished = k
        self.movie.maxRecordedDuration = CMTime(seconds: seconds, preferredTimescale: 600)
        self.movie.startRecording(to: file, recordingDelegate: self)
      }
    }
    #endif
  }
}

extension Camera: AVCaptureFileOutputRecordingDelegate {
  func fileOutput(_ o: AVCaptureFileOutput, didStartRecordingTo f: URL, from c: [AVCaptureConnection]) {
    queue.async {
      let tell = self.started
      self.started = nil
      DispatchQueue.main.async { tell?() }
    }
  }

  func fileOutput(_ o: AVCaptureFileOutput, didFinishRecordingTo f: URL, from c: [AVCaptureConnection], error: Error?) {
    // Hết thời lượng cũng được báo như một lỗi, nhưng file vẫn trọn vẹn.
    let whole = error == nil || ((error as NSError?)?.userInfo[AVErrorRecordingSuccessfullyFinishedKey] as? Bool ?? false)
    queue.async {
      let k = self.finished
      self.finished = nil
      self.started = nil
      if whole { k?.resume(returning: f) } else {
        try? FileManager.default.removeItem(at: f)
        k?.resume(throwing: error!)
      }
    }
  }
}

extension Camera: AVCaptureVideoDataOutputSampleBufferDelegate {
  /// Vài hình nhỏ mỗi giây cho máy tính canh khung.
  func captureOutput(_ o: AVCaptureOutput, didOutput b: CMSampleBuffer, from c: AVCaptureConnection) {
    let now = CFAbsoluteTimeGetCurrent()
    guard now - lastLook > 0.15, !movie.isRecording, let pixels = CMSampleBufferGetImageBuffer(b) else { return }
    lastLook = now
    let image = CIImage(cvPixelBuffer: pixels).oriented(.right).transformed(by: CGAffineTransform(scaleX: 1.0 / 3, y: 1.0 / 3))
    let quality = [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.5]
    guard let jpeg = painter.jpegRepresentation(of: image, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!, options: quality) else { return }
    DispatchQueue.main.async { self.onPreview?(jpeg) }
  }
}

#if targetEnvironment(simulator)
extension Camera {
  /// Máy ảo không có camera: tự vẽ một clip 120 hình/giây để thử trọn đường nối với máy tính.
  static func sample(_ file: URL, _ seconds: Double) async throws {
    let size = CGSize(width: 1080, height: 1920)
    let writer = try AVAssetWriter(outputURL: file, fileType: .mov)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 1080, AVVideoHeightKey: 1920])
    let feed = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: 1080, kCVPixelBufferHeightKey as String: 1920,
    ])
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? Trouble(errorDescription: "Không ghi được clip thử.") }
    writer.startSession(atSourceTime: .zero)
    for i in 0..<Int(seconds * 120) {
      while !input.isReadyForMoreMediaData { try await Task.sleep(for: .milliseconds(5)) }
      var made: CVPixelBuffer?
      if let pool = feed.pixelBufferPool { CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made) }
      guard let p = made else { throw Trouble(errorDescription: "Không tạo được hình thử.") }
      CVPixelBufferLockBaseAddress(p, [])
      if let g = CGContext(data: CVPixelBufferGetBaseAddress(p), width: 1080, height: 1920, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(p), space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) {
        let turn = Double(i) / 120 * 1.3
        g.setFillColor(CGColor(red: 0.08, green: 0.1, blue: 0.45, alpha: 1))
        g.fill(CGRect(origin: .zero, size: size))
        g.setFillColor(CGColor(red: 0.95, green: 0.33, blue: 0, alpha: 1))
        g.fillEllipse(in: CGRect(x: 540 + cos(turn) * 380 - 90, y: 960 + sin(turn) * 380 - 90, width: 180, height: 180))
        g.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        g.fill(CGRect(x: 440, y: 560, width: 200, height: 800))
      }
      CVPixelBufferUnlockBaseAddress(p, [])
      if !feed.append(p, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: 120)) { throw writer.error ?? Trouble(errorDescription: "Không ghi được clip thử.") }
    }
    input.markAsFinished()
    await writer.finishWriting()
    if writer.status != .completed { throw writer.error ?? Trouble(errorDescription: "Không ghi được clip thử.") }
  }
}
#endif
