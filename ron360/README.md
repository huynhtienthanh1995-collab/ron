# Ron360

App Windows và Mac quay video 360 cho sự kiện: GoPro 11 hoặc iPhone gắn trên cần xoay quay clip, máy tính tự dựng
nhanh chậm, tua ngược, hiệu ứng, khung sự kiện và nhạc, rồi hiện mã QR để khách tải video.

## Cách dùng

1. **Sự kiện**: đặt tên, ngày, kiểu nhịp, màu, hiệu ứng, khung, logo, nhạc.
2. **Thiết bị**:
   - *GoPro*: mở chế độ ghép nối trên máy quay, bấm **Bật Wi-Fi GoPro qua Bluetooth**, nối máy tính vào Wi-Fi hiện ra. App tự đặt 1080p, 120 hình/giây (100 khi máy để 50 Hz). Cắm cáp USB cũng được nhận.
   - *iPhone*: mở app Ron360 trên iPhone (thư mục `ios/`), quét mã ở mục Thiết bị một lần. Từ đó bấm quay trên máy tính, iPhone quay 1080p 120 hình/giây rồi clip tự sang; rớt mạng thì app giữ clip và tự gửi lại. Chỗ không có Wi-Fi thì nối máy tính vào Điểm truy cập cá nhân của iPhone. Chưa cài app thì mã đó mở trang gửi clip bằng tay.
3. **Quay**: bấm nút quay; app đếm ngược, quay, tải clip về và dựng. Clip nào cũng dựng lại được với kiểu khác.
4. **Chỉnh nhịp**: chia video thành từng đoạn, mỗi đoạn có tốc độ (0,1 tới 6 lần, tua ngược, đứng hình), thời lượng, hiệu ứng và màu riêng. Xem trước ngay trên clip đã quay, lưu thành mẫu, rồi dùng cho cả sự kiện hoặc chỉ dựng lại một clip.
5. **Màn hình khách**: video mới nhất và mã QR, dùng cho màn hình thứ hai hoặc TV. F11 để phủ kín màn hình.

Máy tính đang dùng Wi-Fi để nối GoPro thì cần thêm dây mạng hoặc USB Wi-Fi thứ hai cho khách tải video.
Video và clip gốc nằm trong `Videos/Ron360` (Windows) hoặc `Movies/Ron360` (Mac).

## Phát triển

```bash
npm install
npm run dev
npm run typecheck && npm test
npm run dist:win   # hoặc dist:mac, mỗi loại chạy trên đúng hệ máy đó
node --experimental-strip-types tests/e2e.cjs clip.mp4 ket-qua   # cả luồng với GoPro giả lập, cần playwright
CAMERA=phone node --experimental-strip-types tests/e2e.cjs clip.mp4 ket-qua   # như trên với iPhone giả lập
CAMERA=sim node --experimental-strip-types tests/e2e.cjs clip.mp4 ket-qua     # với app iPhone trong máy ảo đang mở
```

- `src/shared/timeline.ts`: các kiểu nhịp, tính giây nào của clip gốc ứng với giây nào của thành phẩm.
- `src/renderer/src/Editor.tsx`: màn hình Chỉnh nhịp; xem trước dùng chung bộ vẽ với lúc dựng thật.
- `src/main/ffmpeg.ts`: tách clip thành ảnh, và ghép khung hình cùng nhạc thành MP4.
- `src/renderer/src/render`: hiệu ứng, chạy trên card đồ hoạ trong một cửa sổ ẩn.
- `src/main/gopro.ts`, `src/renderer/src/ble.ts`: điều khiển GoPro theo [Open GoPro](https://gopro.github.io/OpenGoPro/).
- `src/main/phone.ts`, `ios/App/Link.swift`: iPhone chờ lệnh từ máy tính qua `/may/<mã>/cho`, gửi clip về `/may/<mã>/clip`.
- `src/main/server.ts`: trang tải video và trang nhận clip từ điện thoại trong mạng nội bộ.

App kèm chương trình `ffmpeg` (giấy phép GPL, file giấy phép nằm cạnh nó trong thư mục cài đặt), chạy như một chương trình riêng.
