# Kết nối máy ảnh

Chọn nguồn ảnh trong **Quản trị → Máy ảnh**.

## 1. Webcam / thẻ HDMI capture (dùng được ngay)

Cách đơn giản và ổn định nhất cho cả Sony và Canon:

1. Cắm cáp HDMI từ máy ảnh vào một thẻ HDMI capture (Elgato Cam Link 4K hoặc thẻ USB 3.0 tương tự).
2. Trên máy ảnh: tắt hiển thị thông tin trên HDMI ("HDMI Info. Display: Off" với Sony, "HDMI Info Display: Clean" với Canon), tắt tự tắt nguồn, dùng pin giả/sạc nguồn.
3. Trong RonBooth chọn "Webcam / thẻ HDMI capture" và chọn đúng thiết bị.

Ảnh chụp là khung hình từ luồng video (1080p hoặc 4K tuỳ thẻ capture). Đủ nét cho in 4x6 và dải 2x6.

Có thể dùng thêm phần mềm webcam chính hãng (Sony Imaging Edge Webcam, Canon EOS Webcam Utility) thay cho thẻ capture.

## 2. Canon và Sony qua USB — ảnh gốc độ phân giải đầy đủ, có live view

Chọn "Canon qua USB" hoặc "Sony qua USB", bấm **Kết nối** rồi **Chụp thử**.

Mỗi hãng cần một chương trình điều khiển build từ SDK chính hãng (Canon EDSDK, Sony Camera Remote SDK).
Hướng dẫn tải SDK, build và cài đặt máy ảnh: [native/README.md](../native/README.md).

Lưu ý: hai chương trình này **chưa chạy thử với máy thật**; cần build và thử trên máy Windows có máy ảnh.
