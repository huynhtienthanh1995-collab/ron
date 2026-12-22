# Cài RonBooth trên Windows

Cần Windows 10 (bản 1903) trở lên, chip Intel/AMD 64-bit.

1. Chạy `RonBooth-Setup-<phiên bản>.exe`. App tự cài và mở lên, không cần quyền quản trị.
2. Bộ cài chưa có chữ ký số nên Windows có thể hiện **Windows protected your PC**: bấm **More info → Run anyway**.
3. Lần đầu mở, Windows hỏi về tường lửa: bấm **Allow access**, chọn cả mạng Private và Public. Bấm nhầm Cancel thì khách quét QR không tải được ảnh;
   sửa ở Windows Security → Firewall → Allow an app through firewall → RonBooth.

Dữ liệu nằm ở `%APPDATA%\RonBooth\data`. Cài bản mới hoặc gỡ app không xoá ảnh.

## Khác bản Mac

- Không có nút AirDrop (chỉ Mac có). Zalo, QR, album Google Drive/NAS vẫn dùng như cũ.
- Không có gphoto2: máy Lumix, Nikon, Fuji qua USB chưa dùng được.
- Máy ảnh: xem [may-anh.md](may-anh.md). Máy in DNP: xem [may-in.md](may-in.md).

## Đóng gói và phát hành

```bash
npm run dist:win                          # tạo dist/RonBooth-Setup-<phiên bản>.exe
npm run release:win -- "Ghi chú thay đổi"  # đưa lên máy chủ để các máy Windows tự cập nhật
```

Trước khi `dist:win`, build chương trình Canon/Sony bản Windows vào `resources/camera-helper-win/` theo [native/README.md](../native/README.md).
