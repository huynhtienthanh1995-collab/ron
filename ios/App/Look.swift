import CoreImage.CIFilterBuiltins
import SwiftUI

/// Màu và nút dùng chung, giống app Android.
enum Look {
  static let back = Color(hex: 0x131211), card = Color(hex: 0x1e1c1b), line = Color(hex: 0x4a4541)
  static let ink = Color(hex: 0xf6f3f0), soft = Color(hex: 0xb3aca6), accent = Color(hex: 0xff6a1a)
  static let bad = Color(hex: 0xff9d8f), good = Color(hex: 0x5ccf8a)
}

extension Color {
  init(hex: UInt32) { self.init(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255) }
}

struct Big: ButtonStyle {
  var main = false
  var color = Look.ink
  @Environment(\.isEnabled) private var on

  func makeBody(configuration c: Configuration) -> some View {
    c.label
      .font(main ? .body.weight(.bold) : .body.weight(.medium))
      .multilineTextAlignment(.center)
      .foregroundStyle(main ? Color(hex: 0x1a0d04) : color)
      .padding(.horizontal, 12).padding(.vertical, 12)
      .frame(maxWidth: .infinity, minHeight: 52)
      .background(main ? Look.accent : Look.card, in: RoundedRectangle(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(main ? .clear : Look.line))
      .contentShape(RoundedRectangle(cornerRadius: 12))
      .opacity(on ? (c.isPressed ? 0.7 : 1) : 0.45)
  }
}

/// Khung cuộn của một tab. Trên iPad nội dung không kéo dài hết màn hình.
struct Page<C: View>: View {
  var wide = false
  @ViewBuilder var content: C

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 12) { content }
        .frame(maxWidth: wide ? 820 : 640, alignment: .leading)
        .padding(20)
        .frame(maxWidth: .infinity)
    }
    .background { Look.back.ignoresSafeArea().ignoresSafeArea(.keyboard) }
    .foregroundStyle(Look.ink)
    .presentationBackground(Look.back)
  }
}

/// Lưới ảnh: 3 cột trên iPhone, nhiều cột hơn trên iPad.
struct Tiles<C: View>: View {
  @ViewBuilder var content: C
  var body: some View { LazyVGrid(columns: [GridItem(.adaptive(minimum: 104, maximum: 200), spacing: 6)], spacing: 6) { content } }
}

struct Tile: View {
  let image: UIImage?
  var on = false

  var body: some View {
    Look.card
      .aspectRatio(3 / 2, contentMode: .fit)
      .overlay { if let image { Image(uiImage: image).resizable().scaledToFill() } }
      .clipped()
      .overlay { if on { Rectangle().fill(Look.accent.opacity(0.35)).strokeBorder(Look.accent, lineWidth: 4) } }
      .overlay(alignment: .topTrailing) { if on { Image(systemName: "checkmark.circle.fill").foregroundStyle(.white, Look.accent).font(.title3).padding(8) } }
      .contentShape(Rectangle())
  }
}

/// Ảnh nhỏ tải từ máy chủ, nhớ lại để cuộn qua cuộn lại không tải nữa.
@MainActor
enum Thumbs {
  private static let kept: NSCache<NSString, UIImage> = {
    let c = NSCache<NSString, UIImage>()
    c.countLimit = 600
    return c
  }()

  static func get(_ key: String, _ load: () async throws -> Data) async -> UIImage? {
    if let i = kept.object(forKey: key as NSString) { return i }
    guard let d = try? await load(), let i = UIImage(data: d) else { return nil }
    kept.setObject(i, forKey: key as NSString)
    return i
  }
}

struct WebTile: View {
  let key: String
  var on = false
  let load: () async throws -> Data
  @State private var image: UIImage?
  var body: some View { Tile(image: image, on: on).task(id: key) { image = await Thumbs.get(key, load) } }
}

enum Qr {
  static func draw(_ s: String) -> UIImage? {
    let f = CIFilter.qrCodeGenerator()
    f.message = Data(s.utf8)
    f.correctionLevel = "M"
    guard let o = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 12, y: 12)), let c = CIContext().createCGImage(o, from: o.extent) else { return nil }
    return UIImage(cgImage: c)
  }
}

struct Code: Identifiable {
  var id: String { link + title }
  let title: String
  let how: String
  let link: String
  var image: UIImage?
  var delete: (() -> Void)?
}

/// Màn hình trắng, sáng hết cỡ để khách quét.
struct CodeView: View {
  let code: Code
  @Environment(\.dismiss) private var dismiss
  @State private var light: CGFloat?

  var body: some View {
    GeometryReader { g in
      ScrollView {
        VStack(spacing: 12) {
          Text(code.title).font(.title2.bold())
          if let i = code.image { Image(uiImage: i).resizable().scaledToFit().frame(maxHeight: g.size.height * 0.24).clipShape(RoundedRectangle(cornerRadius: 8)) }
          if let q = Qr.draw(code.link) {
            Image(uiImage: q).interpolation(.none).resizable().scaledToFit().frame(maxWidth: min(g.size.width - 40, g.size.height * 0.45)).accessibilityLabel("Mã QR").accessibilityValue(code.link)
          }
          Text(code.how).font(.headline)
          Text(code.link).font(.footnote).foregroundStyle(Color(hex: 0x5f5853)).textSelection(.enabled)
          VStack(spacing: 10) {
            if let u = URL(string: code.link) { ShareLink(item: u) { Text("Gửi link") }.buttonStyle(Big()) }
            if let d = code.delete {
              Button("Xoá ảnh") {
                dismiss()
                d()
              }.buttonStyle(Big(color: Look.bad))
            }
          }.frame(maxWidth: 480).padding(.top, 8)
        }
        .multilineTextAlignment(.center)
        .padding(20)
        .frame(maxWidth: .infinity, minHeight: g.size.height)
      }
    }
    // Nút Đóng nằm cố định ở dưới, ảnh dọc hay chữ to tới đâu cũng thấy đủ nút.
    .safeAreaInset(edge: .bottom, spacing: 0) {
      Button("Đóng") { dismiss() }.buttonStyle(Big(main: true)).frame(maxWidth: 480).padding(.horizontal, 20).padding(.vertical, 10).frame(maxWidth: .infinity).background(.white)
    }
    .background(.white)
    .foregroundStyle(Color(hex: 0x1b1918))
    .onAppear {
      light = UIScreen.main.brightness
      UIScreen.main.brightness = 1
    }
    .onDisappear { if let light { UIScreen.main.brightness = light } }
  }
}
