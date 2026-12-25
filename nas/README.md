# Bộ tự cập nhật RonBooth trên NAS

Chạy trên Synology DS923+ dưới dạng dự án Container Manager `ronbooth-updater` (`/docker/ronbooth-updater`).
Nó cài bản máy chủ và phát hành bản Windows mà không cần MacBook. Bản Mac vẫn phải build và phát hành trên MacBook.

## Cách hoạt động

- Cứ 5 phút, nó đọc `nas/release.json` trên nhánh `nas-release` của kho công khai `huynhtienthanh1995-collab/ron`
  qua GitHub API. Không cần token, và không mở cổng nào trên NAS.
- **Máy chủ (`server`):** tải commit đã ghi và kiểm SHA-256 từng file trong `server/`. Sau đó sao lưu nhỏ: mã, cùng
  mọi thứ trong `data/` trừ `albums`, `khach-gui`, `updates` và `private.pem`; thư mục nào trên 300 MB cũng được bỏ qua và ghi vào log.
  Tiếp theo nó ghi các file đã liệt kê và chạy `docker compose -p ronbooth-license up -d --build`, rồi kiểm tra:
  - `/api/health`;
  - `/admin`;
  - `/api/update` vẫn trả như trước;
  - một trang `/a/` cũ vẫn mở;
  - danh sách khách không đổi.

  Nếu một bước kiểm tra lỗi, nó khôi phục mã và dữ liệu đã sao lưu, build lại rồi kiểm tra lại.
  Nó không bao giờ ghi `docker-compose.yml`, `data/`, `db.json` hay `private.pem`.
- **Windows (`win`):** build bộ cài ngay trên NAS trong container `ronbooth-winbuild` (node:22-bookworm, không dùng wine,
  theo BUILD.md với `nowine.cjs`).
  - Container build chỉ thấy mã nguồn, các file điều khiển máy ảnh (chỉ đọc) và bộ nhớ đệm. Nó không có `docker.sock`,
    `data/` hay khoá. Mặc định chỉ dùng 2 trong 4 luồng CPU (CPU 2-3), ưu tiên thấp và tối đa 4 GB RAM.
  - Các file điều khiển máy ảnh Canon/Sony được lấy một lần từ bộ cài đang phát hành, kiểm SHA-256, rồi giữ trong
    `/docker/ronbooth-updater/private/camera-helper-win`. SDK không bao giờ lên GitHub.
  - Trước khi phát hành, nó kiểm:
    1. các file điều khiển máy ảnh đúng SHA-256 đã biết;
    2. so với bộ cài đang phát hành, chỉ `RonBooth.exe` và `resources/app.asar` khác, trừ các file ghi trong `allowChanged`;
    3. `app.asar` giống hệt `appAsarSha256` do luồng trên mây build từ cùng commit.
  - Sau đó nó ký bằng khoá phát hành đã có trên NAS và gửi tới `/api/release` của máy chủ (localhost).
    Máy chủ giữ 3 gói mới nhất, nên bản trước vẫn còn.
- **Kết quả:** `/docker/ronbooth-updater/state/status.json`, `state/win-last-build.json` và `logs/updater.log` (xem bằng File Station).
  Mỗi `id` chỉ chạy một lần; id lỗi không tự chạy lại.

## Phát hành từ một luồng trên mây (sau khi Thanh đồng ý)

1. Lấy nhánh `nas-release` (nhánh mồ côi, chỉ có `nas/`):
   `git fetch origin nas-release && git switch nas-release`.
2. Sửa `nas/release.json`. Luôn đặt `id` mới (chữ, số, `.`, `_`, `-`):

```json
{
  "id": "2026-12-26-a",
  "server": {
    "commit": "<mã commit đủ 40 ký tự, đã đẩy lên GitHub>",
    "files": { "Dockerfile": "<sha256>", "app.mjs": "<sha256>", "...": "..." }
  },
  "win": {
    "version": "0.1.23",
    "commit": "<mã commit đủ 40 ký tự; package.json ở đó phải là 0.1.23>",
    "appAsarSha256": "<sha256 của resources/app.asar trong bộ cài bạn build từ cùng commit>",
    "notes": "Ghi chú hiện trên booth"
  }
}
```

   - `server.files`: mọi file trong `server/` của commit, trừ `docker-compose.yml`, `.gitignore`, `HUONG-DAN-NAS.md`.
     Mỗi giá trị là `git show <commit>:server/<tên> | sha256sum`. Phải có `Dockerfile`, `package.json`, `index.mjs`, `app.mjs`.
     Nếu commit máy chủ giống bản NAS đang chạy, phần này được bỏ qua.
   - `win.appAsarSha256`: bung bộ cài bạn đã build:
     `7z x -obox RonBooth-Setup-X.exe && 7z x -oapp "$(find box -name app-64.7z)" && sha256sum app/resources/app.asar`.
   - Bỏ `server` hoặc `win` nếu bản này không có phần đó. Phần Windows chỉ chạy khi phần máy chủ đã cài được hoặc không cần cài.
   - Chạy thử, không cài và không phát hành: thêm `"dryRun": true` ở ngoài cùng, hoặc chỉ trong `win`.
     Chạy thử Windows thì không cần `appAsarSha256`; kết quả ghi `appAsarSha256` do NAS build.
   - Rút bản Windows lỗi: `{"id": "<id mới>", "winRevert": "0.1.23"}`. Lệnh này trả `latest-win-x64.json` về bản đã lưu
     ngay trước khi phát hành 0.1.23. Booth đã lên 0.1.23 thì không tự hạ xuống.
   - **Một file cho cả hai phần:** `release.json` chỉ có một bản. Khi thêm phần Windows, giữ nguyên khối `server` đang có
     (hoặc xoá nó nếu máy chủ đã cài rồi), đừng ghi đè cả file. Luôn `git pull` nhánh `nas-release` ngay trước khi sửa,
     và đợi `status.json` báo xong bản trước rồi mới đẩy bản sau: nếu NAS chưa kịp đọc, bản cũ bị bỏ qua mất.
3. Commit và đẩy lên `nas-release`. NAS nhận trong khoảng 5 phút (GitHub có thể chậm thêm khoảng 1 phút).
   Bản Windows mất thêm thời gian build (lần đầu lâu hơn vì phải tải Electron).
4. Luồng trên mây chưa đọc được NAS, vì mạng trên mây chặn cả hai địa chỉ. Hãy xem kết quả bằng
   `/api/update?platform=win-x64` từ máy có mạng, hoặc nhờ Thanh xem `status.json` trong File Station.

## Cài lại hoặc sửa bộ tự cập nhật

Chép các file này vào `/docker/ronbooth-updater` (thư mục `winbuild/` giữ nguyên tên).
Trong Container Manager, chọn dự án `ronbooth-updater`, dừng, xoá image `ronbooth-updater-ronbooth-updater` rồi build lại.
Image `ronbooth-winbuild` tự build lại khi cần; muốn build lại hẳn thì xoá image đó.
