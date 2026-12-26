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
  DeleteObject = 0x100B,
  ListProperty = 0x9108,
  ShotNotice = 0x9401,  // LUMIX Tether gọi lệnh này khi máy báo sự kiện 0xC101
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
enum : uint16_t { Ok = 0x2001, NotSupported = 0x2005, Busy = 0x2019 };
enum : uint16_t { EvShot = 0xC101, EvAdded = 0xC108, EvAddedInRam = 0xC109 };
constexpr uint16_t kJpeg = 0x3801, kFolder = 0x3001;
constexpr uint32_t kShutter = 0x03000011;
constexpr uint32_t kLiveStart = 0x0D000010, kLiveStop = 0x0D000011;
constexpr uint32_t kLiveCurrent = 0x0D800011, kLiveList = 0x0D800012;
constexpr uint32_t kTargetGroup = 0x08000090, kTarget = 0x08000091;
constexpr uint16_t kTargetPc = 1;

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

void Lumix::setTarget(uint16_t target) {
  const auto r = link_.write(SetSetup, {0}, packet(kTarget, target, 2));
  note("đặt nơi lưu ảnh " + std::to_string(target) + ": " + hex(r.code));
}

std::string Lumix::connect() {
  disconnect();
  const std::string model = link_.open();
  note("máy " + model);
  seen_.clear();
  known_ = false;
  liveErrors_ = 0;
  sizePicked_ = false;

  // Lệnh riêng của Panasonic chỉ chạy khi máy ở PC(Tether): dùng luôn để kiểm tra chế độ USB.
  const auto cur = retryBusy([&] { return link_.read(GetSetup, {kTargetGroup}); });
  note("nơi lưu ảnh " + hex(cur.code) + " " + dump(cur.data));
  if (cur.code == NotSupported) {
    link_.close();
    throw std::runtime_error(kNoTether);
  }

  // Có thẻ nhớ thì giữ nguyên cài đặt trên máy (ảnh còn trên thẻ làm bản dự phòng); không có thẻ thì gửi thẳng về máy tính.
  const auto st = link_.read(GetStorageIDs, {});
  bool card = !st.ok();
  for (uint32_t i = 0; i < u32(st.data, 0) && 8 + uint64_t{i} * 4 <= st.data.size(); ++i) card |= (u32(st.data, 4 + i * 4) & 0xFFFF) != 0;
  note("thẻ nhớ " + hex(st.code) + " " + dump(st.data));
  uint32_t target = 0;
  if (!card && !(findValue(cur.data, kTarget, 2, target) && target == kTargetPc)) {
    if (cur.ok()) oldTarget_ = static_cast<int>(target);
    setTarget(kTargetPc);
  }

  known_ = handles(seen_);
  note("ảnh có sẵn " + (known_ ? std::to_string(seen_.size()) : std::string("không đọc được")));
  return model;
}

void Lumix::disconnect() {
  if (link_.ready()) {
    try {
      stopLiveView();
      if (oldTarget_ >= 0) setTarget(static_cast<uint16_t>(oldTarget_));
    } catch (const std::exception& e) {
      note(std::string("ngắt kết nối: ") + e.what());  // cáp đã rút
    }
  }
  oldTarget_ = -1;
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
  auto r = retryBusy([&] { return link_.run(Release, {kShutter}); });
  note("bấm chụp " + hex(r.code));
  if (!r.ok() && live_) {
    stopLiveView();
    r = retryBusy([&] { return link_.run(Release, {kShutter}); });
    note("bấm chụp sau khi tắt xem trước " + hex(r.code));
  }
  return r;
}

std::vector<uint8_t> Lumix::capture() {
  while (link_.event(std::chrono::milliseconds(0))) {
  }
  note("--- chụp");
  const auto r = fire();
  if (r.code == NotSupported) throw std::runtime_error(kNoTether);
  if (!r.ok()) throw std::runtime_error("Máy Lumix không nhận lệnh chụp " + hex(r.code) + ". Tắt menu hoặc màn xem lại ảnh trên máy rồi thử lại");
  return waitShot();
}

std::vector<uint8_t> Lumix::waitShot() {
  const auto start = Clock::now();
  auto end = start + t_.shot;
  auto scanAt = start + t_.scanAfter;
  bool raw = false, shot = false;

  // Trả về ảnh nếu `handle` là JPEG; thư mục và file RAW thì bỏ qua.
  const auto take = [&](uint32_t handle, bool inRam) -> std::vector<uint8_t> {
    // Ảnh trong bộ nhớ tạm có thể dùng lại số cũ, nên chỉ bỏ qua số đã thấy với ảnh trên thẻ.
    if (!seen_.insert(handle).second && !inRam) return {};
    std::this_thread::sleep_for(t_.step / 2);  // hỏi quá sớm máy có thể báo lỗi
    PtpReply info;
    for (int i = 0; i < 10; ++i) {
      info = link_.read(GetObjectInfo, {handle});
      if (info.ok()) break;
      std::this_thread::sleep_for(t_.step);
    }
    const uint16_t format = u16(info.data, 4);
    note("file " + hex(handle) + " " + hex(info.code) + " loại " + hex(format) + ", " + std::to_string(u32(info.data, 8)) + " byte");
    if (!info.ok()) {
      seen_.erase(handle);  // để lần dò danh sách sau thử lại
      return {};
    }
    if (format == kFolder) return {};
    shot = true;
    std::vector<uint8_t> jpeg;
    if (format == kJpeg) {
      jpeg = download(handle);
    } else if (!raw) {
      raw = true;
      end = std::min(end, Clock::now() + t_.afterRaw);
    }
    // Ảnh nằm trong bộ nhớ tạm của máy: xoá để không đầy. Ảnh trên thẻ thì không bao giờ xoá.
    if (inRam) note("xoá bộ nhớ tạm " + hex(link_.run(DeleteObject, {handle, 0}).code));
    return jpeg;
  };

  while (Clock::now() < end) {
    if (const auto e = link_.event(t_.step)) {
      note("sự kiện " + hex(e->code) + " " + hex(e->param));
      if (e->code == EvShot) {
        shot = true;
        note("báo đã chụp " + hex(link_.read(ShotNotice, {e->param}).code));
      } else if (e->code == EvAdded || e->code == EvAddedInRam) {
        auto jpeg = take(e->param, e->code == EvAddedInRam);
        if (!jpeg.empty()) return jpeg;
      }
      continue;
    }
    if (known_ && Clock::now() >= scanAt) {
      std::set<uint32_t> now;
      const bool read = handles(now);
      for (auto it = now.rbegin(); it != now.rend(); ++it) {
        if (seen_.count(*it)) continue;
        note("dò thấy file mới");
        auto jpeg = take(*it, false);
        if (!jpeg.empty()) return jpeg;
      }
      if (!read) note("không đọc được danh sách ảnh");
      scanAt = Clock::now() + t_.step * 10;
    }
  }
  if (raw) throw std::runtime_error("Máy Lumix chỉ gửi ảnh RAW. Đặt chất lượng ảnh trên máy là JPEG hoặc RAW+JPEG");
  if (shot) throw std::runtime_error("Máy Lumix đã chụp nhưng chưa gửi ảnh về. Kiểm tra thẻ nhớ còn chỗ trống");
  throw std::runtime_error("Máy Lumix không chụp được. Có thể máy không lấy được nét: tăng ánh sáng hoặc chuyển sang MF rồi thử lại");
}

std::vector<uint8_t> Lumix::download(uint32_t handle) {
  auto r = retryBusy([&] { return link_.read(GetObject, {handle}); });
  note("tải ảnh " + hex(r.code) + ", " + std::to_string(r.data.size()) + " byte");
  if (!r.ok() || r.data.size() < 4 || r.data[0] != 0xFF || r.data[1] != 0xD8) throw std::runtime_error("Không tải được ảnh từ máy Lumix " + hex(r.code));
  return std::move(r.data);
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
