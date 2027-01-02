import SwiftUI

@main
struct RonApp: App {
  @State private var model = Model()
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup {
      Root()
        .environment(model)
        .preferredColorScheme(.dark)
        .tint(Look.accent)
        .onChange(of: phase) { model.phase(phase) }
    }
  }
}

/// Màn đăng nhập, rồi bốn tab: Chụp, Ảnh, Sự kiện, Cài đặt. Thêm tính năng thì đặt vào tab hợp với nó.
struct Root: View {
  @Environment(Model.self) private var model

  var body: some View {
    @Bindable var model = model
    Group {
      if model.token == nil {
        LoginView()
      } else {
        TabView(selection: $model.tab) {
          Group {
            NavigationStack { ShootView() }.tabItem { Label("Chụp", systemImage: "camera.fill") }.tag(Model.Tab.shoot)
            NavigationStack { AlbumView() }.tabItem { Label("Ảnh", systemImage: "photo.fill") }.tag(Model.Tab.photos)
            NavigationStack { EventsView() }.tabItem { Label("Sự kiện", systemImage: "calendar") }.tag(Model.Tab.events)
            NavigationStack { SettingsView() }.tabItem { Label("Cài đặt", systemImage: "slider.horizontal.3") }.tag(Model.Tab.settings)
          }
          .toolbarBackground(Look.card, for: .tabBar)
        }
      }
    }
    .background { Look.back.ignoresSafeArea().ignoresSafeArea(.keyboard) }
    .overlay(alignment: .bottom) {
      if let t = model.toast {
        Text(t).font(.subheadline.weight(.medium)).multilineTextAlignment(.center).foregroundStyle(Look.back)
          .padding(.horizontal, 18).padding(.vertical, 12).background(Look.ink, in: RoundedRectangle(cornerRadius: 14))
          .padding(.horizontal, 24).padding(.bottom, 90)
          .transition(.opacity)
          .onTapGesture { model.toast = nil }
          .task(id: t) {
            try? await Task.sleep(for: .seconds(3.5))
            if !Task.isCancelled { model.toast = nil }
          }
      }
    }
    .animation(.easeOut(duration: 0.2), value: model.toast)
  }
}

struct LoginView: View {
  /// Đăng nhập lại khi phiên hết hạn: hiện dạng tấm phủ, xong thì tự đóng.
  var again = false
  @Environment(Model.self) private var model
  @Environment(\.dismiss) private var dismiss
  @State private var name = ""
  @State private var password = ""
  @State private var server = ""
  @State private var error = ""
  @State private var busy = false

  var body: some View {
    Page {
      Text(again ? "Đăng nhập lại" : "Chụp ảnh, ảnh tự lên web").font(.title.bold()).padding(.top, 24)
      Text("Dùng tài khoản của trang ảnh sự kiện (tài khoản chính hoặc nhân viên).").foregroundStyle(Look.soft)
      field("Tên đăng nhập") { TextField("", text: $name).textContentType(.username).accessibilityLabel("Tên đăng nhập") }
      field("Mật khẩu") { SecureField("", text: $password).textContentType(.password).accessibilityLabel("Mật khẩu").submitLabel(.go).onSubmit(go) }
      field("Địa chỉ trang ảnh") { TextField("", text: $server).keyboardType(.URL).textContentType(.URL).accessibilityLabel("Địa chỉ trang ảnh") }
      Button(busy ? "Đang đăng nhập…" : "Đăng nhập", action: go).buttonStyle(Big(main: true)).disabled(busy).padding(.top, 8)
      if again { Button("Để sau") { dismiss() }.buttonStyle(Big()) }
      if !error.isEmpty { Text(error).foregroundStyle(Look.bad) }
    }
    .scrollDismissesKeyboard(.interactively)
    .onAppear { server = model.server }
  }

  private func field(_ label: String, @ViewBuilder _ f: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(label).font(.subheadline.weight(.semibold)).accessibilityHidden(true)
      f().textInputAutocapitalization(.never).autocorrectionDisabled().padding(14)
        .background(Color(hex: 0x0c0b0b), in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Look.line))
    }
  }

  private func go() {
    if busy { return }
    busy = true
    error = ""
    Task {
      do {
        try await model.signIn(server: server, name: name.trimmingCharacters(in: .whitespaces), password: password)
        if again { dismiss() }
      } catch { self.error = Api.why(error) }
      busy = false
    }
  }
}
