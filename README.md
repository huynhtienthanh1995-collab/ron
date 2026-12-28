# RonBooth

Phần mềm photobooth chạy trên Windows và macOS, dành cho dịch vụ cho thuê tại sự kiện (tiệc cưới, sự kiện nhãn hàng...).

## Giai đoạn 1 có gì

- **Sự kiện**: tạo, sửa, nhân bản sự kiện; mỗi sự kiện có tên, lời chào, màu chủ đạo, hình nền màn hình chờ, thời gian đếm ngược, số bản in mặc định và giới hạn số tờ in.
- **Khung ảnh**: khổ 4x6 dọc/ngang và dải 2x6 (in 2 dải trên giấy 4x6 rồi cắt đôi), 5x7, 6x8 và A4 để in báo. Chỉnh vị trí ô ảnh, màu nền, ảnh khung PNG phủ trên, chọn máy in riêng cho từng khung. Có xem trước trực tiếp.
- **Luồng chụp cho khách**: màn chào → chọn khung → live view canh dáng, chạm màn hình để bắt đầu → đếm ngược + chớp sáng → xem lại (chụp lại / in / chỉ lấy ảnh) → mã QR tải ảnh. Tự quay về màn chào khi không ai thao tác.
- **Máy ảnh**: Canon, Sony qua USB (SDK chính hãng) Lumix qua USB (Windows), và Lumix, Nikon, Fuji qua USB (gphoto2, Mac), đều có live view (chương trình điều khiển C++ trên SDK chính hãng, xem `native/README.md`), hoặc webcam / thẻ HDMI capture.
- **GIF từ khung**: khung có từ 2 ảnh thì app tự ghép các ảnh đó thành một GIF ở nền (không làm chậm in), khách tải qua mã QR hoặc album. Tắt được theo từng sự kiện.
- **In**: in thẳng không hiện hộp thoại, khổ 4x6, 300 dpi, đếm số tờ đã in theo sự kiện.
- **Chia sẻ QR**: app tự mở một trang web nhỏ trong mạng Wi‑Fi tại sự kiện, khách quét QR là tải được ảnh in và từng ảnh lẻ, không cần internet.
- **Trang web tải ảnh**: máy của công ty dùng cách này mặc định (đổi trong Admin > Chia sẻ QR), khách quét mã và tải ảnh bằng 4G, không cần vào Wi‑Fi tại quầy. Khách gửi ảnh từ điện thoại để in cũng đi qua trang này. Ảnh nằm trên máy chủ NAS, không tự xoá trừ khi có đặt số ngày (xem `server/HUONG-DAN-NAS.md`).
- **In ảnh từ app điện thoại**: Admin > In ảnh từ app điện thoại. Đăng nhập bằng tài khoản của app điện thoại, chọn sự kiện, ảnh mới tự hiện sau vài giây, chọn ảnh và khung rồi in. Tờ in tính vào sự kiện đang chạy trên máy.
- **QR in trên ảnh**: bật cho từng khung trong Admin > Khung ảnh hoặc trang quản lý, kéo để dời và đổi cỡ (8 đến 40 mm). Mỗi lượt chụp một mã, mở đúng trang tải ảnh của lượt đó, mất mạng vẫn in được. Cần mã QR đang mở Trang web tải ảnh.
- **Quản lý trong app**: máy được đặt làm máy chính mở được trang quản lý ngay trong Admin (xem `server/HUONG-DAN-NAS.md`).
- **Hỗ trợ từ xa**: bật trong Admin > Hệ thống, rồi chỉnh máy in, máy ảnh, khung, sự kiện, cài đặt và xem album từ trang quản lý trên NAS (xem `server/HUONG-DAN-NAS.md`).
- **Quản trị**: chạm 5 lần vào góc trên bên trái màn chào, nhập PIN (mặc định `1234`).
- **Kiosk**: bật tắt nhanh bằng F11 (Mac: Control + Command + F), hoặc bấm ổ khoá ở góc dưới bên phải màn chào. Khi tắt cần nhập PIN.

## Chạy thử khi phát triển

Cần Node.js 22 trở lên.

```bash
npm install
npm run dev        # chạy app ở chế độ phát triển
npm test           # chạy kiểm thử
npm run typecheck  # kiểm tra kiểu TypeScript
npm run dist:win   # đóng gói bộ cài Windows (chạy trên máy Windows)
npm run dist:mac   # đóng gói bản .dmg cho Mac (chạy trên máy Mac)
```

Ảnh và dữ liệu được lưu trong `%APPDATA%\RonBooth\data` (Windows) hoặc `~/Library/Application Support/RonBooth/data` (Mac), mỗi sự kiện một thư mục trong `photos`.

## Cấu trúc mã

```
src/shared     kiểu dữ liệu, tính toán bố cục khung (dùng chung)
src/main       Electron main: lưu dữ liệu, máy ảnh, in, máy chủ chia sẻ QR
src/preload    cầu nối an toàn giữa giao diện và main
src/renderer   giao diện React: màn chào, luồng chụp, trang quản trị
native         chương trình điều khiển máy ảnh Canon/Sony/Lumix (C++)
tests          kiểm thử (vitest)
docs           hướng dẫn máy ảnh, máy in
```

## Tài liệu

- [Cài trên Windows](docs/cai-windows.md)
- [Máy ảnh](docs/may-anh.md)
- [Máy in](docs/may-in.md)
