import SwiftUI

struct AlbumView: View {
  private struct Item: Identifiable {
    let id: String
    let name: String
    let pic: String
  }

  @Environment(Model.self) private var model
  @State private var items: [Item] = []
  @State private var total = 0
  @State private var say = "Đang tải…"
  @State private var loading = false
  /// Ảnh đang chọn để xoá, nil khi không ở chế độ chọn.
  @State private var chosen: Set<String>?
  @State private var asking = false
  @State private var code: Code?
  @State private var doomed: String?
  @State private var bin = false
  @State private var faces = false

  var body: some View {
    Page(wide: true) {
      if let e = model.event {
        Text(e.title).font(.title2.bold())
        Text(chosen != nil ? "Bấm vào từng ảnh muốn xoá." : say).font(.subheadline).foregroundStyle(Look.soft)
        VStack(spacing: 10) {
          HStack(spacing: 10) {
            if model.link(e).contains("/e/") { Button("Mã QR sự kiện") { code = .event(e, model) }.buttonStyle(Big()) }
            Button("Tìm theo khuôn mặt") { faces = true }.buttonStyle(Big())
          }
          HStack(spacing: 10) {
            Button("Chọn ảnh để xoá") { if chosen == nil { chosen = [] } }.buttonStyle(Big()).disabled(items.isEmpty)
            // Máy chủ chỉ cho tài khoản chính xem Thùng rác.
            if model.owner { Button("Thùng rác") { bin = true }.buttonStyle(Big()) }
          }
        }.frame(maxWidth: 640)
        Tiles {
          ForEach(items) { i in
            let path = "/a/\(i.id)/\(i.pic)"
            Button { tap(e, i, path) } label: { WebTile(key: path, on: chosen?.contains(i.id) ?? false) { try await model.api.picture(path) } }
              .buttonStyle(.plain)
              .accessibilityLabel(i.name)
              .accessibilityAddTraits(chosen?.contains(i.id) == true ? .isSelected : [])
              .contextMenu {
                Button("Xoá ảnh", systemImage: "trash", role: .destructive) { doomed = i.id }
                Button("Chọn nhiều ảnh", systemImage: "checkmark.circle") { chosen = [i.id] }
              }
              .onAppear { if i.id == items.last?.id && items.count < total { Task { await load(e) } } }
          }
        }
      } else { NoEvent() }
    }
    .toolbar(.hidden, for: .navigationBar)
    .refreshable { await reload() }
    .safeAreaInset(edge: .bottom) { if let c = chosen { bar(c) } }
    .task(id: model.event?.id) { await reload() }
    .onChange(of: model.sent) { if chosen == nil { Task { await reload() } } }
    .fullScreenCover(item: $code) { CodeView(code: $0) }
    .navigationDestination(isPresented: $bin) { TrashView() }
    .sheet(isPresented: $faces) { if let e = model.event { FacesView(event: e) } }
    .alert("Xoá \(chosen?.count ?? 0) ảnh?", isPresented: $asking) {
      Button("Huỷ", role: .cancel) {}
      Button("Xoá", role: .destructive) { Task { await drop(chosen ?? []) } }
    } message: { Text(Model.trashNote) }
    .alert("Xoá ảnh này?", isPresented: Binding { doomed != nil } set: { if !$0 { doomed = nil } }, presenting: doomed) { x in
      Button("Huỷ", role: .cancel) {}
      Button("Xoá", role: .destructive) { Task { await drop([x]) } }
    } message: { _ in Text(Model.trashNote) }
  }

  /// Thanh Huỷ và Xoá nằm cố định phía trên các tab, để cuộn tới đâu cũng bấm được.
  private func bar(_ c: Set<String>) -> some View {
    HStack(spacing: 10) {
      Button("Huỷ") { chosen = nil }.buttonStyle(Big()).frame(maxWidth: 160)
      Button(c.isEmpty ? "Chưa chọn ảnh" : "Xoá \(c.count) ảnh") { asking = true }.buttonStyle(Big(main: true)).disabled(c.isEmpty)
    }
    .frame(maxWidth: 640).padding(.horizontal, 20).padding(.vertical, 10).frame(maxWidth: .infinity).background(Look.back)
  }

  private func tap(_ e: Event, _ i: Item, _ path: String) {
    if let c = chosen {
      chosen = c.symmetricDifference([i.id])
      return
    }
    Task {
      let image = await Thumbs.get(path) { try await model.api.picture(path) }
      guard let l = model.link(e, photo: i.id) else { return }
      code = Code(title: e.title, how: "Quét mã để tải ảnh này", link: l, image: image) { doomed = i.id }
    }
  }

  private func reload() async {
    guard let e = model.event else { return }
    if loading { return }
    await load(e, fresh: true)
  }

  private func load(_ e: Event, fresh: Bool = false) async {
    if loading { return }
    loading = true
    defer { loading = false }
    do {
      // Ảnh mới lên trong lúc xem đẩy ảnh cũ lùi lại: hỏi theo số ảnh đang có rồi bỏ ảnh trùng.
      let j = try await model.api.post("shots", ["event": e.id, "skip": fresh ? 0 : items.count])
      if e.id != model.event?.id { return }
      let new = (j["items"] as? [Api.Json] ?? []).compactMap { x -> Item? in
        guard let id = x["id"] as? String, let pic = x["pic"] as? String else { return nil }
        return Item(id: id, name: x["name"] as? String ?? "Ảnh", pic: pic)
      }
      let known = Set(fresh ? [] : items.map(\.id))
      items = (fresh ? [] : items) + new.filter { !known.contains($0.id) }
      total = new.isEmpty ? items.count : j["total"] as? Int ?? items.count
      say = total == 0 ? "Chưa có ảnh nào." : "\(total) ảnh. Bấm vào ảnh để hiện mã QR hoặc xoá."
    } catch is CancellationError {
    } catch let x as URLError where x.code == .cancelled {
    } catch {
      if (error as? Refused)?.status == 401 { model.expired() }
      say = Api.why(error)
    }
  }

  private func drop(_ ids: Set<String>) async {
    guard !ids.isEmpty, await model.trash(ids) else { return }
    items.removeAll { ids.contains($0.id) }
    total -= ids.count
    chosen = nil
    model.say("Đã xoá \(ids.count) ảnh.")
    await reload()
  }
}

struct TrashView: View {
  @Environment(Model.self) private var model
  @State private var ids: [String] = []
  @State private var say = "Đang tải…"
  @State private var one: String?

  var body: some View {
    Page(wide: true) {
      Text(say).font(.subheadline).foregroundStyle(Look.soft)
      if ids.count > 1 { Button("Lấy lại tất cả") { Task { await restore(ids) } }.buttonStyle(Big(main: true)).frame(maxWidth: 640) }
      Tiles {
        ForEach(ids, id: \.self) { id in
          Button { one = id } label: { WebTile(key: "bo/" + id) { try await model.api.trashPicture(id) } }.buttonStyle(.plain).accessibilityLabel("Ảnh đã xoá")
        }
      }
    }
    .navigationTitle("Thùng rác")
    .navigationBarTitleDisplayMode(.inline)
    .task { await load() }
    .alert("Lấy lại ảnh này?", isPresented: Binding { one != nil } set: { if !$0 { one = nil } }, presenting: one) { x in
      Button("Huỷ", role: .cancel) {}
      Button("Lấy lại") { Task { await restore([x]) } }
    }
  }

  private func load() async {
    do {
      let j = try await model.api.get("trash")
      ids = (j["items"] as? [Api.Json] ?? []).filter { $0["event"] as? String == model.event?.id }.compactMap { $0["id"] as? String }
      say = ids.isEmpty ? "Không có ảnh nào đã xoá." : "\(ids.count) ảnh đã xoá. Bấm vào ảnh để lấy lại."
    } catch { say = Api.why(error) }
  }

  private func restore(_ x: [String]) async {
    do {
      let j = try await model.api.post("restore", ["ids": x])
      model.say("Đã lấy lại \(j["count"] as? Int ?? x.count) ảnh.")
      await load()
    } catch { model.say(Api.why(error)) }
  }
}

/// Dữ liệu khuôn mặt là dữ liệu nhạy cảm: phải xác nhận khách đã đồng ý thì mới bật được, như trên trang ảnh.
struct FacesView: View {
  let event: Event
  @Environment(Model.self) private var model
  @Environment(\.dismiss) private var dismiss
  @State private var on: Bool?
  @State private var text = "Đang tải…"
  @State private var agreed = false
  @State private var asking = false
  @State private var busy = false
  @State private var code: Code?

  var body: some View {
    Page {
      Text(on == true ? "Tìm ảnh theo khuôn mặt đang bật" : "Tìm ảnh theo khuôn mặt").font(.title2.bold()).padding(.top, 8)
      Text(text).foregroundStyle(Look.soft)
      if on == true {
        Button("Mã QR tìm ảnh") { code = Code(title: event.title, how: "Quét mã, gửi selfie để tìm ảnh của bạn", link: model.link(event) + "#mat") }.buttonStyle(Big(main: true))
        if model.owner { Button("Tắt và xoá dữ liệu") { asking = true }.buttonStyle(Big(color: Look.bad)).disabled(busy) }
      } else if on == false && model.owner {
        Toggle("Khách trong ảnh đã được báo và đồng ý, trẻ em thì cha mẹ đồng ý.", isOn: $agreed)
        Button("Bật và quét ảnh") { Task { await turn(true) } }.buttonStyle(Big(main: true)).disabled(!agreed || busy)
      }
      Button("Đóng") { dismiss() }.buttonStyle(Big())
    }
    .task { await load() }
    .fullScreenCover(item: $code) { CodeView(code: $0) }
    .alert("Tắt tìm theo khuôn mặt?", isPresented: $asking) {
      Button("Huỷ", role: .cancel) {}
      Button("Tắt và xoá dữ liệu", role: .destructive) { Task { await turn(false) } }
    } message: { Text("Dữ liệu khuôn mặt của sự kiện này sẽ bị xoá ngay. Ảnh vẫn còn nguyên.") }
  }

  private func load() async {
    do {
      // Bỏ qua mọi ảnh, chỉ lấy trạng thái.
      let f = try await model.api.post("shots", ["event": event.id, "skip": 1_000_000_000])["faces"] as? Api.Json ?? [:]
      let now = f["on"] as? Bool ?? false
      if now {
        let done = f["done"] as? Int ?? 0, total = f["total"] as? Int ?? 0
        let d = DateFormatter()
        d.dateFormat = "dd/MM/yyyy"
        let until = d.string(from: Date(timeIntervalSince1970: (f["until"] as? Double ?? 0) / 1000))
        text = (done < total ? "Đã quét \(done)/\(total) ảnh, tự chạy tiếp." : "Đã quét xong \(total) ảnh. Có ảnh mới thì tự quét thêm.")
          + " Khách quét mã, gửi một ảnh selfie là thấy các ảnh có mặt mình.\n\nDữ liệu khuôn mặt tự xoá ngày \(until)."
        if model.owner, let t = f["trouble"] as? String, !t.isEmpty { text += "\n\n" + t }
      } else if model.owner {
        text = "Máy chủ sẽ quét khuôn mặt của mọi người trong ảnh của sự kiện này. Đây là dữ liệu cá nhân nhạy cảm, pháp luật yêu cầu người trong ảnh phải được báo và đồng ý.\n\nẢnh được quét ngay trên NAS, không gửi ra ngoài. Dữ liệu khuôn mặt mất khi bạn xoá ảnh, tắt phần này, hoặc sau 30 ngày."
      } else { text = "Phần này đang tắt. Chỉ tài khoản chính bật được." }
      on = now
    } catch { text = Api.why(error) }
  }

  private func turn(_ to: Bool) async {
    busy = true
    defer { busy = false }
    do {
      _ = try await model.api.post("faces", ["event": event.id, "on": to, "agreed": to])
      agreed = false
      await load()
    } catch { text = Api.why(error) }
  }
}
