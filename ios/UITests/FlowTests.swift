import XCTest

/// Dùng app như người dùng: đăng nhập, tạo sự kiện, chụp, chọn ảnh, mã QR, xoá và lấy lại ảnh.
final class FlowTests: XCTestCase {
  let app = XCUIApplication()

  override func setUp() { continueAfterFailure = false }

  func photo(_ name: String) {
    let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    a.name = name
    a.lifetime = .keepAlways
    add(a)
  }

  /// Chữ hay nút có nhãn bắt đầu bằng `s`.
  func find(_ s: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH[c] %@", s)).firstMatch }

  func see(_ s: String, _ seconds: Double = 25) { XCTAssertTrue(find(s).waitForExistence(timeout: seconds), "không thấy: \(s)\n\(app.debugDescription)") }

  func button(_ s: String) -> XCUIElement { app.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] %@", s)).firstMatch }

  func tap(_ s: String) {
    let b = button(s)
    XCTAssertTrue(b.waitForExistence(timeout: 25), "không thấy nút: \(s)\n\(app.debugDescription)")
    clear(b)
    b.tap()
  }

  /// Hộp hỏi lưu mật khẩu của iOS 26 hiện trễ tuỳ máy nhanh chậm: nút còn bị che thì đóng hộp hỏi rồi mới bấm.
  func clear(_ b: XCUIElement) {
    for _ in 0..<6 where !b.isHittable { later(1) }
  }

  /// Nút trong hộp hỏi.
  func answer(_ s: String) {
    let b = app.alerts.buttons[s]
    XCTAssertTrue(b.waitForExistence(timeout: 10), "không thấy nút trong hộp hỏi: \(s)")
    b.tap()
  }

  func tab(_ s: String) {
    let b = app.tabBars.buttons[s].exists ? app.tabBars.buttons[s].firstMatch : app.buttons[s].firstMatch
    XCTAssertTrue(b.waitForExistence(timeout: 10))
    b.tap()
  }

  private func focused(_ f: XCUIElement) -> Bool { f.value(forKey: "hasKeyboardFocus") as? Bool ?? false }

  func type(_ field: XCUIElement, _ s: String) {
    XCTAssertTrue(field.waitForExistence(timeout: 20))
    clear(field)
    // Máy ảo chậm có lúc bỏ qua lần chạm đầu: chạm lại tới khi ô nhận bàn phím.
    for _ in 0..<4 {
      field.tap()
      let end = Date() + 3
      while !focused(field) && end.timeIntervalSinceNow > 0 { Thread.sleep(forTimeInterval: 0.3) }
      if focused(field) { break }
    }
    field.typeText(s)
  }

  func signIn() {
    app.launchEnvironment = ["RON_FRESH": "1", "RON_SERVER": ProcessInfo.processInfo.environment["RON_SERVER"] ?? ""]
    app.launch()
    type(app.textFields["Tên đăng nhập"], "admin")
    type(app.secureTextFields["Mật khẩu"], "admin12345")
    tap("Đăng nhập")
    later(3)
  }

  /// iOS 26 hỏi lưu mật khẩu sau khi đăng nhập, hộp hỏi che mất nút của app: bấm để sau như người dùng.
  func later(_ seconds: Double) {
    let end = Date() + seconds, home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    repeat {
      for b in [app.buttons["Not Now"].firstMatch, home.buttons["Not Now"].firstMatch] where b.exists {
        b.tap()
        return
      }
      Thread.sleep(forTimeInterval: 0.5)
    } while end.timeIntervalSinceNow > 0
  }

  /// Đăng nhập rồi tạo sự kiện mới, dừng ở tab Chụp.
  func start(_ title: String) {
    signIn()
    tap("Tạo sự kiện mới")
    // Hộp hỏi hiện đúng lúc bấm thì nuốt mất lần bấm đó.
    if !app.textFields["Tên sự kiện"].waitForExistence(timeout: 8) {
      later(5)
      if !app.textFields["Tên sự kiện"].exists { tap("Tạo sự kiện mới") }
    }
    type(app.textFields["Tên sự kiện"], title)
    let create = app.buttons["Tạo sự kiện"].firstMatch
    clear(create)
    // Hộp hỏi hiện đúng lúc đang gõ thì nuốt mất chữ.
    if app.textFields["Tên sự kiện"].value as? String != title { type(app.textFields["Tên sự kiện"], title) }
    photo("tao-su-kien")
    create.tap()
    see("Sẵn sàng")
    see(title)
  }

  /// Chụp bằng camera trong app (máy ảo tự vẽ ảnh).
  func shoot(_ n: Int) {
    tap("Chụp bằng")
    let shutter = app.buttons["Chụp ảnh"]
    XCTAssertTrue(shutter.waitForExistence(timeout: 10))
    for _ in 0..<n {
      shutter.tap()
      Thread.sleep(forTimeInterval: 0.6)
    }
    see("\(n) đã lên web", 60)
    photo("camera")
    tap("Đóng camera")
    see("Vừa lên web")
    see("0 đang chờ gửi", 60)
  }

  func testLogin() {
    app.launchEnvironment = ["RON_FRESH": "1", "RON_SERVER": ProcessInfo.processInfo.environment["RON_SERVER"] ?? ""]
    app.launch()
    type(app.textFields["Tên đăng nhập"], "admin")
    type(app.secureTextFields["Mật khẩu"], "sai-mat-khau")
    tap("Đăng nhập")
    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] 'mật khẩu' AND label != 'Mật khẩu'")).firstMatch.waitForExistence(timeout: 15))
    photo("dang-nhap")
  }

  /// Sự kiện của booth nằm mục riêng, chỉ xem ảnh và lấy mã QR.
  func testBooth() {
    signIn()
    see("Sự kiện từ booth")
    photo("su-kien-booth")
    tap("Tiec booth")
    if !app.buttons["Ảnh booth"].firstMatch.waitForExistence(timeout: 10) {
      later(2)
      tap("Tiec booth")
    }
    see("1 lượt chụp. Bấm")
    Thread.sleep(forTimeInterval: 2)
    photo("anh-booth")
    tap("Mã QR sự kiện")
    let code = app.images["Mã QR"]
    XCTAssertTrue(code.waitForExistence(timeout: 10))
    XCTAssertTrue((code.value as? String ?? "").contains("/e/"), "\(code.value ?? "")")
    tap("Đóng")
    tap("Ảnh booth")
    XCTAssertTrue(code.waitForExistence(timeout: 10))
    XCTAssertTrue((code.value as? String ?? "").contains("/a/"), "\(code.value ?? "")")
    XCTAssertFalse(app.buttons["Xoá ảnh"].exists)
    photo("ma-qr-booth")
  }

  func testShootAndSettings() {
    start("Cuoi Lan Minh")
    photo("chup")
    shoot(3)
    photo("chup-co-anh")
    tap("IP_")
    let code = app.images["Mã QR"]
    XCTAssertTrue(code.waitForExistence(timeout: 10))
    XCTAssertTrue((code.value as? String ?? "").contains("/a/"), "\(code.value ?? "")")
    photo("ma-qr-anh")
    tap("Đóng")

    tab("Cài đặt")
    see("Cỡ ảnh: Gốc")
    photo("cai-dat")
    tap("Cỡ ảnh")
    tap("Cạnh dài 3000")
    see("Cỡ ảnh: 3000")

    // Mở lại app: vẫn còn đăng nhập và nhớ sự kiện.
    app.terminate()
    app.launchEnvironment["RON_FRESH"] = nil
    app.launch()
    see("Cuoi Lan Minh")
    photo("su-kien")
    tab("Chụp")
    see("Sẵn sàng")

    // Bấm nối máy ảnh khi chưa cắm gì: app phải chạy tiếp bình thường.
    tap("Nối máy ảnh")
    let ask = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.firstMatch
    if ask.waitForExistence(timeout: 5) {
      photo("hoi-quyen")
      ask.buttons.element(boundBy: ask.buttons.count - 1).tap()
    }
    Thread.sleep(forTimeInterval: 2)
    photo("noi-may-anh")
    tap("Ngừng nối máy ảnh")
    see("Sẵn sàng")
    tab("Cài đặt")
    tap("Đăng xuất")
    answer("Đăng xuất")
    see("Chụp ảnh, ảnh tự lên web")
  }

  func testAlbum() {
    start("Tiec cuoi nam")
    shoot(4)
    tab("Ảnh")
    see("4 ảnh")
    Thread.sleep(forTimeInterval: 2)
    photo("album")
    tap("Mã QR sự kiện")
    let code = app.images["Mã QR"]
    XCTAssertTrue(code.waitForExistence(timeout: 10))
    XCTAssertTrue((code.value as? String ?? "").contains("/e/"))
    tap("Đóng")
    tap("Chọn ảnh để xoá")
    let tiles = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'IP_'"))
    tiles.element(boundBy: 0).tap()
    tiles.element(boundBy: 1).tap()
    see("Xoá 2 ảnh")
    photo("chon-xoa")
    tap("Xoá 2 ảnh")
    answer("Xoá")
    see("2 ảnh. ")
    tap("Thùng rác")
    see("2 ảnh đã xoá")
    photo("thung-rac")
    tap("Lấy lại tất cả")
    see("Không có ảnh nào đã xoá")
    app.navigationBars.buttons.firstMatch.tap()
    see("4 ảnh")
    tap("Tìm theo khuôn mặt")
    see("Máy chủ sẽ quét khuôn mặt")
    photo("khuon-mat")
    tap("Đóng")
  }

  /// Chỉnh từng tấm rồi mới gửi, sau đó tự chỉnh mọi ảnh.
  func testRetouch() {
    start("Chinh anh")
    tab("Cài đặt")
    tap("Chỉnh ảnh: Tắt")
    tap("Xem và chỉnh từng tấm")
    see("Chỉnh ảnh: Xem và chỉnh")
    photo("cai-dat-chinh")
    tab("Chụp")
    tap("Chụp bằng")
    let shutter = app.buttons["Chụp ảnh"]
    XCTAssertTrue(shutter.waitForExistence(timeout: 10))
    for _ in 0..<3 {
      shutter.tap()
      Thread.sleep(forTimeInterval: 0.8)
    }
    see("0 đã lên web, 3 chờ chỉnh")
    tap("Đóng camera")
    see("Chờ chỉnh: 3 ảnh")
    see("0 đang chờ gửi")
    photo("cho-chinh")
    tap("Chỉnh và gửi")
    see("Ảnh đang chỉnh")
    app.sliders["Sáng / tối"].adjust(toNormalizedSliderPosition: 0.8)
    app.sliders["Ấm / lạnh"].adjust(toNormalizedSliderPosition: 0.7)
    Thread.sleep(forTimeInterval: 1.5)
    photo("chinh-mau")
    tap("Da và trang điểm")
    see("Không thấy khuôn mặt")
    photo("chinh-da")
    tap("Gửi lên web")
    see("Chỉnh ảnh, còn 2 tấm")
    tap("Bỏ ảnh này")
    answer("Bỏ ảnh")
    see("Chỉnh ảnh, còn 1 tấm")
    tap("Gửi lên web")
    see("2 đã lên web", 60)
    see("0 đang chờ gửi", 60)

    tab("Cài đặt")
    tap("Chỉnh ảnh: Xem và chỉnh")
    tap("Tự chỉnh mọi ảnh")
    tap("Đặt mức chỉnh")
    see("Ảnh đang chỉnh")
    photo("muc-chung")
    app.sliders["Ấm / lạnh"].adjust(toNormalizedSliderPosition: 0.2)
    tap("Lưu mức này")
    see("Mọi ảnh mới được chỉnh")
    tab("Chụp")
    tap("Chụp bằng")
    XCTAssertTrue(shutter.waitForExistence(timeout: 10))
    shutter.tap()
    see("3 đã lên web", 60)
    tap("Đóng camera")
    see("0 đang chờ gửi", 60)
    photo("da-tu-chinh")
  }

  /// Ảnh có sẵn trong thư viện là loại HEIC.
  func testPick() {
    start("Chon anh")
    tap("Chọn ảnh có sẵn")
    let image = app.images.matching(NSPredicate(format: "identifier == 'PXGGridLayout-Info'")).firstMatch
    // Máy ảo mới tinh: iOS báo "Đang tải…" lúc dựng thư viện ảnh lần đầu, máy GitHub chậm nên lâu.
    XCTAssertTrue(image.waitForExistence(timeout: 150), app.debugDescription)
    Thread.sleep(forTimeInterval: 3)
    photo("chon-anh")
    // iOS 26 báo ô ảnh không chạm được dù đang hiện rõ, nên chạm thẳng vào chỗ đó như ngón tay.
    image.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    let add = app.buttons.matching(NSPredicate(format: "label IN {'Add', 'Thêm', 'Done', 'Xong'} OR identifier == 'Add'")).firstMatch
    XCTAssertTrue(add.waitForExistence(timeout: 10), app.debugDescription)
    add.tap()
    see("1 đã lên web", 60)
    see("0 đang chờ gửi", 60)
    photo("da-chon")
  }
}
