# Cho bộ tự cập nhật trên NAS đọc kho riêng tư

NAS tự tạo một khoá chỉ đọc (deploy key) và dùng nó để lấy mã nguồn từ GitHub. Khoá bí mật nằm ở
`private/github-key` trên NAS, không gửi đi đâu. Khoá công khai nằm ở `KHOA-CONG-KHAI-GITHUB.txt`,
được thêm vào GitHub ở Settings > Deploy keys, **không** bật "Allow write access". Khoá này không hết hạn.

Kho còn công khai thì khi khoá chưa dùng được, NAS vẫn đọc theo đường cũ. Booth không bị ảnh hưởng: booth lấy bản mới từ NAS.

## Cài lên NAS

`updater.mjs` trên NAS mới hơn bản trong thư viện dự án (đã sửa bước gửi bản Windows ngày 25/12), nên phải vá bản
đang chạy, không chép đè.

1. Kiểm `state/status.json` và `logs/updater.log`: không có bản nào đang cài hay đang build.
2. Sao lưu `updater.mjs` và `Dockerfile` trong `/docker/ronbooth-updater`.
3. `node va.mjs updater.mjs updater.new.mjs`, rồi `node --check updater.new.mjs`. Nếu `va.mjs` báo lỗi thì dừng.
4. Chép `github.mjs` và `updater.mjs` mới vào thư mục; trong `Dockerfile` đang có, thêm `git openssh-client openssh-keygen`
   vào dòng `apk add` và `github.mjs` vào dòng `COPY`.
5. Build image xong mới thay container. Build lỗi thì trả lại hai file đã sao lưu.

## Kiểm tra

`state/status.json`:

- `githubSource: "cong-khai"`: khoá chưa dùng được, `githubKeyError` ghi lý do. Chưa được chuyển kho sang riêng tư.
- `githubSource: "khoa"`: đọc được bằng khoá. GitHub đòi khoá hợp lệ trên đường này cả khi kho công khai,
  nên đây là phép thử thật cho lúc kho đã riêng tư.

Sau đó đẩy một `nas/release.json` có `"dryRun": true` (phần `server` của bản đang chạy) để thử cả bước tải mã nguồn;
`lastResult` phải là `dry-run-ok`.
