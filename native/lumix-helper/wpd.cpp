// Windows cho gửi lệnh PTP riêng của hãng qua nhóm lệnh "MTP extension" của WPD:
// https://learn.microsoft.com/windows/win32/wpd_sdk/supporting-mtp-extensions
// mingw-w64 cũ thiếu portabledeviceapi.h và wpdmtpextensions.h, nên các giao diện và mã cần dùng được khai báo tại đây.
#include "wpd.h"

#include <windows.h>
#include <objbase.h>
#include <propidl.h>
#include <portabledevicetypes.h>

#include <algorithm>
#include <condition_variable>
#include <cstdio>
#include <cwctype>
#include <deque>
#include <mutex>
#include <stdexcept>

// Không để trong namespace ẩn danh: trình biên dịch sẽ thấy không có lớp nào cài đặt các giao diện này và bỏ luôn lời gọi.
namespace wpd {
// Thứ tự hàm phải đúng như portabledeviceapi.h.
struct DeviceManager : IUnknown {
  virtual HRESULT STDMETHODCALLTYPE GetDevices(LPWSTR* ids, DWORD* count) = 0;
  virtual HRESULT STDMETHODCALLTYPE RefreshDeviceList() = 0;
  virtual HRESULT STDMETHODCALLTYPE GetDeviceFriendlyName(LPCWSTR id, WCHAR* name, DWORD* chars) = 0;
  virtual HRESULT STDMETHODCALLTYPE GetDeviceDescription(LPCWSTR id, WCHAR* text, DWORD* chars) = 0;
};
struct EventCallback : IUnknown {
  virtual HRESULT STDMETHODCALLTYPE OnEvent(IPortableDeviceValues* params) = 0;
};
struct Device : IUnknown {
  virtual HRESULT STDMETHODCALLTYPE Open(LPCWSTR id, IPortableDeviceValues* client) = 0;
  virtual HRESULT STDMETHODCALLTYPE SendCommand(const DWORD flags, IPortableDeviceValues* params, IPortableDeviceValues** results) = 0;
  virtual HRESULT STDMETHODCALLTYPE Content(IUnknown** content) = 0;
  virtual HRESULT STDMETHODCALLTYPE Capabilities(IUnknown** capabilities) = 0;
  virtual HRESULT STDMETHODCALLTYPE Cancel() = 0;
  virtual HRESULT STDMETHODCALLTYPE Close() = 0;
  virtual HRESULT STDMETHODCALLTYPE Advise(const DWORD flags, EventCallback* callback, IPortableDeviceValues* params, LPWSTR* cookie) = 0;
  virtual HRESULT STDMETHODCALLTYPE Unadvise(LPCWSTR cookie) = 0;
};
}  // namespace wpd

namespace {

using wpd::Device;
using wpd::DeviceManager;
using wpd::EventCallback;

// ---------- Khai báo WPD ----------

const CLSID kDeviceManagerClass = {0x0af10cec, 0x2ecd, 0x4b92, {0x95, 0x81, 0x34, 0xf6, 0xae, 0x06, 0x37, 0xf3}};
const CLSID kDeviceClass = {0x728a21c5, 0x3d9e, 0x48d7, {0x98, 0x10, 0x86, 0x48, 0x48, 0xf0, 0xf4, 0x04}};
const CLSID kValuesClass = {0x0c15d503, 0xd017, 0x47ce, {0x90, 0x16, 0x7b, 0x3f, 0x97, 0x87, 0x21, 0xcc}};
const CLSID kCollectionClass = {0x08a99e2f, 0x6d6d, 0x4b80, {0xaf, 0x5a, 0xba, 0xf2, 0xbc, 0xbe, 0x4c, 0xb9}};
const IID kManagerIid = {0xa1567595, 0x4c2f, 0x4574, {0xa6, 0xfa, 0xec, 0xef, 0x91, 0x7b, 0x9a, 0x40}};
const IID kDeviceIid = {0x625e2df8, 0x6392, 0x4cf0, {0x9a, 0xd1, 0x3c, 0xfa, 0x5f, 0x17, 0x77, 0x5c}};
const IID kValuesIid = {0x6848f6f2, 0x3155, 0x4f86, {0xb6, 0xf5, 0x26, 0x3e, 0xee, 0xab, 0x31, 0x43}};
const IID kCollectionIid = {0x89b2e422, 0x4f1b, 0x4316, {0xbc, 0xef, 0xa4, 0x4a, 0xfe, 0xa8, 0x3e, 0xb3}};
const IID kCallbackIid = {0xa8792a31, 0xf385, 0x493c, {0xa8, 0x93, 0x40, 0xf6, 0x4e, 0xb4, 0x5f, 0x6e}};

constexpr GUID kClient = {0x204D9F0C, 0x2292, 0x4080, {0x9F, 0x42, 0x40, 0x66, 0x4E, 0x70, 0xF8, 0x59}};
constexpr GUID kCommon = {0xF0422A9C, 0x5DC8, 0x4440, {0xB5, 0xBD, 0x5D, 0xF2, 0x88, 0x35, 0x65, 0x8A}};
constexpr GUID kMtp = {0x4d545058, 0x1a2e, 0x4106, {0xa3, 0x57, 0x77, 0x1e, 0x08, 0x19, 0xfc, 0x56}};
const PROPERTYKEY kClientName = {kClient, 2}, kClientMajor = {kClient, 3}, kClientMinor = {kClient, 4}, kClientRevision = {kClient, 5};
const PROPERTYKEY kCategory = {kCommon, 1001}, kCommandId = {kCommon, 1002}, kResult = {kCommon, 1003};
enum : DWORD { ExecNoData = 12, ExecRead = 13, ExecWrite = 14, ReadData = 15, WriteData = 16, EndTransfer = 17 };
const PROPERTYKEY kOpCode = {kMtp, 1001}, kOpParams = {kMtp, 1002}, kResponse = {kMtp, 1003}, kContext = {kMtp, 1006}, kTotalSize = {kMtp, 1007},
                  kToRead = {kMtp, 1008}, kToWrite = {kMtp, 1010}, kData = {kMtp, 1012}, kBestChunk = {kMtp, 1013};
const PROPERTYKEY kEventId = {{0x15AB1953, 0xF817, 0x4FEF, {0xA9, 0x21, 0x56, 0x76, 0xE8, 0x38, 0xF6, 0xE0}}, 3};
const PROPERTYKEY kEventParams = {{0x4d545058, 0xef88, 0x4e4d, {0x95, 0xc3, 0x4f, 0x32, 0x7f, 0x72, 0x8a, 0x96}}, 1011};
// Sự kiện riêng của hãng: 16 bit cao của Data1 là mã sự kiện, phần còn lại cố định.
const GUID kVendorEvent = {0, 0x5738, 0x4ff2, {0x84, 0x45, 0xbe, 0x31, 0x26, 0x69, 0x10, 0x59}};

// ---------- Tiện ích COM ----------

template <class T>
class Com {
 public:
  Com() = default;
  Com(const Com&) = delete;
  Com& operator=(const Com&) = delete;
  ~Com() { reset(); }
  void reset() {
    if (p_) p_->Release();
    p_ = nullptr;
  }
  T** out() {
    reset();
    return &p_;
  }
  T* get() const { return p_; }
  T* operator->() const { return p_; }
  explicit operator bool() const { return p_ != nullptr; }

 private:
  T* p_ = nullptr;
};

struct WStr {
  LPWSTR p = nullptr;
  WStr() = default;
  WStr(const WStr&) = delete;
  WStr& operator=(const WStr&) = delete;
  ~WStr() { CoTaskMemFree(p); }
};

std::string hexHr(HRESULT hr) {
  char b[16];
  std::snprintf(b, sizeof b, "0x%08lX", static_cast<unsigned long>(hr));
  return b;
}

bool unplugged(HRESULT hr) {
  return hr == HRESULT_FROM_WIN32(ERROR_DEVICE_NOT_CONNECTED) || hr == HRESULT_FROM_WIN32(ERROR_GEN_FAILURE) || hr == HRESULT_FROM_WIN32(ERROR_NOT_FOUND) ||
         hr == HRESULT_FROM_WIN32(ERROR_DEVICE_REMOVED) || hr == HRESULT_FROM_WIN32(ERROR_NO_SUCH_DEVICE);
}

void check(HRESULT hr, const char* what) {
  if (SUCCEEDED(hr)) return;
  if (unplugged(hr)) throw std::runtime_error("Mất kết nối với máy Lumix. Kiểm tra cáp USB rồi bấm Kết nối lại");
  throw std::runtime_error(std::string("Lỗi máy Lumix khi ") + what + " " + hexHr(hr));
}

std::string utf8(const std::wstring& w) {
  const int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
  std::string s(n, '\0');
  if (n) WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), s.data(), n, nullptr, nullptr);
  return s;
}

template <class T>
void create(const CLSID& cls, const IID& iid, Com<T>& out, const char* what) {
  check(CoCreateInstance(cls, nullptr, CLSCTX_INPROC_SERVER, iid, reinterpret_cast<void**>(out.out())), what);
}

// ---------- Sự kiện ----------

/** WPD gọi OnEvent trên luồng riêng, nên sự kiện được xếp hàng cho luồng chính. */
class Events final : public EventCallback {
 public:
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid, void** out) override {
    if (!out) return E_POINTER;
    if (!IsEqualIID(iid, IID_IUnknown) && !IsEqualIID(iid, kCallbackIid)) {
      *out = nullptr;
      return E_NOINTERFACE;
    }
    *out = static_cast<EventCallback*>(this);
    AddRef();
    return S_OK;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&refs_); }
  ULONG STDMETHODCALLTYPE Release() override {
    const LONG n = InterlockedDecrement(&refs_);
    if (n == 0) delete this;
    return n;
  }
  HRESULT STDMETHODCALLTYPE OnEvent(IPortableDeviceValues* values) override {
    GUID id;
    if (!values || FAILED(values->GetGuidValue(kEventId, &id))) return S_OK;
    PtpEvent e;
    e.code = static_cast<uint16_t>(id.Data1 >> 16);
    id.Data1 = 0;
    if (!IsEqualGUID(id, kVendorEvent)) return S_OK;
    Com<IPortableDevicePropVariantCollection> params;
    DWORD n = 0;
    if (SUCCEEDED(values->GetIPortableDevicePropVariantCollectionValue(kEventParams, params.out())) && params && SUCCEEDED(params->GetCount(&n)) && n) {
      PROPVARIANT v;
      PropVariantInit(&v);
      if (SUCCEEDED(params->GetAt(0, &v)) && (v.vt == VT_UI4 || v.vt == VT_I4)) e.param = v.ulVal;
      PropVariantClear(&v);
    }
    std::lock_guard<std::mutex> l(mu_);
    q_.push_back(e);
    cv_.notify_all();
    return S_OK;
  }
  std::optional<PtpEvent> pop(std::chrono::milliseconds wait) {
    std::unique_lock<std::mutex> l(mu_);
    if (!cv_.wait_for(l, wait, [this] { return !q_.empty(); })) return std::nullopt;
    const auto e = q_.front();
    q_.pop_front();
    return e;
  }

 private:
  ~Events() = default;
  LONG refs_ = 1;
  std::mutex mu_;
  std::condition_variable cv_;
  std::deque<PtpEvent> q_;
};

// ---------- Kết nối ----------

class WpdLink final : public PtpLink {
 public:
  ~WpdLink() override { close(); }

  std::string open() override {
    close();
    Com<DeviceManager> mgr;
    create(kDeviceManagerClass, kManagerIid, mgr, "mở dịch vụ máy ảnh của Windows");
    mgr->RefreshDeviceList();
    const std::wstring id = findLumix(mgr.get());
    if (id.empty())
      throw std::runtime_error("Không tìm thấy máy Lumix. Kiểm tra cáp USB, bật máy và chọn chế độ USB là PC(Tether) trên máy ảnh");

    Com<IPortableDeviceValues> client;
    create(kValuesClass, kValuesIid, client, "chuẩn bị kết nối");
    client->SetStringValue(kClientName, L"RonBooth");
    client->SetUnsignedIntegerValue(kClientMajor, 1);
    client->SetUnsignedIntegerValue(kClientMinor, 0);
    client->SetUnsignedIntegerValue(kClientRevision, 0);
    create(kDeviceClass, kDeviceIid, dev_, "chuẩn bị kết nối");
    const HRESULT hr = dev_->Open(id.c_str(), client.get());
    if (FAILED(hr)) {
      dev_.reset();
      if (hr == E_ACCESSDENIED || hr == HRESULT_FROM_WIN32(ERROR_BUSY) || hr == HRESULT_FROM_WIN32(ERROR_SHARING_VIOLATION))
        throw std::runtime_error("Máy Lumix đang bị phần mềm khác giữ (LUMIX Tether, LUMIX Webcam, Lightroom). Hãy tắt chúng rồi thử lại");
      check(hr, "kết nối");
    }
    events_ = new Events();
    WStr cookie;
    if (SUCCEEDED(dev_->Advise(0, events_, nullptr, &cookie.p)) && cookie.p) cookie_ = cookie.p;
    return name(mgr.get(), id);
  }

  void close() override {
    if (dev_) {
      if (!cookie_.empty()) dev_->Unadvise(cookie_.c_str());
      dev_->Close();
    }
    cookie_.clear();
    dev_.reset();
    if (events_) events_->Release();
    events_ = nullptr;
  }

  bool ready() const override { return static_cast<bool>(dev_); }

  PtpReply run(uint16_t op, const std::vector<uint32_t>& params) override {
    PtpReply r;
    Com<IPortableDeviceValues> out;
    send(*start(ExecNoData, op, params), out, "gửi lệnh");
    r.code = response(out);
    return r;
  }

  PtpReply read(uint16_t op, const std::vector<uint32_t>& params) override {
    PtpReply r;
    Com<IPortableDeviceValues> out;
    send(*start(ExecRead, op, params), out, "gửi lệnh");
    const Transfer t(*this, out);
    const uint64_t total = number(out, kTotalSize);
    // Phải đọc hết số byte máy báo, nếu không máy ảnh và driver sẽ lệch nhịp.
    const auto chunk = static_cast<DWORD>(std::max<uint64_t>(number(out, kBestChunk), 256 * 1024));
    r.data.reserve(static_cast<size_t>(std::min<uint64_t>(total, 256u << 20)));
    std::vector<BYTE> scratch(static_cast<size_t>(std::min<uint64_t>(total, chunk)));
    while (r.data.size() < total) {
      const auto want = static_cast<DWORD>(std::min<uint64_t>(total - r.data.size(), chunk));
      auto in = command(ReadData);
      (*in)->SetStringValue(kContext, t.id());
      check((*in)->SetBufferValue(kData, scratch.data(), want), "đọc dữ liệu");
      (*in)->SetUnsignedIntegerValue(kToRead, want);
      send(*in, out, "đọc dữ liệu");
      BYTE* data = nullptr;
      DWORD got = 0;
      check(out->GetBufferValue(kData, &data, &got), "đọc dữ liệu");
      r.data.insert(r.data.end(), data, data + got);
      CoTaskMemFree(data);
      if (!got) break;
    }
    r.code = t.finish();
    return r;
  }

  PtpReply write(uint16_t op, const std::vector<uint32_t>& params, const std::vector<uint8_t>& data) override {
    PtpReply r;
    Com<IPortableDeviceValues> out;
    auto first = start(ExecWrite, op, params);
    (*first)->SetUnsignedLargeIntegerValue(kTotalSize, data.size());
    send(*first, out, "gửi lệnh");
    const Transfer t(*this, out);
    auto in = command(WriteData);
    (*in)->SetStringValue(kContext, t.id());
    (*in)->SetUnsignedIntegerValue(kToWrite, static_cast<ULONG>(data.size()));
    check((*in)->SetBufferValue(kData, const_cast<BYTE*>(data.data()), static_cast<DWORD>(data.size())), "gửi dữ liệu");
    send(*in, out, "gửi dữ liệu");
    r.code = t.finish();
    return r;
  }

  std::optional<PtpEvent> event(std::chrono::milliseconds wait) override {
    if (!events_) return std::nullopt;
    return events_->pop(wait);
  }

 private:
  using Values = std::unique_ptr<Com<IPortableDeviceValues>>;

  /** Một lượt truyền dữ liệu. Luôn đóng lượt, kể cả khi lỗi giữa chừng, để lệnh sau còn chạy được. */
  class Transfer {
   public:
    Transfer(WpdLink& link, Com<IPortableDeviceValues>& first) : link_(link) {
      check(first->GetStringValue(kContext, &id_.p), "bắt đầu truyền dữ liệu");
    }
    ~Transfer() {
      if (!done_) try {
          finish();
        } catch (...) {
        }
    }
    LPCWSTR id() const { return id_.p; }
    uint16_t finish() const {
      done_ = true;
      auto in = link_.command(EndTransfer);
      (*in)->SetStringValue(kContext, id_.p);
      Com<IPortableDeviceValues> out;
      link_.send(*in, out, "kết thúc truyền dữ liệu");
      return response(out);
    }

   private:
    WpdLink& link_;
    WStr id_;
    mutable bool done_ = false;
  };

  static std::wstring findLumix(DeviceManager* mgr) {
    DWORD n = 0;
    if (FAILED(mgr->GetDevices(nullptr, &n)) || n == 0) return {};
    std::vector<LPWSTR> ids(n, nullptr);
    std::wstring found;
    if (SUCCEEDED(mgr->GetDevices(ids.data(), &n))) {
      for (LPWSTR p : ids) {
        if (!p) continue;
        std::wstring s = p;
        std::transform(s.begin(), s.end(), s.begin(), [](wchar_t c) { return static_cast<wchar_t>(std::towlower(c)); });
        if (found.empty() && s.find(L"vid_04da") != std::wstring::npos) found = p;
      }
    }
    for (LPWSTR p : ids) CoTaskMemFree(p);
    return found;
  }

  static std::string name(DeviceManager* mgr, const std::wstring& id) {
    using Fn = HRESULT (STDMETHODCALLTYPE DeviceManager::*)(LPCWSTR, WCHAR*, DWORD*);
    for (Fn fn : {static_cast<Fn>(&DeviceManager::GetDeviceFriendlyName), static_cast<Fn>(&DeviceManager::GetDeviceDescription)}) {
      WCHAR buf[256] = {};
      DWORD n = 255;
      if (SUCCEEDED((mgr->*fn)(id.c_str(), buf, &n)) && buf[0]) return utf8(buf);
    }
    return "Lumix";
  }

  Values command(DWORD id) const {
    auto v = std::make_unique<Com<IPortableDeviceValues>>();
    create(kValuesClass, kValuesIid, *v, "tạo lệnh");
    check((*v)->SetGuidValue(kCategory, kMtp), "tạo lệnh");
    check((*v)->SetUnsignedIntegerValue(kCommandId, id), "tạo lệnh");
    return v;
  }

  Values start(DWORD id, uint16_t op, const std::vector<uint32_t>& params) const {
    auto v = command(id);
    check((*v)->SetUnsignedIntegerValue(kOpCode, op), "tạo lệnh");
    Com<IPortableDevicePropVariantCollection> list;
    create(kCollectionClass, kCollectionIid, list, "tạo lệnh");
    for (uint32_t p : params) {
      PROPVARIANT x;
      PropVariantInit(&x);
      x.vt = VT_UI4;
      x.ulVal = p;
      check(list->Add(&x), "tạo lệnh");
    }
    check((*v)->SetIPortableDevicePropVariantCollectionValue(kOpParams, list.get()), "tạo lệnh");
    return v;
  }

  void send(const Com<IPortableDeviceValues>& in, Com<IPortableDeviceValues>& out, const char* what) const {
    if (!dev_) throw std::runtime_error("Chưa kết nối máy ảnh");
    check(dev_->SendCommand(0, in.get(), out.out()), what);
    HRESULT hr = S_OK;
    check(out->GetErrorValue(kResult, &hr), what);
    check(hr, what);
  }

  static uint64_t number(const Com<IPortableDeviceValues>& v, const PROPERTYKEY& key) {
    PROPVARIANT x;
    PropVariantInit(&x);
    if (FAILED(v->GetValue(key, &x))) return 0;
    const uint64_t n = x.vt == VT_UI8 ? x.uhVal.QuadPart : x.vt == VT_UI4 ? x.ulVal : 0;
    PropVariantClear(&x);
    return n;
  }

  static uint16_t response(const Com<IPortableDeviceValues>& v) { return static_cast<uint16_t>(number(v, kResponse)); }

  Com<Device> dev_;
  Events* events_ = nullptr;
  std::wstring cookie_;
};

}  // namespace

std::unique_ptr<PtpLink> makeWpdLink() { return std::make_unique<WpdLink>(); }
