// ronbooth-lumix-helper: điều khiển máy Panasonic Lumix qua USB trên Windows, không cần SDK hay driver của hãng.
// Nói chuyện với RonBooth qua stdin/stdout theo native/common/protocol.hpp.
//
// Lệnh hỗ trợ: connect, liveview, capture, disconnect, ping, props, set
//
// Yêu cầu trên máy ảnh: chế độ USB là "PC(Tether)", chất lượng ảnh JPEG hoặc RAW+JPEG.

#ifdef LUMIX_SIM
#include "sim.h"  // máy ảnh giả lập, để thử app trên máy không có Windows
#else
#include <windows.h>
#include <objbase.h>
#include "wpd.h"
#endif

#include <chrono>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <stdexcept>
#include <string>

#include "lumix.h"
#include "../common/protocol.hpp"

using namespace std::chrono_literals;
namespace fs = std::filesystem;
using ronbooth::Responder;

namespace {

fs::path saveDir;

/** Ghi lại diễn biến (trong thư mục tạm ronbooth-lumix) để tìm lỗi khi máy ảnh không chạy. */
void note(const std::string& text) {
  static const auto start = std::chrono::steady_clock::now();
  std::ofstream f(saveDir / "nhat-ky.txt", std::ios::app);
  f << std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - start).count() << " ms  " << text << "\n";
}

std::string save(const std::vector<uint8_t>& jpeg) {
  static int count = 0;
  const auto stamp = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
  const fs::path file = saveDir / ("RB" + std::to_string(stamp) + "-" + std::to_string(++count) + ".jpg");
  std::ofstream f(file, std::ios::binary);
  f.write(reinterpret_cast<const char*>(jpeg.data()), static_cast<std::streamsize>(jpeg.size()));
  f.close();
  if (!f) throw std::runtime_error("Không ghi được ảnh vào ổ đĩa. Kiểm tra ổ còn chỗ trống");
  return file.u8string();
}

}  // namespace

int main() {
#ifdef LUMIX_SIM
  auto link = std::make_unique<SimLink>();
#else
  CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  auto link = makeWpdLink();
#endif
  saveDir = fs::temp_directory_path() / "ronbooth-lumix";
  std::error_code ec;
  fs::create_directories(saveDir, ec);
  // Giữ nhật ký của các lần chạy trước (app tự mở lại helper sau khi lỗi), chỉ xoá khi file quá lớn.
  if (const auto size = fs::file_size(saveDir / "nhat-ky.txt", ec); !ec && size > 1'000'000) fs::remove(saveDir / "nhat-ky.txt", ec);
  note("===== helper Lumix bản 2 khởi động, giờ hệ thống " + std::to_string(std::time(nullptr)));

  Responder out;
  Lumix cam(*link, note);
  ronbooth::CommandQueue queue;
  auto lastLive = std::chrono::steady_clock::now();
  const auto need = [&] {
    if (!cam.ready()) throw std::runtime_error("Chưa kết nối máy ảnh");
  };

  bool running = true;
  while (running && !queue.closed()) {
    auto c = queue.pop(50ms);
    if (!c) {
      // App ngừng xin hình: tắt xem trước cho máy đỡ nóng và đỡ hao pin.
      if (cam.liveOn() && std::chrono::steady_clock::now() - lastLive > 5s) {
        try {
          cam.stopLiveView();
        } catch (const std::exception& e) {
          note(e.what());
        }
      }
      continue;
    }
    try {
      if (c->cmd == "ping") {
        out.ok(c->id);
      } else if (c->cmd == "connect") {
        out.ok(c->id, Responder::field("model", cam.connect()));
      } else if (c->cmd == "liveview") {
        need();
        lastLive = std::chrono::steady_clock::now();
        const auto jpeg = cam.liveView();
        if (jpeg.empty()) out.fail(c->id, "notready");
        else out.ok(c->id, Responder::field("jpeg", ronbooth::base64(jpeg.data(), jpeg.size())));
      } else if (c->cmd == "capture") {
        need();
        out.ok(c->id, Responder::field("path", save(cam.capture())) + ",\"temp\":true");
      } else if (c->cmd == "props") {
        need();
        out.ok(c->id, cam.props());
      } else if (c->cmd == "set") {
        need();
        const auto key = ronbooth::jsonField(c->raw, "key");
        const auto value = ronbooth::jsonField(c->raw, "value");
        if (!key || !value) throw std::runtime_error("Thiếu key hoặc value");
        cam.setProp(*key, std::stoll(*value));
        out.ok(c->id, cam.props());
      } else if (c->cmd == "disconnect") {
        cam.disconnect();
        out.ok(c->id);
        running = false;
      } else {
        out.fail(c->id, "Lệnh không hỗ trợ: " + c->cmd);
      }
    } catch (const std::exception& e) {
      if (c->cmd != "liveview") note(c->cmd + " lỗi: " + e.what());
      out.fail(c->id, e.what());
    }
  }

  cam.disconnect();
#ifndef LUMIX_SIM
  link.reset();
  CoUninitialize();
#endif
  return 0;
}
