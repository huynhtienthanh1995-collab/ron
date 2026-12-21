// Giao thức JSON-lines giữa RonBooth (Electron) và chương trình điều khiển máy ảnh.
// Mỗi dòng stdin là một lệnh: {"id":1,"cmd":"connect"}
// Mỗi dòng stdout là một phản hồi: {"id":1,"ok":true,...} hoặc {"id":1,"ok":false,"error":"..."}
// Chỉ phụ thuộc thư viện chuẩn C++17.
#pragma once

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <deque>
#include <iostream>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace ronbooth {

struct Command {
  long long id = 0;
  std::string cmd;
  std::string raw;  // cả dòng lệnh, để đọc thêm tham số (key, value…)
};

// Lấy giá trị của một khoá trong JSON phẳng (đủ dùng cho lệnh đơn giản của app).
inline std::optional<std::string> jsonField(const std::string& line, const std::string& key) {
  const std::string needle = "\"" + key + "\"";
  auto p = line.find(needle);
  if (p == std::string::npos) return std::nullopt;
  p = line.find(':', p + needle.size());
  if (p == std::string::npos) return std::nullopt;
  ++p;
  while (p < line.size() && (line[p] == ' ' || line[p] == '\t')) ++p;
  if (p >= line.size()) return std::nullopt;
  if (line[p] == '"') {
    auto e = line.find('"', p + 1);
    if (e == std::string::npos) return std::nullopt;
    return line.substr(p + 1, e - p - 1);
  }
  auto e = line.find_first_of(",}", p);
  return line.substr(p, e == std::string::npos ? std::string::npos : e - p);
}

inline std::optional<Command> parseCommand(const std::string& line) {
  auto id = jsonField(line, "id");
  auto cmd = jsonField(line, "cmd");
  if (!id || !cmd) return std::nullopt;
  Command c;
  try {
    c.id = std::stoll(*id);
  } catch (...) {
    return std::nullopt;
  }
  c.cmd = *cmd;
  c.raw = line;
  return c;
}

inline std::string jsonEscape(const std::string& s) {
  std::string o;
  o.reserve(s.size() + 8);
  for (unsigned char ch : s) {
    switch (ch) {
      case '"': o += "\\\""; break;
      case '\\': o += "\\\\"; break;
      case '\n': o += "\\n"; break;
      case '\r': o += "\\r"; break;
      case '\t': o += "\\t"; break;
      default:
        if (ch < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof buf, "\\u%04x", ch);
          o += buf;
        } else {
          o += static_cast<char>(ch);
        }
    }
  }
  return o;
}

inline std::string base64(const uint8_t* data, size_t len) {
  static const char* T = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  size_t i = 0;
  for (; i + 2 < len; i += 3) {
    uint32_t n = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    out += T[(n >> 18) & 63];
    out += T[(n >> 12) & 63];
    out += T[(n >> 6) & 63];
    out += T[n & 63];
  }
  if (i < len) {
    uint32_t n = data[i] << 16;
    if (i + 1 < len) n |= data[i + 1] << 8;
    out += T[(n >> 18) & 63];
    out += T[(n >> 12) & 63];
    out += (i + 1 < len) ? T[(n >> 6) & 63] : '=';
    out += '=';
  }
  return out;
}

// Ghi phản hồi ra stdout (an toàn khi gọi từ nhiều luồng).
class Responder {
 public:
  Responder() {
#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY);
#endif
  }
  void ok(long long id, const std::string& extraFields = "") {
    write("{\"id\":" + std::to_string(id) + ",\"ok\":true" + (extraFields.empty() ? "" : "," + extraFields) + "}");
  }
  void fail(long long id, const std::string& error) {
    write("{\"id\":" + std::to_string(id) + ",\"ok\":false,\"error\":\"" + jsonEscape(error) + "\"}");
  }
  static std::string field(const std::string& key, const std::string& value) {
    return "\"" + key + "\":\"" + jsonEscape(value) + "\"";
  }

 private:
  void write(const std::string& line) {
    std::lock_guard<std::mutex> lock(mu_);
    std::fwrite(line.data(), 1, line.size(), stdout);
    std::fputc('\n', stdout);
    std::fflush(stdout);
  }
  std::mutex mu_;
};

// Đọc stdin ở luồng riêng, để luồng chính vẫn bơm sự kiện của SDK máy ảnh.
class CommandQueue {
 public:
  CommandQueue() {
    reader_ = std::thread([this] {
      std::string line;
      while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        auto c = parseCommand(line);
        if (!c) continue;
        std::lock_guard<std::mutex> lock(mu_);
        q_.push_back(*c);
        cv_.notify_one();
      }
      closed_ = true;
      cv_.notify_all();
    });
    reader_.detach();
  }
  // Chờ tối đa `wait` để lấy lệnh tiếp theo.
  std::optional<Command> pop(std::chrono::milliseconds wait) {
    std::unique_lock<std::mutex> lock(mu_);
    cv_.wait_for(lock, wait, [this] { return !q_.empty() || closed_; });
    if (q_.empty()) return std::nullopt;
    auto c = q_.front();
    q_.pop_front();
    return c;
  }
  bool closed() {
    std::lock_guard<std::mutex> lock(mu_);
    return closed_ && q_.empty();
  }

 private:
  std::thread reader_;
  std::mutex mu_;
  std::condition_variable cv_;
  std::deque<Command> q_;
  std::atomic<bool> closed_{false};
};

}  // namespace ronbooth
