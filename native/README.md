# Chương trình điều khiển máy ảnh (Canon, Sony qua USB)

RonBooth điều khiển máy ảnh qua một chương trình phụ cho mỗi hãng, viết bằng C++ trên SDK chính hãng:

| Hãng | Thư mục | SDK cần tải |
|---|---|---|
| Canon EOS | `canon-helper/` | Canon EDSDK (Canon Developer Programme) |
| Sony Alpha | `sony-helper/` | Sony Camera Remote SDK |
| Panasonic Lumix (chỉ Windows) | `lumix-helper/` | Không cần |

Chạy được trên **Windows** và **macOS**. Hai SDK này không được phép phân phối lại, nên **không nằm trong kho** (kể cả file đã build kèm thư viện của SDK). Bạn tự đăng ký tải bản cho hệ điều hành mình dùng rồi build trên chính máy đó.

> **Trạng thái:** trên Mac đã chạy với Canon EOS M50. Bản Windows của Canon đã build được với EDSDK 13.21.10 nhưng **chưa thử với máy thật**; bản Windows của Sony đã build được với Camera Remote SDK 2.02.00 nhưng cũng **chưa thử với máy thật**.

**Lumix** khác hai hãng trên: chương trình gửi lệnh PTP qua driver máy ảnh có sẵn của Windows (WPD), mã lệnh theo thư viện mở libgphoto2.
Không dùng SDK của Panasonic, vì giấy phép của SDK đó cấm ghép với phần mềm mã nguồn mở. Nhờ vậy file `.exe` đã build nằm luôn trong kho
(`resources/camera-helper-win/lumix/`); sửa `lumix-helper/` thì build lại và commit cả file này. **Chưa thử với máy thật.** Trên Mac, Lumix chạy qua gphoto2.

## 1. Tải SDK

- **Canon EDSDK**: đăng ký tại trang Canon Developer Programme của khu vực (Asia), yêu cầu quyền tải EDSDK cho Windows và/hoặc macOS. Giải nén, ví dụ vào `C:\sdk\EDSDK` hoặc `~/sdk/EDSDK`.
- **Sony Camera Remote SDK**: đăng ký tải tại trang Camera Remote SDK của Sony (support.d-imaging.sony.co.jp), chọn bản Windows hoặc macOS. Giải nén, ví dụ vào `C:\sdk\CrSDK` hoặc `~/sdk/CrSDK`.

## 2. Build

**Windows** (Visual Studio 2022 có "Desktop development with C++", CMake 3.20+):

```bat
cmake -S native -B native\build -A x64 -DCANON_EDSDK_DIR=C:/sdk/EDSDK -DSONY_CRSDK_DIR=C:/sdk/CrSDK
cmake --build native\build --config Release
npm run dist:win
```

**Build cho Windows từ Linux/Mac** (cần `mingw-w64`, phần Sony cần thêm `clang`; không cần Visual Studio):

```bash
cmake -S native -B native/build-win -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_CXX_COMPILER=x86_64-w64-mingw32-g++-posix -DCMAKE_BUILD_TYPE=Release -DCANON_EDSDK_DIR=$HOME/sdk/EDSDK-Windows \
  -DSONY_CRSDK_DIR=$HOME/sdk/CrSDK-Windows -DSONY_DRIVER_DIR=$HOME/sdk/CrSDK-Windows/Driver -DVC_RUNTIME_DIR=$HOME/sdk/vcruntime
cmake --build native/build-win
```

**macOS** (cài Xcode Command Line Tools: `xcode-select --install`, và CMake: `brew install cmake`):

```bash
cmake -S native -B native/build -DCMAKE_BUILD_TYPE=Release -DCANON_EDSDK_DIR=$HOME/sdk/EDSDK -DSONY_CRSDK_DIR=$HOME/sdk/CrSDK
cmake --build native/build
npm run dist:mac
```

Chỉ có một SDK thì bỏ tham số của hãng kia. Sau khi build, chương trình và thư viện của SDK được chép vào
`resources/camera-helper/` (Mac) hoặc `resources/camera-helper-win/` (Windows), mỗi hãng một thư mục con, rồi lệnh `dist` đóng gói kèm.

Trên Mac, nếu SDK chỉ có bản Intel (x86_64) mà máy là Apple Silicon, thêm `-DCMAKE_OSX_ARCHITECTURES=x86_64` khi chạy cmake
(chương trình chạy qua Rosetta). Bộ cài `.dmg` chưa ký số: lần đầu mở, bấm chuột phải vào RonBooth → Open.

Khi chạy `npm run dev`, app cũng tìm helper ở các thư mục này.

## 3. Cài đặt máy ảnh

**Canon**
- Tắt EOS Utility (nó chiếm cổng USB).
- Đặt chế độ chụp M hoặc Av, chất lượng ảnh JPEG (nếu RAW+JPEG thì app chỉ lấy JPEG).
- Tắt tự tắt nguồn, dùng pin giả cắm điện.

**Lumix (Windows)**
- Chế độ USB: **PC(Tether)**. Chất lượng ảnh JPEG hoặc RAW+JPEG (app chỉ lấy JPEG). Tắt LUMIX Tether, LUMIX Webcam, Lightroom.
- Khi kết nối, helper đặt nơi lưu là máy tính + thẻ (không có thẻ thì chỉ máy tính) và trả lại như cũ khi ngắt kết nối. Ảnh gửi cho máy tính chờ trong bộ nhớ máy ảnh dưới số `0x12345678`, xếp hàng: phải tải cả RAW thì file sau mới hiện ra. Hàng đợi chưa gửi được ảnh nào thì helper mới tìm ảnh trên thẻ.
- Máy trả lời "OK" cho lệnh chụp cả khi không lấy được nét và không chụp. Thông báo lỗi kèm mã trong ngoặc vuông: trả lời của lệnh chụp, nơi lưu (0 thẻ, 1 máy tính, 2 cả hai), các sự kiện nhận được.
- Diễn biến các lần chạy nằm ở `%TEMP%\ronbooth-lumix\nhat-ky.txt`.
- Kiểm thử không cần máy ảnh: `cmake -S native -B native/build && cmake --build native/build && ctest --test-dir native/build`.
  `ronbooth-lumix-sim` là chương trình đầy đủ nối với máy ảnh giả lập.

**Riêng trên Mac**
- macOS tự mở Ảnh (Photos) hoặc Image Capture khi cắm máy ảnh và chiếm cổng USB. Tắt tự mở trong Image Capture
  (chọn máy ảnh → "Connecting this camera opens: No application").
- Nếu vẫn báo "cổng USB đang bị dùng", chạy `killall ptpcamerad` trong Terminal rồi bấm Kết nối lại.

**Sony**
- Menu → Network/Setup → PC Remote Function: **PC Remote: On**, **PC Remote Cnct Method: USB**.
- **Still Img. Save Dest.: PC Only** (ảnh chụp tự chuyển về máy tính).
- Lấy nét AF-S hoặc MF, tắt tự tắt nguồn, dùng pin giả.
- Khi chụp, helper nhấn nửa nút chờ máy lấy nét rồi mới nhấn hết. Máy không lấy nét được thì helper tạm chuyển sang MF để vẫn có ảnh, rồi trả lại như cũ.
- Diễn biến lần chạy gần nhất nằm ở `%TEMP%\ronbooth-sony\nhat-ky.txt` (Mac: `$TMPDIR/ronbooth-sony/`).
- Trên Windows cần driver USB của Sony: giải nén `Driver.zip` trong SDK và đặt `SONY_DRIVER_DIR` khi build,
  app sẽ có nút **Cài driver Sony** trong Quản trị → Máy ảnh. `VC_RUNTIME_DIR` là thư mục chứa ba DLL Visual C++ Runtime mà SDK cần.

## 4. Chạy thử riêng helper (không cần mở app)

Mở cmd (Windows) hoặc Terminal (Mac) ở thư mục chứa chương trình, chạy `ronbooth-canon-helper` hoặc `ronbooth-sony-helper`, rồi gõ từng dòng:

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
