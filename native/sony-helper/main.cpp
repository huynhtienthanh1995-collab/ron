// ronbooth-sony-helper: điều khiển máy ảnh Sony Alpha qua USB bằng Sony Camera Remote SDK.
// Nói chuyện với RonBooth qua stdin/stdout theo native/common/protocol.hpp.
//
// Lệnh hỗ trợ: connect, liveview, capture, disconnect, ping
//
// Yêu cầu trên máy ảnh: bật "PC Remote" (Menu > Network/Setup > PC Remote Function),
// kết nối USB chế độ "PC Remote", và đặt "Still Img. Save Dest." là "PC Only".
//
// Chạy được trên Windows và macOS. Khác biệt chính: CrChar là wchar_t trên Windows, char trên macOS.

#ifdef _WIN32
#include <windows.h>
#endif

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <filesystem>
#include <mutex>
#include <stdexcept>
#include <string>
#include <vector>

#include "CRSDK/CameraRemote_SDK.h"
#include "CRSDK/IDeviceCallback.h"
#include "../common/protocol.hpp"

using namespace std::chrono_literals;
namespace fs = std::filesystem;
using ronbooth::Responder;
namespace SDK = SCRSDK;

namespace {

Responder out;

// Chuỗi của SDK (CrChar) -> UTF-8.
std::string fromCr(const CrChar* c) {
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
std::basic_string<CrChar> toCr(const fs::path& p) {
#ifdef _WIN32
  return p.wstring();
#else
  return p.string();
#endif
}

std::string hex(CrInt32u v) {
  char buf[16];
  std::snprintf(buf, sizeof buf, "0x%08X", v);
  return buf;
}

// Nhận sự kiện từ SDK (chạy trên luồng của SDK).
// Không dùng từ khoá `override` để tương thích nhiều phiên bản SDK; hàm nào phiên bản SDK
// không khai báo thì chỉ là hàm thừa, không gây lỗi.
class Callback : public SDK::IDeviceCallback {
 public:
  std::mutex mu;
  std::condition_variable cv;
  bool connected = false;
  bool disconnected = false;
  CrInt32u lastError = 0;
  std::string lastFile;
  int downloads = 0;

  void OnConnected(SDK::DeviceConnectionVersioin) {
    std::lock_guard<std::mutex> l(mu);
    connected = true;
    cv.notify_all();
  }
  void OnDisconnected(CrInt32u error) {
    std::lock_guard<std::mutex> l(mu);
    connected = false;
    disconnected = true;
    lastError = error;
    cv.notify_all();
  }
  void OnPropertyChanged() {}
  void OnLvPropertyChanged() {}
  void OnPropertyChangedCodes(CrInt32u, CrInt32u*) {}
  void OnLvPropertyChangedCodes(CrInt32u, CrInt32u*) {}
  void OnCompleteDownload(CrChar* filename, CrInt32u = 0) {
    std::lock_guard<std::mutex> l(mu);
    lastFile = fromCr(filename);
    ++downloads;
    cv.notify_all();
  }
  void OnNotifyContentsTransfer(CrInt32u, SDK::CrContentHandle, CrChar*) {}
  void OnWarning(CrInt32u) {}
  void OnWarningExt(CrInt32u, CrInt32, CrInt32, CrInt32) {}
  void OnError(CrInt32u error) {
    std::lock_guard<std::mutex> l(mu);
    lastError = error;
    cv.notify_all();
  }
};

Callback cb;
SDK::CrDeviceHandle handle = 0;
SDK::ICrEnumCameraObjectInfo* enumInfo = nullptr;
std::vector<CrInt8u> lvBuffer;
fs::path saveDir;

void releaseCamera() {
  if (handle) {
    SDK::Disconnect(handle);
    SDK::ReleaseDevice(handle);
  }
  handle = 0;
  if (enumInfo) enumInfo->Release();
  enumInfo = nullptr;
  std::lock_guard<std::mutex> l(cb.mu);
  cb.connected = false;
}

// Đặt nơi lưu ảnh tĩnh là máy tính, để mỗi lần chụp SDK tự tải ảnh về.
void setSaveToPc() {
  SDK::CrDeviceProperty prop;
  prop.SetCode(SDK::CrDevicePropertyCode::CrDeviceProperty_StillImageStoreDestination);
  prop.SetCurrentValue(SDK::CrStillImageStoreDestination::CrStillImageStoreDestination_HostPC);
  prop.SetValueType(SDK::CrDataType::CrDataType_UInt16Array);
  SDK::SetDeviceProperty(handle, &prop);
}

std::string connect() {
  releaseCamera();
  auto err = SDK::EnumCameraObjects(&enumInfo);
  if (CR_FAILED(err) || !enumInfo || enumInfo->GetCount() == 0) {
    throw std::runtime_error("Không tìm thấy máy Sony. Kiểm tra cáp USB và bật PC Remote trên máy ảnh");
  }
  auto* info = enumInfo->GetCameraObjectInfo(0);
  std::string model = fromCr(reinterpret_cast<const CrChar*>(info->GetModel()));

  {
    std::lock_guard<std::mutex> l(cb.mu);
    cb.connected = false;
    cb.disconnected = false;
    cb.lastError = 0;
  }
  err = SDK::Connect(const_cast<SDK::ICrCameraObjectInfo*>(info), &cb, &handle,
                     SDK::CrSdkControlMode_Remote, SDK::CrReconnecting_ON);
  if (CR_FAILED(err)) throw std::runtime_error("Kết nối Sony thất bại " + hex(err));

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
  SDK::SetSaveInfo(handle, dir.data(), prefix.data(), -1);
  setSaveToPc();
  return model.empty() ? "Sony" : model;
}

std::vector<CrInt8u> grabLiveView() {
  SDK::CrImageInfo inf;
  auto err = SDK::GetLiveViewImageInfo(handle, &inf);
  if (CR_FAILED(err)) return {};
  CrInt32u size = inf.GetBufferSize();
  if (size == 0) return {};
  if (lvBuffer.size() < size) lvBuffer.resize(size);

  SDK::CrImageDataBlock block;
  block.SetSize(size);
  block.SetData(lvBuffer.data());
  err = SDK::GetLiveViewImage(handle, &block);
  if (CR_FAILED(err)) return {};  // khung chưa sẵn sàng
  auto* img = block.GetImageData();
  auto len = block.GetImageSize();
  if (!img || len == 0) return {};
  return std::vector<CrInt8u>(img, img + len);
}

std::string capture() {
  int before;
  {
    std::lock_guard<std::mutex> l(cb.mu);
    before = cb.downloads;
    cb.lastFile.clear();
  }
  // Nhấn và nhả nút chụp. Lấy nét: để máy ở AF-S hoặc MF tuỳ ánh sáng tại sự kiện.
  auto err = SDK::SendCommand(handle, SDK::CrCommandId::CrCommandId_Release, SDK::CrCommandParam_Down);
  if (CR_FAILED(err)) throw std::runtime_error("Lệnh chụp thất bại " + hex(err));
  std::this_thread::sleep_for(50ms);
  SDK::SendCommand(handle, SDK::CrCommandId::CrCommandId_Release, SDK::CrCommandParam_Up);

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

  if (!SDK::Init()) {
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
        if (!handle) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto jpeg = grabLiveView();
        if (jpeg.empty()) out.fail(c->id, "notready");
        else out.ok(c->id, Responder::field("jpeg", ronbooth::base64(jpeg.data(), jpeg.size())));
      } else if (c->cmd == "capture") {
        if (!handle) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto path = capture();
        out.ok(c->id, Responder::field("path", path) + ",\"temp\":true");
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
  SDK::Release();
#ifdef _WIN32
  CoUninitialize();
#endif
  return 0;
}
