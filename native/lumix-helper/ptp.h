// Đường gửi lệnh PTP tới máy ảnh. Bản thật nằm trong wpd.cpp (Windows), bản giả lập trong sim.h.
#pragma once

#include <chrono>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

struct PtpReply {
  uint16_t code = 0;          // 0x2001 là thành công
  std::vector<uint8_t> data;  // dữ liệu máy ảnh gửi về
  bool ok() const { return code == 0x2001; }
};

struct PtpEvent {
  uint16_t code = 0;
  uint32_t param = 0;
};

class PtpLink {
 public:
  virtual ~PtpLink() = default;
  /** Mở máy Lumix đầu tiên tìm thấy và trả về tên máy. Ném std::runtime_error khi không mở được. */
  virtual std::string open() = 0;
  virtual void close() = 0;
  virtual bool ready() const = 0;
  /** Lệnh không kèm dữ liệu. */
  virtual PtpReply run(uint16_t op, const std::vector<uint32_t>& params) = 0;
  /** Lệnh lấy dữ liệu về. */
  virtual PtpReply read(uint16_t op, const std::vector<uint32_t>& params) = 0;
  /** Lệnh gửi dữ liệu đi. */
  virtual PtpReply write(uint16_t op, const std::vector<uint32_t>& params, const std::vector<uint8_t>& data) = 0;
  /** Chờ sự kiện tiếp theo của máy ảnh. */
  virtual std::optional<PtpEvent> event(std::chrono::milliseconds wait) = 0;
};
