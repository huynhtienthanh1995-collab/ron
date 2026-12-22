// ronbooth-sony-helper: điều khiển máy ảnh Sony Alpha qua USB bằng Sony Camera Remote SDK.
// Nói chuyện với RonBooth qua stdin/stdout theo native/common/protocol.hpp.
//
// Lệnh hỗ trợ: connect, liveview, capture, disconnect, ping, props, set
//
// Yêu cầu trên máy ảnh: bật "PC Remote" (Menu > Network/Setup > PC Remote Function),
// kết nối USB chế độ "PC Remote", và đặt "Still Img. Save Dest." là "PC Only".
//
// Mọi lời gọi SDK nằm trong sdk.cpp (xem sdk.h); tệp này chỉ dùng thư viện chuẩn, nên bản Windows build được từ Linux.

#ifdef _WIN32
#include <windows.h>
#include <objbase.h>
#endif

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <thread>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <map>
#include <mutex>
#include <stdexcept>
#include <string>
#include <vector>

#include "sdk.h"
#include "../common/protocol.hpp"

using namespace std::chrono_literals;
namespace fs = std::filesystem;
using ronbooth::Responder;

namespace {

Responder out;

// Chuỗi của SDK -> UTF-8.
std::string fromCr(const SonyChar* c) {
  if (!c) return {};
#ifdef _WIN32
  int n = WideCharToMultiByte(CP_UTF8, 0, c, -1, nullptr, 0, nullptr, nullptr);
  std::string s(n > 0 ? n - 1 : 0, '\0');
  if (n > 1) WideCharToMultiByte(CP_UTF8, 0, c, -1, s.data(), n, nullptr, nullptr);
  return s;
#else
  return std::string(c);
#endif
}

// Đường dẫn -> chuỗi kiểu của SDK.
std::basic_string<SonyChar> toCr(const fs::path& p) {
#ifdef _WIN32
  return p.wstring();
#else
  return p.string();
#endif
}

std::string hex(uint32_t v) {
  char buf[16];
  std::snprintf(buf, sizeof buf, "0x%08X", v);
  return buf;
}

fs::path saveDir;

/** Ghi lại diễn biến (trong thư mục tạm ronbooth-sony) để tìm lỗi khi máy ảnh không chụp. */
void note(const std::string& text) {
  static std::mutex mu;
  static const auto start = std::chrono::steady_clock::now();
  std::lock_guard<std::mutex> l(mu);
  std::ofstream f(saveDir / "nhat-ky.txt", std::ios::app);
  f << std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - start).count() << " ms  " << text << "\n";
}

// Trạng thái do sự kiện của SDK cập nhật (chạy trên luồng của SDK).
struct State {
  std::mutex mu;
  std::condition_variable cv;
  bool connected = false;
  bool disconnected = false;
  uint32_t lastError = 0;
  bool captured = false;
  std::string lastFile;  // ảnh JPEG vừa nhận
  int others = 0;        // số file không phải JPEG (RAW, HEIF) vừa nhận
} cb;

const SonyEvents kEvents = {
    [] {
      std::lock_guard<std::mutex> l(cb.mu);
      cb.connected = true;
      cb.cv.notify_all();
    },
    [](uint32_t error) {
      std::lock_guard<std::mutex> l(cb.mu);
      cb.connected = false;
      cb.disconnected = true;
      cb.lastError = error;
      cb.cv.notify_all();
    },
    [](const SonyChar* file) {
      const std::string name = fromCr(file);
      note("nhận " + name);
      std::string ext = name.substr(name.find_last_of('.') + 1);
      for (auto& c : ext) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
      const bool jpeg = ext == "jpg" || ext == "jpeg";
      if (!jpeg) {
        std::error_code ec;
        fs::remove(fs::path(std::basic_string<SonyChar>(file)), ec);  // app không dùng, để lại sẽ đầy ổ
      }
      std::lock_guard<std::mutex> l(cb.mu);
      if (jpeg) cb.lastFile = name;
      else ++cb.others;
      cb.cv.notify_all();
    },
    [] {
      std::lock_guard<std::mutex> l(cb.mu);
      cb.captured = true;
      cb.cv.notify_all();
    },
    [](uint32_t error) {
      note("lỗi " + hex(error));
      std::lock_guard<std::mutex> l(cb.mu);
      cb.lastError = error;
      cb.cv.notify_all();
    },
    [](uint32_t code) { note("cảnh báo " + hex(code)); },
};

std::vector<uint8_t> lvBuffer;

void releaseCamera() {
  sonyDisconnect();
  std::lock_guard<std::mutex> l(cb.mu);
  cb.connected = false;
}

// Kiểu dữ liệu của từng thông số, ghi lại khi đọc để dùng lúc đổi giá trị.
std::map<std::string, uint32_t> propTypes;

long long readElem(const uint8_t* p, int size, bool sign) {
  unsigned long long v = 0;
  std::memcpy(&v, p, size);
  if (sign && size < 8 && (v >> (size * 8 - 1)) & 1) v |= ~0ULL << (size * 8);
  return static_cast<long long>(v);
}

// Helper chỉ trả mã thô của SDK; app đổi mã ra chữ (src/shared/camera-props.ts).
std::string propsJson() {
  std::string j;
  auto err = sonyProps(
      [](void* ctx, const SonyProp* p) {
        auto& j = *static_cast<std::string*>(ctx);
        propTypes[p->key] = p->type;
        if (!j.empty()) j += ",";
        const long long value = p->sign ? readElem(reinterpret_cast<const uint8_t*>(&p->current), p->size, true) : static_cast<long long>(p->current);
        j += "{\"key\":\"" + std::string(p->key) + "\",\"value\":" + std::to_string(value);
        j += ",\"writable\":" + std::string(p->writable ? "true" : "false") + ",\"options\":[";
        for (uint32_t off = 0; p->values && off + p->size <= p->bytes; off += p->size) {
          if (off) j += ",";
          j += std::to_string(readElem(p->values + off, p->size, p->sign != 0));
        }
        j += "]}";
      },
      &j);
  if (err) throw std::runtime_error("Không đọc được thông số máy Sony " + hex(err));
  return "\"props\":[" + j + "]";
}

void setProp(const std::string& key, long long value) {
  if (!propTypes.count(key)) propsJson();
  auto it = propTypes.find(key);
  if (it == propTypes.end()) throw std::runtime_error("Máy ảnh không có thông số " + key);
  auto err = sonySetProp(key.c_str(), it->second, static_cast<uint64_t>(value));
  if (err) throw std::runtime_error("Máy Sony không cho đổi " + key + " " + hex(err));
  std::this_thread::sleep_for(300ms);  // máy cần chút thời gian để áp giá trị mới
}

/** Chờ `ready` trong tối đa `limit`, hỏi lại đều đặn vì SDK không báo sự kiện cho mọi thay đổi. */
template <class F>
bool poll(std::chrono::milliseconds limit, F ready) {
  const auto end = std::chrono::steady_clock::now() + limit;
  while (!ready()) {
    if (std::chrono::steady_clock::now() >= end) return false;
    std::this_thread::sleep_for(30ms);
  }
  return true;
}

uint64_t readItem(SonyItem item) {
  uint64_t v = 0;
  return sonyGet(item, &v) ? 0 : v;
}

std::string connect() {
  releaseCamera();
  if (sonyFind() == 0) {
#ifdef _WIN32
    throw std::runtime_error("Không tìm thấy máy Sony. Kiểm tra cáp USB, bật PC Remote (USB) trên máy ảnh, và đã bấm Cài driver Sony");
#else
    throw std::runtime_error("Không tìm thấy máy Sony. Kiểm tra cáp USB và bật PC Remote trên máy ảnh");
#endif
  }
  std::string model = fromCr(sonyModel());

  {
    std::lock_guard<std::mutex> l(cb.mu);
    cb.connected = false;
    cb.disconnected = false;
    cb.lastError = 0;
  }
  auto err = sonyConnect();
  if (err) throw std::runtime_error("Kết nối Sony thất bại " + hex(err));

  std::unique_lock<std::mutex> l(cb.mu);
  if (!cb.cv.wait_for(l, 15s, [] { return cb.connected || cb.disconnected; }) || !cb.connected) {
    l.unlock();
    releaseCamera();
    throw std::runtime_error("Máy Sony không phản hồi kết nối " + hex(cb.lastError));
  }
  l.unlock();

  auto dir = toCr(saveDir);
  auto prefix = toCr("RB");
  note("nơi lưu ảnh " + hex(sonySaveInfo(dir.data(), prefix.data())));
  // Ngay sau khi kết nối máy chưa nhận thiết lập, nên đặt lại tới khi máy báo đúng giá trị.
  // Quyền điều khiển từ máy tính phải có trước thì các thiết lập sau mới được nhận.
  const auto apply = [](SonyItem item, uint64_t value, const char* name) {
    uint32_t err = 0;
    const bool ok = readItem(item) == value || poll(2000ms, [&] {
      err = sonySet(item, value);
      std::this_thread::sleep_for(150ms);
      return readItem(item) == value;
    });
    note(std::string(name) + (ok ? " được" : " không được " + hex(err)));
  };
  apply(SonyControl, SonyControlPc, "điều khiển từ máy tính");
  apply(SonySaveTo, SonySaveToPc, "lưu ảnh về máy tính");
  if (readItem(SonyFileType) == SonyRawAndJpeg) apply(SonyRawJpegTransfer, SonyJpegOnly, "chỉ gửi JPEG");
  return model.empty() ? "Sony" : model;
}

std::vector<uint8_t> grabLiveView() {
  const uint32_t size = sonyLiveSize();
  if (size == 0) return {};
  if (lvBuffer.size() < size) lvBuffer.resize(size);
  const uint8_t* img = nullptr;
  const uint32_t len = sonyLive(lvBuffer.data(), size, &img);
  if (!img || len == 0) return {};  // khung chưa sẵn sàng
  return std::vector<uint8_t>(img, img + len);
}

bool fired() {
  std::lock_guard<std::mutex> l(cb.mu);
  return cb.captured || cb.others || !cb.lastFile.empty();
}

/**
 * Nhấn nút chụp như bấm tay: nhấn nửa nút cho máy lấy nét, nhấn hết, rồi nhả.
 * Trả về true khi máy đã chụp.
 */
bool press(bool manual) {
  if (!manual) {
    note("nhấn nửa nút " + hex(sonySet(SonyHalfPress, SonyPressed)));
    uint64_t state = 0;
    // Hàng trăm của mã: 1 nét, 2 không nét, 3 đang bám nét. AF-C (hàng đơn vị 3) báo không nét khi còn đang dò.
    poll(2000ms, [&] {
      state = readItem(SonyFocusState);
      const auto s = (state >> 8) & 0xF;
      return s == 1 || s == 3 || (s == 2 && (state & 0xF) != 3);
    });
    note("lấy nét " + hex(static_cast<uint32_t>(state)));
    if (((state >> 8) & 0xF) == 2) {
      sonySet(SonyHalfPress, SonyReleased);
      return false;
    }
  }
  const auto err = sonyShutter(1);
  note("nhấn chụp " + hex(err));
  // Nhả sớm ngay khi máy đã chụp để không bị chụp liên tiếp.
  poll(150ms, fired);
  sonyShutter(0);
  const bool ok = !err && poll(4000ms, fired);
  if (!manual) sonySet(SonyHalfPress, SonyReleased);
  note(ok ? "máy đã chụp" : "máy không chụp");
  if (err) throw std::runtime_error("Lệnh chụp thất bại " + hex(err));
  return ok;
}

std::string capture() {
  {
    std::lock_guard<std::mutex> l(cb.mu);
    cb.captured = false;
    cb.others = 0;
    cb.lastFile.clear();
    cb.lastError = 0;
  }
  const uint64_t focus = readItem(SonyFocusMode);
  note("--- chụp, kiểu lấy nét " + std::to_string(focus) + ", loại file " + std::to_string(readItem(SonyFileType)) + ", lưu ở " + std::to_string(readItem(SonySaveTo)));
  bool ok = press(focus == SonyManualFocus);
  if (!ok && focus != SonyManualFocus) {
    // Thiếu sáng hoặc chụp vào mảng trơn, máy không lấy nét được nên không chịu chụp: tạm khoá nét để vẫn có ảnh.
    note("chuyển tạm sang lấy nét tay " + hex(sonySet(SonyFocusMode, SonyManualFocus)));
    poll(1000ms, [] { return readItem(SonyFocusMode) == SonyManualFocus; });
    try {
      ok = press(true);
    } catch (...) {
      if (focus) sonySet(SonyFocusMode, focus);
      throw;
    }
    if (focus) sonySet(SonyFocusMode, focus);
  }
  if (!ok) throw std::runtime_error("Máy Sony không chụp được. Gạt ống kính sang MF, tắt menu đang mở trên máy ảnh rồi thử lại");

  std::unique_lock<std::mutex> l(cb.mu);
  const auto done = [] { return !cb.lastFile.empty() || cb.disconnected; };
  if (!cb.cv.wait_for(l, 15s, [&] { return done() || cb.others; }) || !cb.cv.wait_for(l, 5s, done) || cb.disconnected) {
    const bool raw = cb.others > 0;
    if (cb.disconnected) throw std::runtime_error("Máy Sony vừa ngắt kết nối");
    throw std::runtime_error(raw ? "Máy Sony chỉ gửi ảnh RAW/HEIF. Đặt định dạng ảnh trên máy là JPEG" : "Máy Sony đã chụp nhưng không gửi ảnh về. Đặt nơi lưu ảnh trên máy là PC Only");
  }
  return cb.lastFile;
}

}  // namespace

int main() {
#ifdef _WIN32
  CoInitializeEx(nullptr, COINIT_MULTITHREADED);
#endif
  saveDir = fs::temp_directory_path() / "ronbooth-sony";
  std::error_code ec;
  fs::create_directories(saveDir, ec);
  fs::remove(saveDir / "nhat-ky.txt", ec);

  if (!sonyInit(&kEvents)) {
    std::fprintf(stderr, "SCRSDK::Init failed\n");
    return 1;
  }

  ronbooth::CommandQueue queue;
  bool running = true;
  while (running && !queue.closed()) {
    auto c = queue.pop(50ms);
    if (!c) continue;
    try {
      if (c->cmd == "ping") {
        out.ok(c->id);
      } else if (c->cmd == "connect") {
        auto model = connect();
        out.ok(c->id, Responder::field("model", model));
      } else if (c->cmd == "liveview") {
        if (!sonyReady()) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto jpeg = grabLiveView();
        if (jpeg.empty()) out.fail(c->id, "notready");
        else out.ok(c->id, Responder::field("jpeg", ronbooth::base64(jpeg.data(), jpeg.size())));
      } else if (c->cmd == "capture") {
        if (!sonyReady()) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto path = capture();
        out.ok(c->id, Responder::field("path", path) + ",\"temp\":true");
      } else if (c->cmd == "props") {
        if (!sonyReady()) throw std::runtime_error("Chưa kết nối máy ảnh");
        out.ok(c->id, propsJson());
      } else if (c->cmd == "set") {
        if (!sonyReady()) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto key = ronbooth::jsonField(c->raw, "key");
        auto value = ronbooth::jsonField(c->raw, "value");
        if (!key || !value) throw std::runtime_error("Thiếu key hoặc value");
        setProp(*key, std::stoll(*value));
        out.ok(c->id, propsJson());
      } else if (c->cmd == "disconnect") {
        releaseCamera();
        out.ok(c->id);
        running = false;
      } else {
        out.fail(c->id, "Lệnh không hỗ trợ: " + c->cmd);
      }
    } catch (const std::exception& e) {
      out.fail(c->id, e.what());
    }
  }

  releaseCamera();
  sonyExit();
#ifdef _WIN32
  CoUninitialize();
#endif
  return 0;
}
