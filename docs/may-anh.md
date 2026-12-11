# Kết nối máy ảnh

Chọn nguồn ảnh trong **Quản trị → Máy ảnh**.

## 1. Webcam / thẻ HDMI capture (dùng được ngay)

Cách đơn giản và ổn định nhất cho cả Sony và Canon:

1. Cắm cáp HDMI từ máy ảnh vào một thẻ HDMI capture (Elgato Cam Link 4K hoặc thẻ USB 3.0 tương tự).
2. Trên máy ảnh: tắt hiển thị thông tin trên HDMI ("HDMI Info. Display: Off" với Sony, "HDMI Info Display: Clean" với Canon), tắt tự tắt nguồn, dùng pin giả/sạc nguồn.
3. Trong RonBooth chọn "Webcam / thẻ HDMI capture" và chọn đúng thiết bị.

Ảnh chụp là khung hình từ luồng video (1080p hoặc 4K tuỳ thẻ capture). Đủ nét cho in 4x6 và dải 2x6.

Có thể dùng thêm phần mềm webcam chính hãng (Sony Imaging Edge Webcam, Canon EOS Webcam Utility) thay cho thẻ capture.

## 2. Canon qua USB (EDSDK) — ảnh gốc độ phân giải đầy đủ

RonBooth dùng gói mã nguồn mở `@brick-a-brack/napi-canon-cameras`. Gói này cần bộ **EDSDK** của Canon, mà Canon không cho phép phân phối lại, nên bạn phải tự đăng ký tải:

1. Đăng ký tài khoản Canon Developer Programme (miễn phí, chọn khu vực Asia) và tải EDSDK cho Windows.
2. Làm theo hướng dẫn build của gói `napi-canon-cameras` (đặt thư mục EDSDK vào đúng chỗ, cần Visual Studio Build Tools), rồi cài gói vào dự án: `npm install <đường-dẫn-tới-gói>.tgz`.
3. Trong RonBooth chọn "Canon qua USB", bấm **Kết nối** rồi **Chụp thử**.

Lưu ý: phần Canon USB đã viết theo tài liệu của gói nhưng **chưa chạy thử trên máy Canon thật**, cần kiểm tra lại khi có máy.

## 3. Sony qua USB (Camera Remote SDK) — giai đoạn sau

Sony Camera Remote SDK là thư viện C++, cũng cần đăng ký tải tại trang Sony Camera Remote SDK. RonBooth đã có sẵn phần nhận lệnh: một chương trình phụ `resources/camera-helper/sony/ronbooth-sony-helper.exe` nói chuyện với app qua stdin/stdout, mỗi dòng một JSON:

| Gửi | Nhận |
|---|---|
| `{"id":1,"cmd":"connect"}` | `{"id":1,"ok":true,"model":"ILCE-7M4"}` |
| `{"id":2,"cmd":"liveview"}` | `{"id":2,"ok":true,"jpeg":"<base64>"}` |
| `{"id":3,"cmd":"capture"}` | `{"id":3,"ok":true,"path":"C:\\...\\DSC0001.JPG"}` (hoặc trả `jpeg`) |
| `{"id":4,"cmd":"disconnect"}` | `{"id":4,"ok":true}` |

Lỗi trả về dạng `{"id":n,"ok":false,"error":"..."}`. Chương trình phụ này chưa được viết; đó là việc của bước tiếp theo khi đã có SDK. Trong lúc chờ, dùng Sony qua HDMI capture (mục 1).

Giao thức đã có kiểm thử tự động với một helper giả lập (`tests/fake-helper.mjs`).
