// ronbooth-canon-helper: điều khiển máy ảnh Canon EOS qua USB bằng Canon EDSDK.
// Nói chuyện với RonBooth qua stdin/stdout theo native/common/protocol.hpp.
//
// Lệnh hỗ trợ: connect, liveview, capture, disconnect, ping, props, set
//
// Chạy được trên Windows và macOS.
// Mọi lời gọi EDSDK chạy trên luồng chính; luồng chính đồng thời gọi EdsGetEvent()
// để nhận sự kiện tải ảnh từ máy (EDSDK cần bơm sự kiện như vậy).

#ifdef _WIN32
#include <windows.h>
#include <objbase.h>
#endif

#include <cctype>
#include <chrono>
#include <stdexcept>
#include <cstdio>
#include <filesystem>
#include <string>
#include <vector>

#include "EDSDK.h"
#include "EDSDKErrors.h"
#include "EDSDKTypes.h"
#include "../common/protocol.hpp"

using namespace std::chrono_literals;
namespace fs = std::filesystem;
using ronbooth::Responder;

namespace {

Responder out;
EdsCameraRef camera = nullptr;
bool sessionOpen = false;
bool evfOn = false;
std::string lastDownloaded;  // đường dẫn ảnh vừa tải về
bool downloadPending = false;
fs::path saveDir;

std::string errStr(EdsError e) {
  char buf[64];
  std::snprintf(buf, sizeof buf, "EDSDK 0x%08lX", static_cast<unsigned long>(e));
  std::string s = buf;
  switch (e) {
    case EDS_ERR_DEVICE_NOT_FOUND: return s + " (không tìm thấy máy ảnh)";
    case EDS_ERR_DEVICE_BUSY: return s + " (máy ảnh đang bận)";
    case EDS_ERR_TAKE_PICTURE_AF_NG: return s + " (không lấy nét được)";
    case EDS_ERR_TAKE_PICTURE_CARD_NG: return s + " (lỗi thẻ nhớ)";
#ifdef __APPLE__
    case EDS_ERR_COMM_PORT_IS_IN_USE: return s + " (cổng USB đang bị phần mềm khác dùng: tắt EOS Utility, Ảnh/Photos, Image Capture)";
#else
    case EDS_ERR_COMM_PORT_IS_IN_USE: return s + " (cổng USB đang bị phần mềm khác dùng, hãy tắt EOS Utility)";
#endif
    case EDS_ERR_SESSION_NOT_OPEN: return s + " (chưa mở phiên kết nối)";
    default: return s;
  }
}

// Tải ảnh vừa chụp từ máy về thư mục tạm.
EdsError downloadItem(EdsDirectoryItemRef item) {
  EdsDirectoryItemInfo info;
  EdsError err = EdsGetDirectoryItemInfo(item, &info);
  if (err != EDS_ERR_OK) return err;
  fs::create_directories(saveDir);
  fs::path target = saveDir / info.szFileName;
  EdsStreamRef stream = nullptr;
#ifdef _WIN32
  // Bản Ex nhận đường dẫn Unicode: tên người dùng Windows có dấu tiếng Việt vẫn lưu được.
  err = EdsCreateFileStreamEx(target.c_str(), kEdsFileCreateDisposition_CreateAlways, kEdsAccess_ReadWrite, &stream);
#else
  err = EdsCreateFileStream(target.string().c_str(), kEdsFileCreateDisposition_CreateAlways, kEdsAccess_ReadWrite, &stream);
#endif
  if (err == EDS_ERR_OK) err = EdsDownload(item, info.size, stream);
  if (err == EDS_ERR_OK) err = EdsDownloadComplete(item);
  else EdsDownloadCancel(item);
  if (stream) EdsRelease(stream);
  if (err == EDS_ERR_OK) {
    // Chỉ lấy JPEG; nếu máy đặt RAW+JPEG thì file RAW bị bỏ qua.
    auto ext = target.extension().string();
    for (auto& c : ext) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    if (ext == ".jpg" || ext == ".jpeg") {
      lastDownloaded = target.u8string();  // JSON gửi cho app là UTF-8
      downloadPending = false;
    }
  }
  return err;
}

EdsError EDSCALLBACK onObjectEvent(EdsObjectEvent event, EdsBaseRef object, EdsVoid*) {
  if (event == kEdsObjectEvent_DirItemRequestTransfer) {
    downloadItem(object);
  }
  if (object) EdsRelease(object);
  return EDS_ERR_OK;
}

EdsError EDSCALLBACK onStateEvent(EdsStateEvent event, EdsUInt32, EdsVoid*) {
  if (event == kEdsStateEvent_Shutdown) {
    sessionOpen = false;
    evfOn = false;
  }
  return EDS_ERR_OK;
}

void pump(std::chrono::milliseconds total) {
  auto until = std::chrono::steady_clock::now() + total;
  do {
    EdsGetEvent();
#ifdef _WIN32
    MSG msg;
    while (PeekMessage(&msg, nullptr, 0, 0, PM_REMOVE)) {
      TranslateMessage(&msg);
      DispatchMessage(&msg);
    }
#endif
    std::this_thread::sleep_for(5ms);
  } while (std::chrono::steady_clock::now() < until);
}

void closeCamera() {
  if (camera) {
    if (sessionOpen) EdsCloseSession(camera);
    EdsRelease(camera);
  }
  camera = nullptr;
  sessionOpen = false;
  evfOn = false;
}

std::string connectOnce();

// Trên macOS, EDSDK đi qua dịch vụ ImageCapture của hệ thống: ngay sau khi cắm/bật máy, hoặc khi
// dịch vụ vừa khởi động lại, máy có thể chưa hiện trong danh sách hoặc mở phiên bị từ chối
// (0x2003). Thử lại vài lần, mỗi lần chờ và xử lý sự kiện của SDK.
std::string connect() {
  std::string lastErr;
  for (int attempt = 0; attempt < 6; ++attempt) {
    if (attempt > 0) pump(1000ms);
    try {
      return connectOnce();
    } catch (const std::exception& e) {
      lastErr = e.what();
      closeCamera();
    }
  }
  throw std::runtime_error(lastErr);
}

std::string connectOnce() {
  closeCamera();
  EdsCameraListRef list = nullptr;
  EdsUInt32 count = 0;
  EdsError err = EdsGetCameraList(&list);
  if (err == EDS_ERR_OK) err = EdsGetChildCount(list, &count);
  if (err == EDS_ERR_OK && count == 0) err = EDS_ERR_DEVICE_NOT_FOUND;
  if (err == EDS_ERR_OK) err = EdsGetChildAtIndex(list, 0, &camera);
  if (list) EdsRelease(list);
  if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err));

  EdsSetObjectEventHandler(camera, kEdsObjectEvent_All, onObjectEvent, nullptr);
  EdsSetCameraStateEventHandler(camera, kEdsStateEvent_All, onStateEvent, nullptr);

  err = EdsOpenSession(camera);
  if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err));
  sessionOpen = true;

  // Lưu ảnh về máy tính (không ghi thẻ) để lấy được ảnh ngay sau khi chụp.
  EdsUInt32 saveTo = kEdsSaveTo_Host;
  err = EdsSetPropertyData(camera, kEdsPropID_SaveTo, 0, sizeof(saveTo), &saveTo);
  if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err));
  EdsCapacity cap = {0x7FFFFFFF, 0x1000, 1};
  EdsSetCapacity(camera, cap);

  EdsDeviceInfo info;
  std::string model = "Canon";
  if (EdsGetDeviceInfo(camera, &info) == EDS_ERR_OK) model = info.szDeviceDescription;
  return model;
}

void startEvf() {
  if (evfOn) return;
  EdsUInt32 mode = 1;
  EdsSetPropertyData(camera, kEdsPropID_Evf_Mode, 0, sizeof(mode), &mode);
  EdsUInt32 device = 0;
  EdsGetPropertyData(camera, kEdsPropID_Evf_OutputDevice, 0, sizeof(device), &device);
  device |= kEdsEvfOutputDevice_PC;
  EdsError err = EdsSetPropertyData(camera, kEdsPropID_Evf_OutputDevice, 0, sizeof(device), &device);
  if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err));
  evfOn = true;
}

void stopEvf() {
  if (!evfOn || !camera) return;
  EdsUInt32 device = 0;
  EdsGetPropertyData(camera, kEdsPropID_Evf_OutputDevice, 0, sizeof(device), &device);
  device &= ~kEdsEvfOutputDevice_PC;
  EdsSetPropertyData(camera, kEdsPropID_Evf_OutputDevice, 0, sizeof(device), &device);
  evfOn = false;
}

// Lấy một khung live view (JPEG). Trả về rỗng nếu máy chưa sẵn sàng.
std::vector<uint8_t> grabEvf() {
  startEvf();
  EdsStreamRef stream = nullptr;
  EdsEvfImageRef image = nullptr;
  std::vector<uint8_t> jpeg;
  EdsError err = EdsCreateMemoryStream(0, &stream);
  if (err == EDS_ERR_OK) err = EdsCreateEvfImageRef(stream, &image);
  if (err == EDS_ERR_OK) err = EdsDownloadEvfImage(camera, image);
  if (err == EDS_ERR_OK) {
    EdsVoid* ptr = nullptr;
    EdsUInt64 len = 0;
    EdsGetPointer(stream, &ptr);
    EdsGetLength(stream, &len);
    if (ptr && len > 0) jpeg.assign(static_cast<uint8_t*>(ptr), static_cast<uint8_t*>(ptr) + len);
  }
  if (image) EdsRelease(image);
  if (stream) EdsRelease(stream);
  if (err != EDS_ERR_OK && err != EDS_ERR_OBJECT_NOTREADY) throw std::runtime_error(errStr(err));
  return jpeg;
}

std::string capture() {
  lastDownloaded.clear();
  downloadPending = true;
  EdsError err = EdsSendCommand(camera, kEdsCameraCommand_PressShutterButton, kEdsCameraCommand_ShutterButton_Completely);
  EdsSendCommand(camera, kEdsCameraCommand_PressShutterButton, kEdsCameraCommand_ShutterButton_OFF);
  if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err));
  auto until = std::chrono::steady_clock::now() + 20s;
  while (downloadPending && std::chrono::steady_clock::now() < until) pump(20ms);
  if (lastDownloaded.empty()) throw std::runtime_error("Máy ảnh không gửi ảnh về (kiểm tra lấy nét, chế độ chụp JPEG)");
  return lastDownloaded;
}

// Thông số chụp chỉnh được từ app. Helper chỉ trả mã thô của EDSDK; app đổi mã ra chữ (src/shared/camera-props.ts).
struct PropDef {
  const char* key;
  EdsPropertyID id;
};
const PropDef kProps[] = {
    {"mode", kEdsPropID_AEMode},
    {"iso", kEdsPropID_ISOSpeed},
    {"av", kEdsPropID_Av},
    {"tv", kEdsPropID_Tv},
    {"ev", kEdsPropID_ExposureCompensation},
    {"wb", kEdsPropID_WhiteBalance},
    {"kelvin", kEdsPropID_ColorTemperature},
};

std::string propsJson() {
  pump(50ms);
  std::string j = "\"props\":[";
  bool first = true;
  for (const auto& p : kProps) {
    EdsInt32 value = 0;
    if (EdsGetPropertyData(camera, p.id, 0, sizeof(value), &value) != EDS_ERR_OK) continue;
    EdsPropertyDesc desc = {};
    EdsGetPropertyDesc(camera, p.id, &desc);
    if (!first) j += ",";
    first = false;
    j += "{\"key\":\"" + std::string(p.key) + "\",\"value\":" + std::to_string(value) + ",\"options\":[";
    for (int i = 0; i < desc.numElements && i < 128; ++i) {
      if (i) j += ",";
      j += std::to_string(desc.propDesc[i]);
    }
    j += "]}";
  }
  // WhiteBalanceShift = {B/A, G/M}: "warm" là trục xanh dương/vàng, "tint" là trục xanh lá/hồng.
  EdsInt32 shift[2] = {0, 0};
  if (EdsGetPropertyData(camera, kEdsPropID_WhiteBalanceShift, 0, sizeof(shift), shift) == EDS_ERR_OK) {
    for (int axis = 0; axis < 2; ++axis) {
      if (!first) j += ",";
      first = false;
      j += std::string("{\"key\":\"") + (axis == 0 ? "warm" : "tint") + "\",\"value\":" + std::to_string(shift[axis]) + ",\"options\":[";
      for (int v = -9; v <= 9; ++v) j += (v > -9 ? "," : "") + std::to_string(v);
      j += "]}";
    }
  }
  return j + "]";
}

// Máy có thể trả "thành công" cho lệnh đổi màu mà không đổi: đọc lại tới khi thấy giá trị mới, tối đa 2 giây.
template <typename Read>
bool settled(Read read, EdsInt32 want) {
  for (int i = 0; i < 20; ++i) {
    pump(100ms);
    EdsInt32 now = 0;
    if (read(now) && now == want) return true;
  }
  return false;
}

void setProp(const std::string& key, EdsInt32 value) {
  if (key == "tint" || key == "warm") {
    const int axis = key == "warm" ? 0 : 1;
    EdsInt32 shift[2] = {0, 0};
    // Không đọc được thì dừng, kẻo ghi đè trục còn lại về 0.
    EdsError err = EdsGetPropertyData(camera, kEdsPropID_WhiteBalanceShift, 0, sizeof(shift), shift);
    if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err));
    const EdsInt32 want = value < -9 ? -9 : value > 9 ? 9 : value;
    shift[axis] = want;
    err = EdsSetPropertyData(camera, kEdsPropID_WhiteBalanceShift, 0, sizeof(shift), shift);
    if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err));
    auto read = [axis](EdsInt32& now) {
      EdsInt32 s[2] = {0, 0};
      if (EdsGetPropertyData(camera, kEdsPropID_WhiteBalanceShift, 0, sizeof(s), s) != EDS_ERR_OK) return false;
      now = s[axis];
      return true;
    };
    if (!settled(read, want)) throw std::runtime_error("Máy ảnh không đổi theo lệnh này, màu vẫn như cũ");
    return;
  }
  for (const auto& p : kProps) {
    if (key != p.key) continue;
    const bool color = key == "wb" || key == "kelvin";
    EdsInt32 before = 0;
    const bool known = color && EdsGetPropertyData(camera, p.id, 0, sizeof(before), &before) == EDS_ERR_OK;
    EdsError err = EdsSetPropertyData(camera, p.id, 0, sizeof(value), &value);
    if (err != EDS_ERR_OK && err != EDS_ERR_DEVICE_BUSY && key == "wb" && value == kEdsWhiteBalance_ColorTemp)
      throw std::runtime_error(errStr(err) + " (máy ảnh này không nhận nhiệt độ màu K, hãy dùng ô Ấm / lạnh)");
    if (err != EDS_ERR_OK) throw std::runtime_error(errStr(err) + (err == EDS_ERR_DEVICE_BUSY ? "" : " (máy ảnh không cho đổi thông số này ở chế độ chụp hiện tại)"));
    if (!color) {
      pump(100ms);
      return;
    }
    auto read = [&p](EdsInt32& now) { return EdsGetPropertyData(camera, p.id, 0, sizeof(now), &now) == EDS_ERR_OK; };
    if (settled(read, value)) return;
    if (known) EdsSetPropertyData(camera, p.id, 0, sizeof(before), &before);
    throw std::runtime_error(key == "wb" && value == kEdsWhiteBalance_ColorTemp
                                 ? "Máy ảnh này không nhận nhiệt độ màu K, đã giữ cân bằng trắng cũ. Hãy dùng ô Ấm / lạnh"
                                 : "Máy ảnh không đổi theo lệnh này, đã giữ giá trị cũ");
  }
  throw std::runtime_error("Thông số không hỗ trợ: " + key);
}

}  // namespace

int main() {
#ifdef _WIN32
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
#endif
  saveDir = fs::temp_directory_path() / "ronbooth-canon";

  EdsError err = EdsInitializeSDK();
  if (err != EDS_ERR_OK) {
    std::fprintf(stderr, "EdsInitializeSDK failed: 0x%08lX\n", static_cast<unsigned long>(err));
    return 1;
  }

  ronbooth::CommandQueue queue;
  bool running = true;
  while (running && !queue.closed()) {
    auto c = queue.pop(10ms);
    EdsGetEvent();
    if (!c) continue;
    try {
      if (c->cmd == "ping") {
        out.ok(c->id);
      } else if (c->cmd == "connect") {
        auto model = connect();
        out.ok(c->id, Responder::field("model", model));
      } else if (c->cmd == "liveview") {
        if (!sessionOpen) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto jpeg = grabEvf();
        if (jpeg.empty()) out.fail(c->id, "notready");
        else out.ok(c->id, Responder::field("jpeg", ronbooth::base64(jpeg.data(), jpeg.size())));
      } else if (c->cmd == "capture") {
        if (!sessionOpen) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto path = capture();
        out.ok(c->id, Responder::field("path", path) + ",\"temp\":true");
      } else if (c->cmd == "props") {
        if (!sessionOpen) throw std::runtime_error("Chưa kết nối máy ảnh");
        out.ok(c->id, propsJson());
      } else if (c->cmd == "set") {
        if (!sessionOpen) throw std::runtime_error("Chưa kết nối máy ảnh");
        auto key = ronbooth::jsonField(c->raw, "key");
        auto value = ronbooth::jsonField(c->raw, "value");
        if (!key || !value) throw std::runtime_error("Thiếu key hoặc value");
        setProp(*key, static_cast<EdsInt32>(std::stoll(*value)));
        out.ok(c->id, propsJson());
      } else if (c->cmd == "disconnect") {
        stopEvf();
        closeCamera();
        out.ok(c->id);
        running = false;
      } else {
        out.fail(c->id, "Lệnh không hỗ trợ: " + c->cmd);
      }
    } catch (const std::exception& e) {
      out.fail(c->id, e.what());
    }
  }

  stopEvf();
  closeCamera();
  EdsTerminateSDK();
#ifdef _WIN32
  CoUninitialize();
#endif
  return 0;
}
