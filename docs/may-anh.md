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

Trên Mac đã chạy với Canon EOS M50. Trên Windows **chưa chạy thử với máy thật**.

Trên Windows không có gphoto2, nên máy Canon hoặc Sony cần chương trình điều khiển ở trên. Trong lúc chưa có, dùng Canon EOS Webcam Utility rồi chọn nguồn "Webcam".

## 3. Panasonic Lumix qua USB — Windows

Không cần cài driver hay phần mềm của Panasonic. Viết cho Lumix S5IIX (DC-S5M2X); các máy Lumix khác có chế độ PC(Tether) có thể cũng chạy.
**Chưa chạy thử với máy thật.**

1. Trên máy ảnh chọn chế độ USB là **PC(Tether)**, chất lượng ảnh JPEG hoặc RAW+JPEG, để thẻ nhớ trong máy.
2. Tắt LUMIX Tether, LUMIX Webcam, Lightroom. Cắm cáp USB thẳng vào máy tính, không qua hub.
3. Trong RonBooth chọn "Lumix qua USB (PC Tether)", bấm **Kết nối** rồi **Chụp thử**.

Nếu lỗi, gửi file `%TEMP%\ronbooth-lumix\nhat-ky.txt` để tìm nguyên nhân.

## 4. Panasonic Lumix (và Nikon, Fuji...) qua USB bằng gphoto2 — Mac

Dùng thư viện mở [gphoto2](http://www.gphoto.org/), không cần đăng ký SDK. Đã chụp thử được với **Lumix S1II (DC-S1M2)** trên macOS: ảnh JPEG đầy đủ 6000×4000.

1. Cài gphoto2: `brew install gphoto2`.
2. Trên máy Lumix: cắm cáp USB‑C, chọn chế độ USB là **PC (Tether)**. Đặt chất lượng ảnh JPEG (hoặc RAW+JPEG).
3. Tắt Photos, Image Capture, LUMIX Tether, Lightroom (các app này giữ cổng USB).
4. Trong RonBooth chọn "Lumix / Nikon / Fuji qua USB (gphoto2, Mac)", bấm **Kết nối** rồi **Chụp thử**.

App tự tắt dịch vụ `ptpcamerad` của macOS trước mỗi lần dùng máy ảnh (dịch vụ này chiếm cổng USB, macOS tự bật lại sau).
Ảnh vẫn được giữ trên thẻ nhớ làm bản dự phòng. Live view lấy từ luồng xem trước của máy ảnh, khi chụp app tạm dừng live view vài giây.
