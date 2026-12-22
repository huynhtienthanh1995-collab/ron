// Lớp mỏng bọc Sony Camera Remote SDK bằng hàm C thuần.
//
// SDK Sony bản Windows xuất lớp C++ theo quy ước của MSVC nên MinGW không gọi trực tiếp được. sdk.cpp không dùng
// thư viện chuẩn, nhờ vậy build được bằng clang (đích MSVC) rồi ghép với main.cpp build bằng MinGW.
// Các hàm trả uint32_t là mã lỗi của SDK, 0 là thành công.
#pragma once
#include <stdint.h>

#ifdef _WIN32
typedef wchar_t SonyChar;
#else
typedef char SonyChar;
#endif

extern "C" {

struct SonyEvents {
  void (*connected)();
  void (*disconnected)(uint32_t error);
  void (*downloaded)(const SonyChar* file);
  void (*error)(uint32_t error);
};

struct SonyProp {
  const char* key;
  uint32_t type;
  uint64_t current;
  int size;  // số byte của một giá trị
  int sign;
  int writable;
  const uint8_t* values;  // các giá trị chọn được
  uint32_t bytes;
};

int sonyInit(const SonyEvents* events);
void sonyExit();
/** Tìm máy ảnh, trả về số máy thấy được. */
uint32_t sonyFind();
const SonyChar* sonyModel();
uint32_t sonyConnect();
int sonyReady();
void sonyDisconnect();
/** Lưu ảnh về máy tính và cho app quyền đổi thông số. */
void sonySetup(SonyChar* dir, SonyChar* prefix);
uint32_t sonyLiveSize();
/** Trả về số byte của ảnh JPEG, 0 nếu khung chưa sẵn sàng. */
uint32_t sonyLive(uint8_t* buffer, uint32_t size, const uint8_t** image);
uint32_t sonyShutter(int down);
uint32_t sonyProps(void (*each)(void* ctx, const SonyProp* prop), void* ctx);
uint32_t sonySetProp(const char* key, uint32_t type, uint64_t value);
}
