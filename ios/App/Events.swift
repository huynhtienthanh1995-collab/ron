import SwiftUI

struct EventsView: View {
  @Environment(Model.self) private var model
  @State private var events: [Event] = []
  @State private var say = "Đang tải…"
  @State private var creating = false
  @State private var login = false

  var body: some View {
    Page {
      Text("Sự kiện").font(.title.bold())
      Text("Chọn sự kiện để đưa ảnh vào.").foregroundStyle(Look.soft)
      if !model.limited {
        Button("Tạo sự kiện mới") {
          creating = true
        }.buttonStyle(Big(main: true))
      }
      if !say.isEmpty { Text(say).foregroundStyle(Look.soft) }
      if model.login { Button("Đăng nhập lại") { login = true }.buttonStyle(Big()) }
      ForEach(events) { e in
        Button { choose(e) } label: {
          HStack {
            VStack(alignment: .leading, spacing: 2) {
              Text(e.title).font(.body.weight(.semibold)).multilineTextAlignment(.leading)
              Text("\(e.count) ảnh").font(.subheadline).foregroundStyle(Look.soft)
            }
            Spacer()
            Image(systemName: e.id == model.event?.id ? "checkmark" : "chevron.right").foregroundStyle(e.id == model.event?.id ? Look.accent : Look.soft).accessibilityHidden(true)
          }
        }.buttonStyle(Big())
      }
      if model.waitingAll > 0 { Text("\(model.waitingAll) ảnh đang chờ lên web.").foregroundStyle(Look.soft) }
    }
    .toolbar(.hidden, for: .navigationBar)
    .refreshable { await load() }
    .task(id: model.login) { await load() }
    .onChange(of: model.tab) { if model.tab == .events { Task { await load() } } }
    .sheet(isPresented: $login) { LoginView(again: true) }
    .sheet(isPresented: $creating) {
      NewEventView { id, title in
        await load()
        if let e = events.first(where: { $0.id == id }) ?? Event(["id": id, "title": title]) { choose(e) }
      }
    }
  }

  private func choose(_ e: Event) {
    if model.open(e) { model.tab = .shoot } else { model.say("Đang chụp vào \(model.event?.title ?? "sự kiện khác"). Bấm Ngừng nối máy ảnh hoặc đợi chép ảnh xong rồi hãy chuyển.") }
  }

  private func load() async {
    do {
      let j = try await model.api.get("events")
      let owner = j["owner"] as? Bool ?? false
      guard owner || j["staff"] as? Bool ?? false else {
        events = []
        say = "Tài khoản khách chỉ xem được ảnh. Hãy đăng xuất rồi vào bằng tài khoản chính hoặc nhân viên."
        return
      }
      model.know(owner: owner, limited: j["limited"] as? Bool ?? false)
      events = (j["events"] as? [Api.Json] ?? []).compactMap(Event.init).filter(\.up)
      say = !events.isEmpty ? "" : model.limited ? "Bạn chưa được giao sự kiện nào." : "Chưa có sự kiện nào. Bấm Tạo sự kiện mới."
    } catch is CancellationError {
    } catch let x as URLError where x.code == .cancelled {
    } catch {
      if (error as? Refused)?.status == 401 { model.expired() }
      say = Api.why(error)
      // Mất mạng vẫn chụp được vào sự kiện mở gần nhất.
      if events.isEmpty, let e = model.event { events = [e] }
    }
  }
}

private struct NewEventView: View {
  let done: (String, String) async -> Void
  @Environment(Model.self) private var model
  @Environment(\.dismiss) private var dismiss
  @State private var title = ""
  @State private var error = ""
  @State private var busy = false
  @FocusState private var typing: Bool

  var body: some View {
    Page {
      Text("Tạo sự kiện mới").font(.title2.bold()).padding(.top, 8)
      TextField("Ví dụ: Cưới Lan & Minh 26/12", text: $title)
        .accessibilityLabel("Tên sự kiện").focused($typing).submitLabel(.done).onSubmit { Task { await create() } }.padding(14)
        .background(Color(hex: 0x0c0b0b), in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Look.line))
      if !error.isEmpty { Text(error).foregroundStyle(Look.bad) }
      HStack(spacing: 10) {
        Button("Huỷ") { dismiss() }.buttonStyle(Big())
        Button(busy ? "Đang tạo…" : "Tạo sự kiện") { Task { await create() } }.buttonStyle(Big(main: true)).disabled(busy)
      }
    }
    .presentationDetents([.medium, .large])
    .onAppear { typing = true }
  }

  private func create() async {
    let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
    if busy { return }
    if name.isEmpty {
      error = "Hãy đặt tên sự kiện."
      return
    }
    busy = true
    defer { busy = false }
    do {
      guard let id = try await model.api.post("event", ["action": "create", "title": name])["id"] as? String else { throw Trouble("Máy chủ trả lời lạ.") }
      dismiss()
      await done(id, name)
    } catch { self.error = Api.why(error) }
  }
}
