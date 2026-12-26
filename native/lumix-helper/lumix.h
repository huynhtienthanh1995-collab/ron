// Điều khiển máy Panasonic Lumix bằng lệnh PTP khi máy ở chế độ USB "PC (Tether)".
// Mã lệnh theo phần Panasonic của thư viện mở libgphoto2 (camlibs/ptp2), không dùng SDK của Panasonic.
#pragma once

#include <chrono>
#include <cstdint>
#include <functional>
#include <set>
#include <string>
#include <vector>

#include "ptp.h"

/** Thời gian chờ; bản kiểm thử dùng số nhỏ hơn. */
struct LumixTiming {
  std::chrono::milliseconds shot{25000};      // chờ ảnh sau khi bấm chụp (app chờ tối đa 40 giây)
  std::chrono::milliseconds afterRaw{6000};   // đã thấy file RAW, chờ thêm file JPEG
  std::chrono::milliseconds scanAfter{4000};  // chưa có sự kiện báo ảnh mới thì tự dò danh sách ảnh
  std::chrono::milliseconds busy{3000};       // máy báo bận thì thử lại trong khoảng này
  std::chrono::milliseconds step{100};
};

class Lumix {
 public:
  using Log = std::function<void(const std::string&)>;
  explicit Lumix(PtpLink& link, Log log = {}, LumixTiming timing = {});

  std::string connect();
  void disconnect();
  bool ready() const { return link_.ready(); }

  /** Một khung xem trước; rỗng khi máy chưa có khung mới. */
  std::vector<uint8_t> liveView();
  void stopLiveView();
  bool liveOn() const { return live_; }

  /** Chụp và trả về ảnh JPEG gốc. */
  std::vector<uint8_t> capture();

  /** Thông số chụp dạng JSON: "props":[...] */
  std::string props();
  void setProp(const std::string& key, long long value);

 private:
  PtpReply retryBusy(const std::function<PtpReply()>& call);
  void startLiveView();
  void pickLiveSize();
  PtpReply fire();
  std::vector<uint8_t> waitShot();
  std::vector<uint8_t> download(uint32_t handle);
  bool handles(std::set<uint32_t>& out);
  void setTarget(uint16_t target);
  void note(const std::string& s) const {
    if (log_) log_(s);
  }

  PtpLink& link_;
  Log log_;
  LumixTiming t_;
  bool live_ = false;
  bool sizePicked_ = false;
  int liveErrors_ = 0;
  int oldTarget_ = -1;       // nơi lưu ảnh trước khi app đổi, để trả lại lúc ngắt kết nối
  bool known_ = false;       // đã đọc được danh sách ảnh có sẵn trên thẻ
  std::set<uint32_t> seen_;  // ảnh đã có hoặc đã lấy
};
