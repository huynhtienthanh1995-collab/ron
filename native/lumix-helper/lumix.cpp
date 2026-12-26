#include "lumix.h"

#include <algorithm>
#include <cstdio>
#include <stdexcept>
#include <thread>

namespace {

using Clock = std::chrono::steady_clock;

enum : uint16_t {
  GetStorageIDs = 0x1004,
  GetObjectHandles = 0x1007,
  GetObjectInfo = 0x1008,
  GetObject = 0x1009,
  GetPartialObject = 0x101B,
  OpenTether = 0x9102,
  CloseTether = 0x9103,
  ListProperty = 0x9108,
  GetProperty = 0x9402,
  SetProperty = 0x9403,
  Release = 0x9404,
  GetSetup = 0x940A,
  SetSetup = 0x940B,
  LiveControl = 0x9412,
  GetLiveConfig = 0x9414,
  SetLiveConfig = 0x9415,
  GetLiveImage = 0x9706,
};
enum : uint16_t { Ok = 0x2001, Refused = 0x2002, NotSupported = 0x2005, Busy = 0x2019 };
enum : uint16_t { EvAdded = 0xC108, EvAddedInRam = 0xC109 };
constexpr uint16_t kJpeg = 0x3801, kFolder = 0x3001;
constexpr uint32_t kShutter = 0x03000011;
constexpr uint32_t kLiveStart = 0x0D000010, kLiveStop = 0x0D000011;
constexpr uint32_t kLiveCurrent = 0x0D800011, kLiveList = 0x0D800012;
constexpr uint32_t kTargetGroup = 0x08000090, kTarget = 0x08000091;
enum : uint16_t { ToCard = 0, ToPc = 1, ToBoth = 2 };
constexpr uint32_t kTetherSession = 0x00010001;
/**
 * Ảnh gửi cho máy tính nằm trong bộ nhớ của máy ảnh, luôn dưới số này, xếp thành hàng đợi: tải xong file đầu (kể cả RAW)
 * thì file sau mới hiện ra. Hàng đợi chỉ có ảnh khi nơi lưu là máy tính hoặc máy tính + thẻ.
 */
constexpr uint32_t kQueue = 0x12345678;

uint16_t u16(const std::vector<uint8_t>& d, size_t p) { return p + 2 <= d.size() ? static_cast<uint16_t>(d[p] | d[p + 1] << 8) : 0; }
uint32_t u32(const std::vector<uint8_t>& d, size_t p) { return p + 4 <= d.size() ? u16(d, p) | static_cast<uint32_t>(u16(d, p + 2)) << 16 : 0; }
void put(std::vector<uint8_t>& d, uint32_t v, int bytes) {
  for (int i = 0; i < bytes; ++i) d.push_back(static_cast<uint8_t>(v >> (8 * i)));
}

std::string hex(uint32_t v) {
  char b[16];
  std::snprintf(b, sizeof b, "0x%04X", static_cast<unsigned>(v));
  return b;
}

/** Vài byte đầu của gói dữ liệu, ghi vào nhật ký để đối chiếu khi gặp đời máy mới. */
std::string dump(const std::vector<uint8_t>& d, size_t max = 160) {
  std::string s = std::to_string(d.size()) + " byte:";
  char b[4];
  for (size_t i = 0; i < d.size() && i < max; ++i) {
    std::snprintf(b, sizeof b, " %02x", d[i]);
    s += b;
  }
  return s;
}

/** Gói thiết lập của Panasonic: mã, số byte, giá trị. */
std::vector<uint8_t> packet(uint32_t code, uint32_t value, int bytes) {
  std::vector<uint8_t> d;
  put(d, code, 4);
  put(d, static_cast<uint32_t>(bytes), 4);
  put(d, value, bytes);
  return d;
}

/** Tìm giá trị của `code` trong chuỗi các gói nối nhau. */
bool findValue(const std::vector<uint8_t>& d, uint32_t code, int bytes, uint32_t& value) {
  for (size_t p = 0; p + 8 <= d.size();) {
    const uint32_t len = u32(d, p + 4);
    if (len > d.size() - p - 8) return false;
    if (u32(d, p) == code && len >= static_cast<uint32_t>(bytes)) {
      value = bytes == 2 ? u16(d, p + 8) : u32(d, p + 8);
      return true;
    }
    p += 8 + len;
  }
  return false;
}

struct Prop {
  const char* key;
  uint32_t group;  // mã để hỏi danh sách giá trị
  uint32_t param;  // mã để đọc và đổi giá trị
  int bytes;
};
const Prop kProps[] = {
    {"iso", 0x02000020, 0x02000021, 4}, {"av", 0x02000040, 0x02000041, 2},     {"tv", 0x02000030, 0x02000031, 4},
    {"ev", 0x02000060, 0x02000061, 2},  {"wb", 0x02000051, 0x02000051, 2},     {"kelvin", 0x02000052, 0x02000052, 2},
};

/** Danh sách giá trị máy cho chọn. Vị trí các ô theo libgphoto2 (ptp_panasonic_getdevicepropertydesc). */
std::vector<uint32_t> optionsOf(const std::vector<uint8_t>& d, int bytes, uint32_t& current) {
  const uint64_t base = uint64_t{u32(d, 4)} * 4 + 8;
  if (base + bytes + 4 > d.size()) return {};
  const auto at = [&](size_t p) { return bytes == 2 ? u16(d, p) : u32(d, p); };
  current = at(base);
  const uint64_t count = u32(d, base + bytes);
  const uint64_t first = base + bytes + 4;
  if (count > 1000 || first + count * bytes > d.size()) return {};
  std::vector<uint32_t> out;
  for (uint64_t i = 0; i < count; ++i) out.push_back(at(first + i * bytes));
  return out;
}

const char* kNoTether = "Máy Lumix chưa ở chế độ điều khiển từ máy tính. Trên máy ảnh chọn USB là PC(Tether), rồi rút cáp cắm lại";

}  // namespace

Lumix::Lumix(PtpLink& link, Log log, LumixTiming timing) : link_(link), log_(std::move(log)), t_(timing) {}

PtpReply Lumix::retryBusy(const std::function<PtpReply()>& call) {
  const auto end = Clock::now() + t_.busy;
  PtpReply r = call();
  while (r.code == Busy && Clock::now() < end) {
    std::this_thread::sleep_for(t_.step);
    r = call();
  }
  return r;
}

bool Lumix::setTarget(uint16_t target) {
  const auto r = retryBusy([&] { return link_.write(SetSetup, {0}, packet(kTarget, target, 2)); });
  const auto now = link_.read(GetSetup, {kTargetGroup});
  uint32_t v = target;
  const bool read = now.ok() && findValue(now.data, kTarget, 2, v);
  note("đặt nơi lưu ảnh " + std::to_string(target) + ": " + hex(r.code) + ", máy báo " + (read ? std::to_string(v) : hex(now.code)));
  if (read) target_ = static_cast<int>(v);
  else if (r.ok()) target_ = target;
  return target_ == target;
}

std::string Lumix::connect() {
  disconnect();
  const std::string model = link_.open();
  note("máy " + model);
  seen_.clear();
  known_ = false;
  liveErrors_ = 0;
  sizePicked_ = false;

  const auto open = link_.run(OpenTether, {kTetherSession});  // LUMIX Tether gửi lệnh này; máy không nhận thì vẫn chạy
  session_ = open.ok();
  note("mở phiên " + hex(open.code));

  // Lệnh riêng của Panasonic chỉ chạy khi máy ở PC(Tether): dùng luôn để kiểm tra chế độ USB.
  const auto cur = retryBusy([&] { return link_.read(GetSetup, {kTargetGroup}); });
  note("nơi lưu ảnh " + hex(cur.code) + " " + dump(cur.data));
  if (cur.code == NotSupported) {
    link_.close();
    throw std::runtime_error(kNoTether);
  }

  uint32_t before = 0;
  if (findValue(cur.data, kTarget, 2, before)) target_ = static_cast<int>(before);

  // Có thẻ nhớ thì lưu cả hai nơi (ảnh còn trên thẻ làm bản dự phòng); không có thẻ thì chỉ gửi về máy tính.
  const auto st = link_.read(GetStorageIDs, {});
  bool card = !st.ok();
  for (uint32_t i = 0; i < u32(st.data, 0) && 8 + uint64_t{i} * 4 <= st.data.size(); ++i) card |= (u32(st.data, 4 + i * 4) & 0xFFFF) != 0;
  note("thẻ nhớ " + hex(st.code) + " " + dump(st.data));
  const int old = target_;
  if (target_ != (card ? ToBoth : ToPc)) {
    if (!(card && setTarget(ToBoth))) setTarget(ToPc);
    if (old >= 0 && target_ != old) oldTarget_ = old;
  }
  drain();

  known_ = handles(seen_);
  note("ảnh có sẵn " + (known_ ? std::to_string(seen_.size()) : std::string("không đọc được")));
  return model;
}

void Lumix::disconnect() {
  if (link_.ready()) {
    try {
      stopLiveView();
      if (oldTarget_ >= 0) setTarget(static_cast<uint16_t>(oldTarget_));
      if (session_) link_.run(CloseTether, {kTetherSession});
    } catch (const std::exception& e) {
      note(std::string("ngắt kết nối: ") + e.what());  // cáp đã rút
    }
  }
  oldTarget_ = target_ = -1;
  session_ = queueWorks_ = false;
  tidyUntil_ = {};
  live_ = false;
  link_.close();
}

bool Lumix::handles(std::set<uint32_t>& out) {
  const auto r = link_.read(GetObjectHandles, {0xFFFFFFFF, 0, 0});
  if (!r.ok() || r.data.size() < 4) return false;
  const uint32_t n = u32(r.data, 0);
  for (uint32_t i = 0; i < n && 8 + uint64_t{i} * 4 <= r.data.size(); ++i) out.insert(u32(r.data, 4 + i * 4));
  return true;
}

// ---------- Xem trước ----------

/** Chọn cỡ hình xem trước lớn nhất máy có. Không đổi được thì dùng cỡ đang đặt. */
void Lumix::pickLiveSize() {
  if (sizePicked_) return;
  sizePicked_ = true;
  const auto r = link_.read(GetLiveConfig, {kLiveList});
  note("cỡ xem trước " + hex(r.code) + " " + dump(r.data));
  // Sau 8 byte đầu: số lượng, cỡ mỗi mục (8), rồi các mục cao, rộng, x, tần số.
  if (!r.ok() || u16(r.data, 10) != 8) return;
  size_t best = 0;
  uint32_t area = 0;
  for (size_t i = 0; i < u16(r.data, 8) && 12 + (i + 1) * 8 <= r.data.size(); ++i) {
    const size_t p = 12 + i * 8;
    const uint32_t a = uint32_t{u16(r.data, p)} * u16(r.data, p + 2);
    if (a > area) area = a, best = p;
  }
  if (!best) return;
  std::vector<uint8_t> d;
  put(d, kLiveCurrent, 4);
  put(d, 8, 4);
  d.insert(d.end(), r.data.begin() + best, r.data.begin() + best + 8);
  const auto s = link_.write(SetLiveConfig, {kLiveCurrent}, d);
  note("chọn " + std::to_string(u16(r.data, best + 2)) + "x" + std::to_string(u16(r.data, best)) + " " + hex(s.code));
}

void Lumix::startLiveView() {
  pickLiveSize();
  const auto r = retryBusy([&] { return link_.run(LiveControl, {kLiveStart}); });
  note("bật xem trước " + hex(r.code));
  if (r.code == NotSupported) throw std::runtime_error(kNoTether);
  live_ = r.ok();
  liveErrors_ = 0;
}

void Lumix::stopLiveView() {
  if (!live_) return;
  live_ = false;
  note("tắt xem trước " + hex(link_.run(LiveControl, {kLiveStop}).code));
}

std::vector<uint8_t> Lumix::liveView() {
  if (!live_) {
    startLiveView();
    if (!live_) return {};
  }
  // File RAW của tấm vừa chụp còn trong hàng đợi: tải bỏ đi giữa lúc xem trước, để tấm sau không phải chờ.
  if (const auto now = Clock::now(); now < tidyUntil_ && now >= tidyAt_) {
    tidyAt_ = now + t_.step * 5;
    if (drain()) tidyUntil_ = {};
  }
  const auto r = link_.read(GetLiveImage, {});
  if (r.code == Busy) return {};
  // Trước ảnh JPEG có một đoạn thông tin (khung lấy nét, mức sáng).
  static const uint8_t soi[] = {0xFF, 0xD8, 0xFF}, eoi[] = {0xFF, 0xD9};
  const auto a = std::search(r.data.begin(), r.data.end(), std::begin(soi), std::end(soi));
  const auto b = std::find_end(a, r.data.end(), std::begin(eoi), std::end(eoi));
  if (!r.ok() || a == r.data.end() || b == r.data.end()) {
    if (++liveErrors_ == 1) note("khung xem trước lỗi " + hex(r.code) + " " + dump(r.data, 32));
    // Máy tự tắt xem trước (sau khi chụp, đổi chế độ): bật lại ở lần gọi sau.
    if (liveErrors_ >= 10) live_ = false;
    return {};
  }
  liveErrors_ = 0;
  return std::vector<uint8_t>(a, b + 2);
}

// ---------- Chụp ----------

PtpReply Lumix::fire() {
  const auto press = [&](const char* when) {
    auto r = retryBusy([&] { return link_.run(Release, {kShutter}); });
    note(std::string("bấm chụp") + when + " " + hex(r.code));
    return r;
  };
  auto r = press("");
  if (r.code == Refused) {  // máy từ chối trong chốc lát, thường là ngay sau khi lấy nét
    std::this_thread::sleep_for(t_.step * 10);
    r = press(" lại");
  }
  if (!r.ok() && live_) {
    stopLiveView();
    r = press(" sau khi tắt xem trước");
  }
  fired_ = r.code;
  return r;
}

Lumix::Info Lumix::info(uint32_t handle) {
  const auto r = link_.read(GetObjectInfo, {handle});
  if (!r.ok() || r.data.size() < 12) return {r.code, 0, 0};
  return {r.code, u16(r.data, 4), u32(r.data, 8)};
}

/** Tải bỏ các file còn lại trong hàng đợi, vì chúng chặn ảnh của lần chụp sau. */
bool Lumix::drain() {
  bool any = false;
  for (int i = 0; i < 8; ++i) {
    const auto f = info(kQueue);
    if (f.code != Ok) break;
    const auto r = link_.read(GetObject, {kQueue});
    note("dọn file cũ loại " + hex(f.format) + " " + hex(r.code) + ", " + std::to_string(r.data.size()) + " byte");
    if (!r.ok()) break;
    any = true;
  }
  return any;
}

std::string Lumix::diag() const { return " [chụp " + hex(fired_) + ", lưu " + std::to_string(target_) + (events_.empty() ? "" : "," + events_) + "]"; }

std::vector<uint8_t> Lumix::capture() {
  tidyUntil_ = {};
  events_.clear();
  note("--- chụp");
  drain();
  while (link_.event(std::chrono::milliseconds(0))) {
  }
  const auto r = fire();
  if (r.code == NotSupported) throw std::runtime_error(kNoTether);
  if (!r.ok()) throw std::runtime_error("Máy Lumix không nhận lệnh chụp. Tắt menu hoặc màn xem lại ảnh trên máy, không để chế độ quay phim, rồi thử lại" + diag());
  auto jpeg = waitShot();
  tidyAt_ = Clock::now() + t_.step * 5;
  tidyUntil_ = Clock::now() + t_.tidy;
  return jpeg;
}

std::vector<uint8_t> Lumix::waitShot() {
  const auto start = Clock::now();
  auto end = start + t_.shot;
  auto scanAt = start + t_.scanAfter;
  bool raw = false;
  std::set<uint32_t> cards;  // ảnh mới trên thẻ mà máy báo
  const auto sawRaw = [&] {
    if (!raw) end = std::min(end, Clock::now() + t_.afterRaw);
    raw = true;
  };

  // Ảnh trên thẻ, dùng khi hàng đợi không có gì. Ảnh trên thẻ không bao giờ bị xoá.
  const auto fromCard = [&](uint32_t handle) -> std::vector<uint8_t> {
    if (seen_.count(handle)) return {};
    const auto f = info(handle);
    note("file trên thẻ " + hex(handle) + " " + hex(f.code) + " loại " + hex(f.format) + ", " + std::to_string(f.size) + " byte");
    if (f.code != Ok) return {};  // lần dò sau thử lại
    seen_.insert(handle);
    if (f.format == kJpeg) return download(handle, f.size);
    if (f.format != kFolder) sawRaw();
    return {};
  };

  uint16_t lastPeek = 0;
  while (Clock::now() < end) {
    const auto f = info(kQueue);
    if (f.code != lastPeek) note("hàng đợi " + hex(f.code) + " loại " + hex(f.format) + ", " + std::to_string(f.size) + " byte");
    lastPeek = f.code;
    if (f.code == Ok) {
      queueWorks_ = true;
      auto file = download(kQueue, f.size);  // phải tải cả RAW thì JPEG phía sau mới hiện ra
      if (f.format == kJpeg) return file;
      sawRaw();
      lastPeek = 0;
      continue;
    }
    if (const auto e = link_.event(t_.step)) {
      note("sự kiện " + hex(e->code) + " " + hex(e->param));
      if (events_.size() < 60 && events_.find(hex(e->code)) == std::string::npos) events_ += " " + hex(e->code);
      if ((e->code == EvAdded || e->code == EvAddedInRam) && e->param != kQueue) cards.insert(e->param);
    }
    if (queueWorks_) continue;
    // Nơi lưu là thẻ thì ảnh không vào hàng đợi, nên không cần chờ thêm.
    if (Clock::now() < (target_ == ToCard && !cards.empty() ? start : scanAt)) continue;
    scanAt = Clock::now() + t_.step * 10;
    std::set<uint32_t> now = cards;
    if (known_ && !handles(now)) note("không đọc được danh sách ảnh");
    for (auto it = now.rbegin(); it != now.rend(); ++it) {
      auto jpeg = fromCard(*it);
      if (!jpeg.empty()) return jpeg;
    }
  }
  if (raw) throw std::runtime_error("Máy Lumix chỉ gửi ảnh RAW. Đặt chất lượng ảnh trên máy là JPEG hoặc RAW+JPEG" + diag());
  throw std::runtime_error("Máy Lumix không chụp được, thường do không lấy được nét. Chuyển sang AF-C hoặc MF, tăng ánh sáng rồi thử lại" + diag());
}

std::vector<uint8_t> Lumix::download(uint32_t handle, uint32_t size) {
  auto r = retryBusy([&] { return link_.read(GetObject, {handle}); });
  note("tải file " + hex(r.code) + ", " + std::to_string(r.data.size()) + "/" + std::to_string(size) + " byte");
  if (r.ok() && !r.data.empty() && r.data.size() >= size) return std::move(r.data);
  // Không tải được cả file thì tải từng khúc 1 MB.
  std::vector<uint8_t> all;
  while (all.size() < size) {
    const auto at = static_cast<uint32_t>(all.size());
    const auto part = link_.read(GetPartialObject, {handle, at, std::min<uint32_t>(1u << 20, size - at)});
    if (!part.ok() || part.data.empty()) {
      note("tải từng khúc " + hex(part.code) + " dừng ở " + std::to_string(at));
      break;
    }
    all.insert(all.end(), part.data.begin(), part.data.end());
  }
  if (all.empty() || all.size() < size) throw std::runtime_error("Không tải được ảnh từ máy Lumix " + hex(r.code) + diag());
  return all;
}

// ---------- Thông số chụp ----------

std::string Lumix::props() {
  std::string j;
  for (const auto& p : kProps) {
    const auto list = link_.read(ListProperty, {p.group, 0, 0});
    const auto cur = link_.read(GetProperty, {p.param});
    note(std::string(p.key) + " " + hex(cur.code) + " " + dump(cur.data, 32) + " | " + hex(list.code) + " " + dump(list.data));
    uint32_t value = 0;
    std::vector<uint32_t> options;
    if (list.ok()) options = optionsOf(list.data, p.bytes, value);
    const bool fromList = !options.empty();
    if (!(cur.ok() && findValue(cur.data, p.param, p.bytes, value)) && !fromList) continue;
    if (!j.empty()) j += ",";
    j += "{\"key\":\"" + std::string(p.key) + "\",\"value\":" + std::to_string(value) + ",\"writable\":" + (fromList ? "true" : "false") + ",\"options\":[";
    for (size_t i = 0; i < options.size(); ++i) j += (i ? "," : "") + std::to_string(options[i]);
    j += "]}";
  }
  return "\"props\":[" + j + "]";
}

void Lumix::setProp(const std::string& key, long long value) {
  const auto p = std::find_if(std::begin(kProps), std::end(kProps), [&](const Prop& x) { return key == x.key; });
  if (p == std::end(kProps)) throw std::runtime_error("Máy Lumix không có thông số " + key);
  const auto r = retryBusy([&] { return link_.write(SetProperty, {p->param}, packet(p->param, static_cast<uint32_t>(value), p->bytes)); });
  note("đổi " + key + " = " + std::to_string(value) + " " + hex(r.code));
  if (!r.ok()) throw std::runtime_error("Máy Lumix không cho đổi thông số này " + hex(r.code) + ". Thử xoay nút chế độ trên máy sang M");
  std::this_thread::sleep_for(t_.step * 3);  // máy cần chút thời gian để áp giá trị mới
}
