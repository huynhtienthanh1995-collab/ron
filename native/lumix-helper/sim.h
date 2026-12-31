// Máy Lumix giả lập cho kiểm thử: trả lời các lệnh PTP theo đúng dạng gói mà libgphoto2 mô tả.
#pragma once

#include <deque>
#include <map>
#include <stdexcept>
#include <thread>

#include "ptp.h"

struct SimLink : PtpLink {
  // Tình huống
  bool tether = true, card = true, raw = false, rawOnly = false, sendEvents = true, canBoth = true, wholeFile = true, focusOk = true, liveBlocksShot = false;
  int busyShots = 0;
  bool gone = false;  // rút cáp
  std::vector<uint8_t> photo = {0xFF, 0xD8, 0xFF, 0xE1, 1, 2, 3, 0xFF, 0xD9};

  // Trạng thái
  bool isOpen = false, live = false;
  uint16_t target = 0;
  uint32_t next = 5;
  std::map<uint32_t, uint16_t> files = {{1, 0x3001}, {2, 0x3801}, {3, 0x3801}};
  std::deque<uint16_t> queue;  // ảnh chờ máy tính tải, số 0x12345678
  std::deque<PtpEvent> events;
  std::vector<uint8_t> liveSize;
  std::map<uint32_t, uint32_t> values = {{0x02000021, 400}, {0x02000041, 56}, {0x02000031, 125000}, {0x02000061, 0x8001}, {0x02000051, 2}, {0x02000052, 5500}};

  static void put(std::vector<uint8_t>& d, uint32_t v, int bytes = 4) {
    for (int i = 0; i < bytes; ++i) d.push_back(static_cast<uint8_t>(v >> (8 * i)));
  }
  static PtpReply reply(uint16_t code, std::vector<uint8_t> d = {}) {
    PtpReply r;
    r.code = code;
    r.data = std::move(d);
    return r;
  }
  void alive() const {
    if (gone) throw std::runtime_error("Mất kết nối với máy Lumix");
  }
  static int size(uint32_t p) { return p == 0x02000021 || p == 0x02000031 ? 4 : 2; }

  std::string open() override {
    alive();
    isOpen = true;
    return "DC-S5M2X";
  }
  void close() override { isOpen = false; }
  bool ready() const override { return isOpen; }

  void add(uint16_t format) {
    if (target != 0) queue.push_back(format);
    if (target == 1) return;
    const uint32_t h = next++;
    files[h] = format;
    if (sendEvents) events.push_back({0xC108, h});
  }

  PtpReply run(uint16_t op, const std::vector<uint32_t>& p) override {
    alive();
    if (!tether) return reply(0x2005);
    if (op == 0x9102 || op == 0x9103) return reply(0x2001);
    if (op == 0x9412) {
      live = p.at(0) == 0x0D000010;
      return reply(0x2001);
    }
    if (op == 0x9404 && p.at(0) == 0x03000011) {
      if (busyShots > 0) return --busyShots, reply(0x2019);
      if (liveBlocksShot && live) return reply(0x2002);
      if (!focusOk) return reply(0x2001);
      if (sendEvents) events.push_back({0xC101, 0x11});
      if (raw || rawOnly) add(0xB101);
      if (!rawOnly) add(0x3801);
      return reply(0x2001);
    }
    return reply(0x2005);
  }

  PtpReply read(uint16_t op, const std::vector<uint32_t>& p) override {
    alive();
    std::vector<uint8_t> d;
    if (!p.empty() && p[0] == 0x12345678) {
      if (queue.empty()) return reply(0x201D);
      if (op == 0x1008) {
        put(d, 0), put(d, queue.front(), 2), put(d, 0, 2), put(d, static_cast<uint32_t>(photo.size()));
        d.resize(53);
        return reply(0x2001, d);
      }
      if (op == 0x1009 && !wholeFile) return reply(0x2002);
      if (op == 0x101B) d.assign(photo.begin() + p.at(1), photo.begin() + p.at(1) + p.at(2));
      else d = queue.front() == 0x3801 ? photo : std::vector<uint8_t>(photo.size(), 7);
      queue.pop_front();
      return reply(0x2001, d);
    }
    switch (op) {
      case 0x1004:
        put(d, 1), put(d, card ? 0x00010001 : 0x00010000);
        return reply(0x2001, d);
      case 0x1007:
        put(d, static_cast<uint32_t>(files.size()));
        for (auto& f : files) put(d, f.first);
        return reply(0x2001, d);
      case 0x1008:
        if (!files.count(p.at(0))) return reply(0x2009);
        put(d, 0x00010001), put(d, files[p[0]], 2), put(d, 0, 2), put(d, static_cast<uint32_t>(photo.size()));
        d.resize(53);
        return reply(0x2001, d);
      case 0x1009:
        return files.count(p.at(0)) ? reply(0x2001, photo) : reply(0x2009);
    }
    if (!tether) return reply(0x2005);
    switch (op) {
      case 0x940A:
        put(d, 0x08000091), put(d, 2), put(d, target, 2);
        return reply(0x2001, d);
      case 0x9414:
        put(d, 0x0D800012), put(d, 28), put(d, 3, 2), put(d, 8, 2);
        for (auto s : {std::pair<int, int>{480, 640}, {768, 1024}, {720, 960}}) put(d, s.first, 2), put(d, s.second, 2), put(d, 0, 2), put(d, 30, 2);
        return reply(0x2001, d);
      case 0x9706:
        if (!live) return reply(0x2002);
        d.assign(128, 0);
        d.insert(d.end(), {0xFF, 0xD8, 0xFF, 0xDB, 9, 9, 0xFF, 0xD9, 0, 0});
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
        return reply(0x2001, d);
      case 0x9402:
        if (!values.count(p.at(0))) return reply(0x200A);
        put(d, p[0]), put(d, size(p[0])), put(d, values[p[0]], size(p[0]));
        return reply(0x2001, d);
      case 0x9108: {
        const std::map<uint32_t, std::pair<uint32_t, std::vector<uint32_t>>> lists = {
            {0x02000020, {0x02000021, {0xFFFFFFFF, 100, 200, 400}}}, {0x02000040, {0x02000041, {28, 40, 56}}},
            {0x02000030, {0x02000031, {0x80000000u | 1000, 60000, 125000}}}, {0x02000060, {0x02000061, {0x8001, 0, 1}}},
            {0x02000051, {0x02000051, {2, 4, 0x8010}}}, {0x02000052, {0x02000052, {2500, 5500}}}};
        if (!lists.count(p.at(0))) return reply(0x200A);
        const auto& [param, list] = lists.at(p[0]);
        put(d, p[0]), put(d, 20);
        d.resize(88);
        put(d, values[param], size(param)), put(d, static_cast<uint32_t>(list.size()));
        for (uint32_t v : list) put(d, v, size(param));
        return reply(0x2001, d);
      }
    }
    return reply(0x2005);
  }

  PtpReply write(uint16_t op, const std::vector<uint32_t>&, const std::vector<uint8_t>& d) override {
    alive();
    if (!tether) return reply(0x2005);
    const auto at = [&](size_t p, int n) {
      uint32_t v = 0;
      for (int i = 0; i < n; ++i) v |= uint32_t{d.at(p + i)} << (8 * i);
      return v;
    };
    const uint32_t code = at(0, 4);
    if (at(4, 4) != d.size() - 8) return reply(0x2002);
    if (op == 0x940B && code == 0x08000091 && at(8, 2) == 2 && !canBoth) return reply(0x201D);
    if (op == 0x940B && code == 0x08000091) return target = static_cast<uint16_t>(at(8, 2)), reply(0x2001);
    if (op == 0x9415 && code == 0x0D800011) return liveSize = d, reply(0x2001);
    if (op == 0x9403 && values.count(code) && d.size() == 8u + size(code)) return values[code] = at(8, size(code)), reply(0x2001);
    return reply(0x2002);
  }

  std::optional<PtpEvent> event(std::chrono::milliseconds wait) override {
    if (events.empty()) {
      std::this_thread::sleep_for(wait);
      return std::nullopt;
    }
    const auto e = events.front();
    events.pop_front();
    return e;
  }
};
