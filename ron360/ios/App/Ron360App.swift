import SwiftUI

@main
struct Ron360App: App {
  @State private var link = Link()

  var body: some Scene {
    WindowGroup {
      Group {
        if link.base == nil { PairView() } else { ShootView() }
      }
      .environment(link)
      .preferredColorScheme(.dark)
      .persistentSystemOverlays(.hidden)
      .statusBarHidden()
      .onAppear {
        // Máy nằm trên cần xoay cả buổi, không được tự tắt màn hình.
        UIApplication.shared.isIdleTimerDisabled = true
        UIDevice.current.isBatteryMonitoringEnabled = true
      }
    }
  }
}

let accent = Color(red: 0.95, green: 0.33, blue: 0)
