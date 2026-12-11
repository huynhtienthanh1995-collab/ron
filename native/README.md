# Chương trình điều khiển máy ảnh (Canon, Sony qua USB)

RonBooth điều khiển máy ảnh qua một chương trình phụ cho mỗi hãng, viết bằng C++ trên SDK chính hãng:

| Hãng | Thư mục | SDK cần tải |
|---|---|---|
| Canon EOS | `canon-helper/` | Canon EDSDK (Canon Developer Programme) |
| Sony Alpha | `sony-helper/` | Sony Camera Remote SDK |

Hai SDK này không được phép phân phối lại, nên **không nằm trong kho** (kể cả file .exe đã build kèm DLL của SDK). Bạn tự đăng ký tải rồi build trên máy Windows.

> **Trạng thái:** mã C++ được viết theo tài liệu SDK nhưng **chưa được biên dịch và chưa chạy thử với máy thật** (môi trường phát triển hiện tại không có SDK). Lần build đầu có thể cần sửa vài chỗ cho khớp phiên bản SDK. Phần giao thức (`common/protocol.hpp`) và phía app đã được kiểm thử.

## 1. Tải SDK

- **Canon EDSDK**: đăng ký tại trang Canon Developer Programme của khu vực (Asia), yêu cầu quyền tải EDSDK cho Windows. Giải nén, ví dụ vào `C:\sdk\EDSDK`.
- **Sony Camera Remote SDK**: đăng ký tải tại trang Camera Remote SDK của Sony (support.d-imaging.sony.co.jp). Giải nén, ví dụ vào `C:\sdk\CrSDK`.

## 2. Build (Windows, Visual Studio 2022 có "Desktop development with C++", CMake 3.20+)

```bat
cmake -S native -B native\build -A x64 -DCANON_EDSDK_DIR=C:/sdk/EDSDK -DSONY_CRSDK_DIR=C:/sdk/CrSDK
cmake --build native\build --config Release
```

Chỉ có một SDK thì bỏ tham số của hãng kia. Sau khi build, file .exe và DLL của SDK được chép vào
`resources/camera-helper/canon/` và `resources/camera-helper/sony/`, rồi `npm run dist:win` sẽ đóng gói kèm.

Khi chạy `npm run dev`, app cũng tìm helper ở `resources/camera-helper/`.

## 3. Cài đặt máy ảnh

**Canon**
- Tắt EOS Utility (nó chiếm cổng USB).
- Đặt chế độ chụp M hoặc Av, chất lượng ảnh JPEG (nếu RAW+JPEG thì app chỉ lấy JPEG).
- Tắt tự tắt nguồn, dùng pin giả cắm điện.

**Sony**
- Menu → Network/Setup → PC Remote Function: **PC Remote: On**, **PC Remote Cnct Method: USB**.
- **Still Img. Save Dest.: PC Only** (ảnh chụp tự chuyển về máy tính).
- Lấy nét AF-S hoặc MF, tắt tự tắt nguồn, dùng pin giả.
- Có thể cần cài driver Sony (đi kèm SDK hoặc Imaging Edge Desktop).

## 4. Chạy thử riêng helper (không cần mở app)

Mở cmd ở thư mục chứa .exe, gõ từng dòng:

```
{"id":1,"cmd":"connect"}
{"id":2,"cmd":"liveview"}
{"id":3,"cmd":"capture"}
{"id":4,"cmd":"disconnect"}
```

Mỗi lệnh in ra một dòng JSON. `connect` trả về tên máy, `capture` trả về đường dẫn ảnh.

## Giao thức

Mỗi dòng stdin một lệnh `{"id":n,"cmd":"..."}`, mỗi dòng stdout một phản hồi:

| Lệnh | Phản hồi |
|---|---|
| `connect` | `{"id":1,"ok":true,"model":"Canon EOS R6"}` |
| `liveview` | `{"id":2,"ok":true,"jpeg":"<base64>"}` hoặc `{"ok":false,"error":"notready"}` |
| `capture` | `{"id":3,"ok":true,"path":"C:\\...\\IMG_0001.JPG","temp":true}` |
| `disconnect` | `{"id":4,"ok":true}` rồi thoát |
| `ping` | `{"id":5,"ok":true}` |

Lỗi: `{"id":n,"ok":false,"error":"..."}`. Thêm hãng khác (Nikon, Fuji) chỉ cần viết helper mới theo cùng giao thức.
