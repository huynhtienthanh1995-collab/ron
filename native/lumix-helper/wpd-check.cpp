// Chạy trên Windows thật (GitHub Actions) khi không có máy ảnh: kiểm tra các mã lớp, mã giao diện và
// thứ tự hàm khai báo trong wpd.cpp có khớp với WPD của Windows không.
#include "wpd.cpp"

int main() {
  CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  int bad = 0;
  const auto expect = [&](bool ok, const char* what) {
    std::printf("%s %s\n", ok ? "ok " : "LỖI", what);
    bad += !ok;
  };
  try {
    Com<DeviceManager> mgr;
    create(kDeviceManagerClass, kManagerIid, mgr, "DeviceManager");
    DWORD n = 0;
    expect(SUCCEEDED(mgr->RefreshDeviceList()) && SUCCEEDED(mgr->GetDevices(nullptr, &n)), "danh sách thiết bị");

    Com<IPortableDeviceValues> v;
    create(kValuesClass, kValuesIid, v, "Values");
    Com<IPortableDevicePropVariantCollection> c;
    create(kCollectionClass, kCollectionIid, c, "Collection");
    PROPVARIANT p;
    PropVariantInit(&p);
    p.vt = VT_UI4;
    p.ulVal = 0xC108;
    DWORD count = 0;
    expect(SUCCEEDED(c->Add(&p)) && SUCCEEDED(c->GetCount(&count)) && count == 1, "tham số lệnh");

    // Dựng một sự kiện như driver gửi, đưa qua Events rồi đọc lại.
    GUID id = kVendorEvent;
    id.Data1 = 0xC1080000;
    v->SetGuidValue(kEventId, id);
    v->SetIPortableDevicePropVariantCollectionValue(kEventParams, c.get());
    auto* events = new Events();
    events->OnEvent(v.get());
    const auto e = events->pop(std::chrono::milliseconds(0));
    expect(e && e->code == 0xC108 && e->param == 0xC108, "sự kiện của hãng");
    events->Release();

    BYTE raw[3] = {1, 2, 3}, *back = nullptr;
    DWORD got = 0;
    expect(SUCCEEDED(v->SetBufferValue(kData, raw, 3)) && SUCCEEDED(v->GetBufferValue(kData, &back, &got)) && got == 3 && back[2] == 3, "bộ đệm dữ liệu");
    CoTaskMemFree(back);
    HRESULT hr = S_OK;
    expect(SUCCEEDED(v->SetErrorValue(kResult, E_FAIL)) && SUCCEEDED(v->GetErrorValue(kResult, &hr)) && hr == E_FAIL, "mã lỗi");

    Com<Device> dev;
    create(kDeviceClass, kDeviceIid, dev, "Device");
    expect(FAILED(dev->Open(L"\\\\?\\usb#vid_04da&pid_2382#khong-co", v.get())), "mở máy không tồn tại thì báo lỗi");
    try {
      makeWpdLink()->open();
      expect(false, "không có máy ảnh");
    } catch (const std::exception& x) {
      expect(std::string(x.what()).find("PC(Tether)") != std::string::npos, "không có máy ảnh");
    }
  } catch (const std::exception& x) {
    expect(false, x.what());
  }
  CoUninitialize();
  return bad != 0;
}
