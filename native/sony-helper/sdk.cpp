// Mọi lời gọi Sony Camera Remote SDK. Không dùng thư viện chuẩn C++, lý do xem sdk.h.
#include "CRSDK/CameraRemote_SDK.h"
#include "CRSDK/IDeviceCallback.h"
#include "sdk.h"

namespace SDK = SCRSDK;

namespace {

const SonyEvents* events = nullptr;

// Không dùng từ khoá `override` để tương thích nhiều phiên bản SDK; hàm nào phiên bản SDK
// không khai báo thì chỉ là hàm thừa, không gây lỗi.
class Callback : public SDK::IDeviceCallback {
 public:
  void OnConnected(SDK::DeviceConnectionVersioin) { events->connected(); }
  void OnDisconnected(CrInt32u error) { events->disconnected(error); }
  void OnCompleteDownload(CrChar* filename, CrInt32u = 0) { events->downloaded(filename); }
  void OnWarning(CrInt32u code) {
    if (code == SDK::CrNotify_Captured_Event) events->captured();
    else events->warning(code);
  }
  void OnError(CrInt32u error) { events->error(error); }
};

Callback callback;
SDK::CrDeviceHandle handle = 0;
SDK::ICrEnumCameraObjectInfo* cameras = nullptr;

// Thông số chụp chỉnh được từ app.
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
constexpr CrInt32u kPropCount = sizeof(kProps) / sizeof(kProps[0]);

// Theo đúng thứ tự của SonyItem.
struct ItemDef {
  CrInt32u code;
  SDK::CrDataType type;
};
const ItemDef kItems[] = {
    {SDK::CrDevicePropertyCode::CrDeviceProperty_S1, SDK::CrDataType_UInt16},
    {SDK::CrDevicePropertyCode::CrDeviceProperty_FocusMode, SDK::CrDataType_UInt16},
    {SDK::CrDevicePropertyCode::CrDeviceProperty_FocusIndication, SDK::CrDataType_UInt32},
    {SDK::CrDevicePropertyCode::CrDeviceProperty_StillImageStoreDestination, SDK::CrDataType_UInt16Array},
    {SDK::CrDevicePropertyCode::CrDeviceProperty_PriorityKeySettings, SDK::CrDataType_UInt32Array},
    {SDK::CrDevicePropertyCode::CrDeviceProperty_FileType, SDK::CrDataType_UInt16Array},
    {SDK::CrDevicePropertyCode::CrDeviceProperty_RAW_J_PC_Save_Image, SDK::CrDataType_UInt16Array},
};
static_assert(SonyReleased == SDK::CrLockIndicator_Unlocked && SonyPressed == SDK::CrLockIndicator_Locked, "S1");
static_assert(SonyManualFocus == SDK::CrFocus_MF, "FocusMode");
static_assert(SonySaveToPc == SDK::CrStillImageStoreDestination_HostPC, "StoreDestination");
static_assert(SonyControlPc == SDK::CrPriorityKey_PCRemote, "PriorityKey");
static_assert(SonyRawAndJpeg == SDK::CrFileType_RawJpeg, "FileType");
static_assert(SonyJpegOnly == SDK::CrPropertyRAWJPCSaveImage_JPEGOnly, "RAWJPC");

bool same(const char* a, const char* b) {
  while (*a && *a == *b) ++a, ++b;
  return *a == *b;
}

uint32_t setProperty(CrInt32u code, CrInt64u value, SDK::CrDataType type) {
  SDK::CrDeviceProperty prop;
  prop.SetCode(code);
  prop.SetCurrentValue(value);
  prop.SetValueType(type);
  return SDK::SetDeviceProperty(handle, &prop);
}

}  // namespace

extern "C" {

int sonyInit(const SonyEvents* e) {
  events = e;
  return SDK::Init() ? 1 : 0;
}

void sonyExit() { SDK::Release(); }

uint32_t sonyFind() {
  const auto err = SDK::EnumCameraObjects(&cameras);
  if (CR_FAILED(err) || !cameras) return 0;
  return cameras->GetCount();
}

const SonyChar* sonyModel() { return reinterpret_cast<const SonyChar*>(cameras->GetCameraObjectInfo(0)->GetModel()); }

uint32_t sonyConnect() {
  auto* info = const_cast<SDK::ICrCameraObjectInfo*>(cameras->GetCameraObjectInfo(0));
  return SDK::Connect(info, &callback, &handle, SDK::CrSdkControlMode_Remote, SDK::CrReconnecting_ON);
}

int sonyReady() { return handle != 0; }

void sonyDisconnect() {
  if (handle) {
    SDK::Disconnect(handle);
    SDK::ReleaseDevice(handle);
  }
  handle = 0;
  if (cameras) cameras->Release();
  cameras = nullptr;
}

uint32_t sonySaveInfo(SonyChar* dir, SonyChar* prefix) { return SDK::SetSaveInfo(handle, dir, prefix, -1); }

uint32_t sonyGet(SonyItem item, uint64_t* value) {
  CrInt32u code = kItems[item].code;
  SDK::CrDeviceProperty* props = nullptr;
  CrInt32 n = 0;
  auto err = static_cast<uint32_t>(SDK::GetSelectDeviceProperties(handle, 1, &code, &props, &n));
  if (err) return err;
  err = 0xFFFFFFFF;
  if (props && n > 0 && props[0].IsGetEnableCurrentValue()) {
    *value = props[0].GetCurrentValue();
    err = 0;
  }
  if (props) SDK::ReleaseDeviceProperties(handle, props);
  return err;
}

uint32_t sonySet(SonyItem item, uint64_t value) { return setProperty(kItems[item].code, value, kItems[item].type); }

uint32_t sonyLiveSize() {
  SDK::CrImageInfo info;
  if (CR_FAILED(SDK::GetLiveViewImageInfo(handle, &info))) return 0;
  return info.GetBufferSize();
}

uint32_t sonyLive(uint8_t* buffer, uint32_t size, const uint8_t** image) {
  SDK::CrImageDataBlock block;
  block.SetSize(size);
  block.SetData(buffer);
  if (CR_FAILED(SDK::GetLiveViewImage(handle, &block))) return 0;
  *image = block.GetImageData();
  return block.GetImageSize();
}

uint32_t sonyShutter(int down) {
  return SDK::SendCommand(handle, SDK::CrCommandId::CrCommandId_Release, down ? SDK::CrCommandParam_Down : SDK::CrCommandParam_Up);
}

uint32_t sonyProps(void (*each)(void*, const SonyProp*), void* ctx) {
  CrInt32u codes[kPropCount];
  for (CrInt32u i = 0; i < kPropCount; ++i) codes[i] = kProps[i].code;
  SDK::CrDeviceProperty* props = nullptr;
  CrInt32 n = 0;
  const auto err = SDK::GetSelectDeviceProperties(handle, kPropCount, codes, &props, &n);
  if (CR_FAILED(err)) return err;
  if (!props) return 0xFFFFFFFF;
  for (CrInt32 i = 0; i < n; ++i) {
    auto& p = props[i];
    SonyProp out{};
    for (const auto& d : kProps)
      if (d.code == p.GetCode()) out.key = d.key;
    if (!out.key || !p.IsGetEnableCurrentValue()) continue;
    const CrInt32u type = p.GetValueType();
    const int base = type & 0x0F;
    out.type = type;
    out.size = base == 1 ? 1 : base == 2 ? 2 : base == 3 ? 4 : 8;
    out.sign = (type & SDK::CrDataType::CrDataType_SignBit) != 0;
    out.current = p.GetCurrentValue();
    out.writable = p.IsSetEnableCurrentValue();
    out.values = p.GetSetValues();
    out.bytes = p.GetSetValueSize();
    if (!out.values || out.bytes == 0) {
      out.values = p.GetValues();
      out.bytes = p.GetValueSize();
    }
    if (type & SDK::CrDataType::CrDataType_RangeBit) out.bytes = 0;  // dạng khoảng: chỉ hiện giá trị hiện tại
    each(ctx, &out);
  }
  SDK::ReleaseDeviceProperties(handle, props);
  return 0;
}

uint32_t sonySetProp(const char* key, uint32_t type, uint64_t value) {
  for (const auto& d : kProps) {
    if (!same(key, d.key)) continue;
    return setProperty(d.code, value, static_cast<SDK::CrDataType>(type & ~(SDK::CrDataType::CrDataType_ArrayBit | SDK::CrDataType::CrDataType_RangeBit)));
  }
  return 0xFFFFFFFF;
}
}
