import SwiftUI

struct EventsView: View {
  @Environment(Model.self) private var model
  @State private var events: [Event] = []
  @State private var say = "Đang tải…"
  @State private var creating = false
  @State private var title = ""
  @State private var login = false

  var body: some View {
    Page {
      Text("Sự kiện").font(.title.bold())
      Text("Chọn sự kiện để đưa ảnh vào.").foregroundStyle(Look.soft)
      Button("Tạo sự kiện mới") {
        title = ""
        creating = true
      }.buttonStyle(Big(main: true))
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
            Image(systemName: e.id == model.event?.id ? "checkmark" : "chevron.right").foregroundStyle(e.id == model.event?.id ? Look.accent : Look.soft)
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
    .alert("Tạo sự kiện mới", isPresented: $creating) {
      TextField("Ví dụ: Cưới Lan & Minh 26/12", text: $title)
      Button("Huỷ", role: .cancel) {}
      Button("Tạo") { Task { await create() } }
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
      model.know(owner: owner)
      events = (j["events"] as? [Api.Json] ?? []).compactMap(Event.init).filter(\.up)
      say = events.isEmpty ? "Chưa có sự kiện nào. Bấm Tạo sự kiện mới." : ""
    } catch is CancellationError {
    } catch let x as URLError where x.code == .cancelled {
    } catch {
      if (error as? Refused)?.status == 401 { model.expired() }
      say = Api.why(error)
      // Mất mạng vẫn chụp được vào sự kiện mở gần nhất.
      if events.isEmpty, let e = model.event { events = [e] }
    }
  }

  private func create() async {
    let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
    if name.isEmpty { return model.say("Hãy đặt tên sự kiện.") }
    do {
      guard let id = try await model.api.post("event", ["action": "create", "title": name])["id"] as? String else { throw Trouble("Máy chủ trả lời lạ.") }
      await load()
      if let e = events.first(where: { $0.id == id }) ?? Event(["id": id, "title": name]) { choose(e) }
    } catch { model.say(Api.why(error)) }
  }
}
