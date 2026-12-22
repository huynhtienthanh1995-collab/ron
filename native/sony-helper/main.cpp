// ronbooth-sony-helper: điều khiển máy ảnh Sony Alpha qua USB bằng Sony Camera Remote SDK.
// Nói chuyện với RonBooth qua stdin/stdout theo native/common/protocol.hpp.
//
// Lệnh hỗ trợ: connect, liveview, capture, disconnect, ping, props, set
//
// Yêu cầu trên máy ảnh: bật "PC Remote" (Menu > Network/Setup > PC Remote Function),
// kết nối USB chế độ "PC Remote", và đặt "Still Img. Save Dest." là "PC Only".
//
// Chạy được trên Windows và macOS. Khác biệt chính: CrChar là wchar_t trên Windows, char trên macOS.

#ifdef _WIN32
#include <windows.h>
#include <objbase.h>
#endif

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <iterator>
#include <thread>
#include <cstdio>
#include <filesystem>
#include <map>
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

// Cho phép app đổi thông số chụp (thay vì nút xoay trên máy).
void setPcRemotePriority() {
  SDK::CrDeviceProperty prop;
  prop.SetCode(SDK::CrDevicePropertyCode::CrDeviceProperty_PriorityKeySettings);
  prop.SetCurrentValue(SDK::CrPriorityKeySettings::CrPriorityKey_PCRemote);
  prop.SetValueType(SDK::CrDataType::CrDataType_UInt32Array);
  SDK::SetDeviceProperty(handle, &prop);
}

// Thông số chụp chỉnh được từ app. Helper chỉ trả mã thô của SDK; app đổi mã ra chữ (src/shared/camera-props.ts).
struct PropDef {
  const char* key;
  CrInt32u code;
};
const PropDef kProps[] = {
    {"mode", SDK::CrDevicePropertyCode::CrDeviceProperty_ExposureProgramMode},
    {"iso", SDK::CrDevicePropertyCode::CrDeviceProperty_IsoSensitivity},
    {"av", SDK::CrDevicePropertyCode::CrDeviceProperty_FNumber},
    {"tv", SDK::CrDevicePropertyCode::CrDeviceProperty_ShutterSpeed},
    {"ev", SDK::CrDevicePropertyCode::CrDeviceProperty_ExposureBiasCompensation},
    {"wb", SDK::CrDevicePropertyCode::CrDeviceProperty_WhiteBalance},
    {"kelvin", SDK::CrDevicePropertyCode::CrDeviceProperty_Colortemp},
};
std::map<std::string, SDK::CrDataType> propTypes;

long long readElem(const CrInt8u* p, int size, bool sign) {
  unsigned long long v = 0;
  std::memcpy(&v, p, size);
  if (sign && size < 8 && (v >> (size * 8 - 1)) & 1) v |= ~0ULL << (size * 8);
  return static_cast<long long>(v);
}

std::string propsJson() {
  CrInt32u codes[std::size(kProps)];
  for (size_t i = 0; i < std::size(kProps); ++i) codes[i] = kProps[i].code;
  SDK::CrDeviceProperty* props = nullptr;
  CrInt32 n = 0;
  auto err = SDK::GetSelectDeviceProperties(handle, static_cast<CrInt32u>(std::size(kProps)), codes, &props, &n);
  if (CR_FAILED(err) || !props) throw std::runtime_error("Không đọc được thông số máy Sony " + hex(err));
  std::string j = "\"props\":[";
  bool first = true;
  for (CrInt32 i = 0; i < n; ++i) {
    const auto& p = props[i];
    const char* key = nullptr;
    for (const auto& d : kProps) if (d.code == p.GetCode()) key = d.key;
    if (!key || !p.IsGetEnableCurrentValue()) continue;
    auto type = p.GetValueType();
    propTypes[key] = type;
    const int base = type & 0x0F;
    const int size = base == 1 ? 1 : base == 2 ? 2 : base == 3 ? 4 : 8;
    const bool sign = (type & SDK::CrDataType::CrDataType_SignBit) != 0;
    if (!first) j += ",";
    first = false;
    const CrInt64u cur = p.GetCurrentValue();
    const long long value = sign ? readElem(reinterpret_cast<const CrInt8u*>(&cur), size, true) : static_cast<long long>(cur);
    j += "{\"key\":\"" + std::string(key) + "\",\"value\":" + std::to_string(value);
    j += ",\"writable\":" + std::string(p.IsSetEnableCurrentValue() ? "true" : "false") + ",\"options\":[";
    const CrInt8u* vals = p.GetSetValues();
    CrInt32u bytes = p.GetSetValueSize();
    if (!vals || bytes == 0) {
      vals = p.GetValues();
      bytes = p.GetValueSize();
    }
    if (type & SDK::CrDataType::CrDataType_RangeBit) bytes = 0;  // dạng khoảng: chỉ hiện giá trị hiện tại
    for (CrInt32u off = 0; vals && off + size <= bytes; off += size) {
      if (off) j += ",";
      j += std::to_string(readElem(vals + off, size, sign));
    }
    j += "]}";
  }
  SDK::ReleaseDeviceProperties(handle, props);
  return j + "]";
}

void setProp(const std::string& key, long long value) {
  for (const auto& d : kProps) {
    if (key != d.key) continue;
    auto it = propTypes.find(key);
    if (it == propTypes.end()) propsJson();
    it = propTypes.find(key);
    if (it == propTypes.end()) throw std::runtime_error("Máy ảnh không có thông số " + key);
    SDK::CrDeviceProperty prop;
    prop.SetCode(d.code);
    prop.SetCurrentValue(static_cast<CrInt64u>(value));
    prop.SetValueType(static_cast<SDK::CrDataType>(it->second & ~(SDK::CrDataType::CrDataType_ArrayBit | SDK::CrDataType::CrDataType_RangeBit)));
    auto err = SDK::SetDeviceProperty(handle, &prop);
    if (CR_FAILED(err)) throw std::runtime_error("Máy Sony không cho đổi " + key + " " + hex(err));
    std::this_thread::sleep_for(300ms);  // máy cần chút thời gian để áp giá trị mới
    return;
  }
  throw std::runtime_error("Thông số không hỗ trợ: " + key);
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
  setPcRemotePriority();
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
      } else if (c->cmd == "props") {
        if (!handle) throw std::runtime_error("Chưa kết nối máy ảnh");
        out.ok(c->id, propsJson());
      } else if (c->cmd == "set") {
        if (!handle) throw std::runtime_error("Chưa kết nối máy ảnh");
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
  SDK::Release();
#ifdef _WIN32
  CoUninitialize();
#endif
  return 0;
}
