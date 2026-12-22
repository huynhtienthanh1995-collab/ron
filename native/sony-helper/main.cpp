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

// Trạng thái do sự kiện của SDK cập nhật (chạy trên luồng của SDK).
struct State {
  std::mutex mu;
  std::condition_variable cv;
  bool connected = false;
  bool disconnected = false;
  uint32_t lastError = 0;
  std::string lastFile;
  int downloads = 0;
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
      std::lock_guard<std::mutex> l(cb.mu);
      cb.lastFile = fromCr(file);
      ++cb.downloads;
      cb.cv.notify_all();
    },
    [](uint32_t error) {
      std::lock_guard<std::mutex> l(cb.mu);
      cb.lastError = error;
      cb.cv.notify_all();
    },
};

std::vector<uint8_t> lvBuffer;
fs::path saveDir;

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

  fs::create_directories(saveDir);
  auto dir = toCr(saveDir);
  auto prefix = toCr("RB");
  sonySetup(dir.data(), prefix.data());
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

std::string capture() {
  int before;
  {
    std::lock_guard<std::mutex> l(cb.mu);
    before = cb.downloads;
    cb.lastFile.clear();
  }
  // Nhấn và nhả nút chụp. Lấy nét: để máy ở AF-S hoặc MF tuỳ ánh sáng tại sự kiện.
  auto err = sonyShutter(1);
  if (err) throw std::runtime_error("Lệnh chụp thất bại " + hex(err));
  std::this_thread::sleep_for(50ms);
  sonyShutter(0);

  std::unique_lock<std::mutex> l(cb.mu);
  if (!cb.cv.wait_for(l, 20s, [&] { return cb.downloads > before; })) {
    throw std::runtime_error("Máy Sony không gửi ảnh về. Kiểm tra Still Img. Save Dest. = PC Only");
  }
  return cb.lastFile;
}

}  // namespace

int main() {
#ifdef _WIN32
  CoInitializeEx(nullptr, COINIT_MULTITHREADED);
#endif
  saveDir = fs::temp_directory_path() / "ronbooth-sony";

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
