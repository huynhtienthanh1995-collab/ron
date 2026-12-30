# Ron360

App Windows và Mac quay video 360 cho sự kiện: GoPro 11 hoặc iPhone gắn trên cần xoay quay clip, máy tính tự dựng
nhanh chậm, tua ngược, hiệu ứng, khung sự kiện và nhạc, rồi hiện mã QR để khách tải video.

## Cách dùng

1. **Sự kiện**: đặt tên, ngày, kiểu nhịp, màu, hiệu ứng, khung, logo, nhạc.
2. **Thiết bị**:
   - *GoPro*: mở chế độ ghép nối trên máy quay, bấm **Bật Wi-Fi GoPro qua Bluetooth**, nối máy tính vào Wi-Fi hiện ra. App tự đặt 1080p, 120 hình/giây (100 khi máy để 50 Hz). Cắm cáp USB cũng được nhận.
   - *iPhone*: quét mã để mở trang gửi clip (chung mạng với máy tính), quay bằng app Camera rồi chọn clip.
3. **Quay**: bấm nút quay; app đếm ngược, quay, tải clip về và dựng. Clip nào cũng dựng lại được với kiểu khác.
4. **Màn hình khách**: video mới nhất và mã QR, dùng cho màn hình thứ hai hoặc TV. F11 để phủ kín màn hình.

Máy tính đang dùng Wi-Fi để nối GoPro thì cần thêm dây mạng hoặc USB Wi-Fi thứ hai cho khách tải video.
Video và clip gốc nằm trong `Videos/Ron360` (Windows) hoặc `Movies/Ron360` (Mac).

## Phát triển

```bash
npm install
npm run dev
npm run typecheck && npm test
npm run dist:win   # hoặc dist:mac, mỗi loại chạy trên đúng hệ máy đó
node --experimental-strip-types tests/e2e.cjs clip.mp4 ket-qua   # cả luồng với GoPro giả lập, cần playwright
```

- `src/shared/timeline.ts`: các kiểu nhịp, tính giây nào của clip gốc ứng với giây nào của thành phẩm.
- `src/main/ffmpeg.ts`: tách clip thành ảnh, và ghép khung hình cùng nhạc thành MP4.
- `src/renderer/src/render`: hiệu ứng, chạy trên card đồ hoạ trong một cửa sổ ẩn.
- `src/main/gopro.ts`, `src/renderer/src/ble.ts`: điều khiển GoPro theo [Open GoPro](https://gopro.github.io/OpenGoPro/).
- `src/main/server.ts`: trang tải video và trang nhận clip từ điện thoại trong mạng nội bộ.

App kèm chương trình `ffmpeg` (giấy phép GPL, file giấy phép nằm cạnh nó trong thư mục cài đặt), chạy như một chương trình riêng.
