import SwiftUI

struct EventsView: View {
  @Environment(Model.self) private var model
  @State private var events: [Event] = []
  /// Sự kiện do booth tạo: máy chủ không nhận ảnh tải lên đây nên chỉ để xem.
  @State private var booths: [Event] = []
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
        Button { choose(e) } label: { row(e, "\(e.count) ảnh", on: e.id == model.event?.id) }.buttonStyle(Big())
      }
      if model.waitingAll > 0 { Text("\(model.waitingAll) ảnh đang chờ lên web.").foregroundStyle(Look.soft) }
      if !booths.isEmpty {
        Text("Sự kiện từ booth").font(.title2.bold()).padding(.top, 12).accessibilityAddTraits(.isHeader)
        Text("Chỉ xem ảnh và lấy mã QR, không đưa thêm ảnh vào được.").foregroundStyle(Look.soft)
        ForEach(booths) { e in
          NavigationLink { BoothView(event: e) } label: { row(e, "\(e.count) lượt chụp", on: false) }.buttonStyle(Big())
        }
      }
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

  private func row(_ e: Event, _ count: String, on: Bool) -> some View {
    HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text(e.title).font(.body.weight(.semibold)).multilineTextAlignment(.leading)
        Text(count).font(.subheadline).foregroundStyle(Look.soft)
      }
      Spacer()
      Image(systemName: on ? "checkmark" : "chevron.right").foregroundStyle(on ? Look.accent : Look.soft).accessibilityHidden(true)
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
        booths = []
        say = "Tài khoản khách chỉ xem được ảnh. Hãy đăng xuất rồi vào bằng tài khoản chính hoặc nhân viên."
        return
      }
      model.know(owner: owner, limited: j["limited"] as? Bool ?? false)
      let all = (j["events"] as? [Api.Json] ?? []).compactMap(Event.init)
      events = all.filter(\.up)
      booths = all.filter { !$0.up }
      say = !events.isEmpty ? "" : model.limited ? "Bạn chưa được giao sự kiện nào." : booths.isEmpty ? "Chưa có sự kiện nào. Bấm Tạo sự kiện mới." : "Chưa có sự kiện nào để đưa ảnh vào. Bấm Tạo sự kiện mới."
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

/// Ảnh của một sự kiện booth, chỉ xem.
private struct BoothView: View {
  private struct Shot: Identifiable {
    let id: String
    let path: String
  }

  let event: Event
  @Environment(Model.self) private var model
  @State private var shots: [Shot] = []
  @State private var total = 0
  @State private var say = "Đang tải…"
  @State private var loading = false
  @State private var code: Code?

  var body: some View {
    Page(wide: true) {
      Text(say).font(.subheadline).foregroundStyle(Look.soft)
      if model.link(event).contains("/e/") { Button("Mã QR sự kiện") { code = .event(event, model) }.buttonStyle(Big()) }
      Tiles {
        ForEach(shots) { s in
          Button { show(s) } label: { WebTile(key: s.path) { try await model.api.picture(s.path) } }
            .buttonStyle(.plain)
            .accessibilityLabel("Ảnh booth")
            .onAppear { if s.id == shots.last?.id && shots.count < total { Task { await load() } } }
        }
      }
    }
    .navigationTitle(event.title)
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load(fresh: true) }
    .task { if shots.isEmpty { await load(fresh: true) } }
    .fullScreenCover(item: $code) { CodeView(code: $0) }
  }

  private func show(_ s: Shot) {
    Task {
      let image = await Thumbs.get(s.path) { try await model.api.picture(s.path) }
      guard let l = model.link(event, photo: s.id) else { return }
      code = Code(title: event.title, how: "Quét mã để tải ảnh này", link: l, image: image)
    }
  }

  private func load(fresh: Bool = false) async {
    if loading { return }
    loading = true
    defer { loading = false }
    do {
      let j = try await model.api.post("shots", ["event": event.id, "skip": fresh ? 0 : shots.count])
      let new = (j["items"] as? [Api.Json] ?? []).compactMap { x -> Shot? in
        guard let id = x["id"] as? String, let pic = x["pic"] as? String else { return nil }
        return Shot(id: id, path: "/a/\(id)/\(pic)")
      }
      // Booth chụp thêm trong lúc xem đẩy lượt cũ lùi lại: bỏ lượt trùng.
      let known = Set(fresh ? [] : shots.map(\.id))
      shots = (fresh ? [] : shots) + new.filter { !known.contains($0.id) }
      total = new.isEmpty ? shots.count : j["total"] as? Int ?? shots.count
      say = total == 0 ? "Chưa có lượt chụp nào." : "\(total) lượt chụp. Bấm vào ảnh để hiện mã QR."
    } catch is CancellationError {
    } catch let x as URLError where x.code == .cancelled {
    } catch {
      if (error as? Refused)?.status == 401 { model.expired() }
      say = Api.why(error)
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
