// Kiểm thử phần điều khiển Lumix với máy ảnh giả lập (sim.h).
#include <cstdio>
#include <functional>
#include <stdexcept>
#include <string>

#include "lumix.h"
#include "sim.h"

namespace {
int failed = 0;
#define CHECK(x) \
  do { \
    if (!(x)) ++failed, std::printf("LỖI dòng %d: %s\n", __LINE__, #x); \
  } while (0)

LumixTiming fast() {
  using ms = std::chrono::milliseconds;
  LumixTiming t;
  t.shot = ms(300), t.afterRaw = ms(60), t.scanAfter = ms(40), t.busy = ms(60), t.step = ms(4);
  return t;
}

std::string errorOf(const std::function<void()>& f) {
  try {
    f();
  } catch (const std::exception& e) {
    return e.what();
  }
  return "";
}
bool has(const std::string& s, const char* part) { return s.find(part) != std::string::npos; }

struct Rig {
  SimLink sim;
  Lumix cam{sim, {}, fast()};
};
}  // namespace

int main() {
  {  // Có thẻ nhớ: chụp liên tiếp được, không đổi cài đặt trên máy, không xoá ảnh trên thẻ
    Rig r;
    CHECK(r.cam.connect() == "DC-S5M2X");
    CHECK(r.sim.target == 0);
    for (int i = 0; i < 3; ++i) CHECK(r.cam.capture() == r.sim.photo);
    CHECK(r.sim.deleted.empty());
  }
  {  // Không có thẻ: gửi thẳng về máy tính, xoá bộ nhớ tạm, trả lại cài đặt khi ngắt
    Rig r;
    r.sim.card = false;
    r.cam.connect();
    CHECK(r.sim.target == 1);
    CHECK(r.cam.capture() == r.sim.photo);
    r.sim.next = 5;  // máy dùng lại số cũ cho ảnh sau
    CHECK(r.cam.capture() == r.sim.photo);
    CHECK(r.sim.deleted.size() == 2);
    r.cam.disconnect();
    CHECK(r.sim.target == 0 && !r.cam.ready());
  }
  {  // RAW+JPEG lấy JPEG; chỉ RAW thì báo rõ
    Rig r;
    r.sim.raw = true;
    r.cam.connect();
    CHECK(r.cam.capture() == r.sim.photo);
    r.sim.rawOnly = true;
    CHECK(has(errorOf([&] { r.cam.capture(); }), "RAW"));
  }
  {  // Windows không chuyển sự kiện của máy ảnh: tự dò ảnh mới trên thẻ
    Rig r;
    r.sim.sendEvents = false;
    r.cam.connect();
    CHECK(r.cam.capture() == r.sim.photo);
    CHECK(r.cam.capture() == r.sim.photo);
  }
  {  // Máy bận, hoặc không cho chụp khi đang xem trước
    Rig r;
    r.sim.busyShots = 2;
    r.sim.liveBlocksShot = true;
    r.cam.connect();
    CHECK(!r.cam.liveView().empty());
    CHECK(r.cam.capture() == r.sim.photo);
    CHECK(!r.cam.liveView().empty());
  }
  {  // Xem trước: chọn cỡ lớn nhất, cắt đúng ảnh JPEG, tự bật lại khi máy tắt
    Rig r;
    r.cam.connect();
    const auto f = r.cam.liveView();
    CHECK(f.size() == 8 && f[0] == 0xFF && f[1] == 0xD8 && f[7] == 0xD9);
    CHECK(r.sim.liveSize.size() == 16 && r.sim.liveSize[8] == 0x00 && r.sim.liveSize[9] == 0x03);  // cao 768
    r.sim.live = false;
    for (int i = 0; i < 10; ++i) CHECK(r.cam.liveView().empty());
    CHECK(!r.cam.liveView().empty());
    r.cam.stopLiveView();
    CHECK(!r.sim.live);
  }
  {  // Thông báo lỗi
    Rig r;
    r.sim.tether = false;
    CHECK(has(errorOf([&] { r.cam.connect(); }), "PC(Tether)"));
    CHECK(!r.cam.ready());
    Rig f;
    f.sim.focusOk = false;
    f.cam.connect();
    CHECK(has(errorOf([&] { f.cam.capture(); }), "nét"));
    f.sim.gone = true;
    CHECK(has(errorOf([&] { f.cam.capture(); }), "Mất kết nối"));
    CHECK(errorOf([&] { f.cam.disconnect(); }).empty());
  }
  {  // Thông số chụp
    Rig r;
    r.cam.connect();
    const auto p = r.cam.props();
    CHECK(has(p, "{\"key\":\"iso\",\"value\":400,\"writable\":true,\"options\":[4294967295,100,200,400]}"));
    CHECK(has(p, "\"key\":\"ev\",\"value\":32769"));
    CHECK(has(p, "\"key\":\"kelvin\",\"value\":5500"));
    r.cam.setProp("iso", 200);
    r.cam.setProp("av", 28);
    CHECK(has(r.cam.props(), "\"iso\",\"value\":200") && has(r.cam.props(), "\"av\",\"value\":28"));
    CHECK(!errorOf([&] { r.cam.setProp("khac", 1); }).empty());
  }
  std::printf(failed ? "%d lỗi\n" : "Đạt\n", failed);
  return failed != 0;
}
