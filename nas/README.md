# Bản đã duyệt cho máy chủ NAS

Bộ tự cập nhật trên NAS (`/docker/ronbooth-updater`) đọc `nas/release.json` ở nhánh này mỗi 5 phút.
Chỉ đẩy file này sau khi Thanh đồng ý phát hành.

```json
{
  "id": "2026-12-25-a",
  "server": {
    "commit": "<mã commit đủ 40 ký tự, đã có trên GitHub>",
    "files": { "app.mjs": "<sha256>", "...": "..." }
  }
}
```

- `id`: mỗi lần phát hành một id mới (chữ, số, `.`, `_`, `-`). Id đã chạy thì không chạy lại.
- `server.files`: mọi file trong `server/` của commit đó sẽ cài, kèm SHA-256. Không được có `docker-compose.yml`.
  Bắt buộc có `Dockerfile`, `package.json`, `index.mjs`, `app.mjs`.
- `"dryRun": true`: chỉ tải và kiểm SHA-256, không cài.
- Kết quả: NAS ghi vào `/docker/ronbooth-updater/state/status.json` và `logs/updater.log`.
