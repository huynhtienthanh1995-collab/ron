# Cài máy chủ tài khoản RonBooth lên Synology DS923+

Máy chủ này lo việc khách đăng ký bằng email (nhận mã 6 số), dùng thử 7 ngày mỗi email, và cấp key.
Bạn quản lý khách ở trang `/admin` (xem danh sách, gia hạn, khoá, thêm máy).

## 1. Cài Container Manager
Package Center → tìm **Container Manager** → Cài đặt.

## 2. Chép thư mục máy chủ lên NAS
1. Giải nén `ronbooth-license-server.zip` (trên Desktop của Mac, trong thư mục Ron Collection).
2. Mở File Station, vào thư mục `docker` (chưa có thì tạo), tạo thư mục con `ronbooth-license`.
3. Kéo toàn bộ file đã giải nén vào `docker/ronbooth-license`. Bên trong phải có thư mục `data` chứa file `private.pem`.
   File `private.pem` là khoá bí mật để ký key: không chia sẻ cho ai.

## 3. Sửa cấu hình
Mở `docker-compose.yml` bằng Text Editor của Synology (hoặc sửa trên Mac trước khi chép), đổi:
- `ADMIN_PASSWORD`: mật khẩu vào trang quản lý khách.
- `SMTP_USER`: địa chỉ Gmail dùng để gửi mã cho khách.
- `SMTP_PASS`: **mật khẩu ứng dụng** của Gmail đó (không phải mật khẩu Gmail thường).
  Tạo ở https://myaccount.google.com/apppasswords (tài khoản phải bật xác minh 2 bước), đặt tên "RonBooth", Google cho một chuỗi 16 ký tự.

## 4. Chạy
Container Manager → **Dự án (Project)** → **Tạo** → Tên `ronbooth-license`, Đường dẫn chọn `docker/ronbooth-license`,
Nguồn: "Dùng docker-compose.yml có sẵn" → Tiếp → Xong. Đợi build xong, trạng thái chuyển sang Đang chạy.
Thử trong mạng nhà: mở `http://<IP-của-NAS>:8787/admin` trên trình duyệt.

## 5. Mở ra Internet (để máy khách ở nơi khác dùng được)
1. **DDNS**: Control Panel → External Access → DDNS → Thêm → Nhà cung cấp Synology, đặt tên ví dụ `ronbooth.synology.me`,
   tích "Get a certificate from Let's Encrypt".
2. **Reverse Proxy**: Control Panel → Login Portal → Advanced → Reverse Proxy → Tạo:
   - Nguồn: HTTPS, Hostname `ronbooth.synology.me`, Cổng `8443`
   - Đích: HTTP, Hostname `localhost`, Cổng `8787`
3. **Chứng chỉ**: Control Panel → Security → Certificate → Settings, gán chứng chỉ `ronbooth.synology.me` cho dịch vụ reverse proxy vừa tạo.
4. **Router**: mở (port forward) cổng `8443` về địa chỉ IP của NAS.
5. Thử từ điện thoại dùng 4G: `https://ronbooth.synology.me:8443/admin`.

Gửi địa chỉ đó cho Claude để gắn vào app RonBooth.

## Sao lưu
Thư mục `data` chứa `db.json` (danh sách khách) và `private.pem`. Bật Hyper Backup hoặc Snapshot cho thư mục `docker`.
