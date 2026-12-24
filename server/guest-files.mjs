// Giữ lại ảnh khách gửi từ điện thoại để in: data/khach-gui/<tên sự kiện>/<ngày giờ>.jpg, xem được bằng File Station.
// Không có đường nào trên web mở được thư mục này.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

/** Tên thư mục an toàn trên NAS, Windows và Mac. Thư mục mã hoá của Synology chỉ cho tên dài 143 byte. */
export function folderName(title) {
  let s = String(title ?? '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.@#~]+/, '')
  while (Buffer.byteLength(s) > 120) s = [...s].slice(0, -1).join('')
  s = s.replace(/[\s.]+$/, '')
  return s || 'Sự kiện chưa đặt tên'
}

/** Giờ Việt Nam, vd. 2026-12-25 19.30.05 */
export const vnTime = (t) => new Date(t + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '.')

/** opts: dir, now(), room() còn chỗ trên ổ đĩa không. */
export function createGuestFiles({ dir, now, room }) {
  return {
    /** Ghi ảnh ra ổ đĩa; trả về đường dẫn, hoặc null nếu không ghi được (ảnh vẫn tới booth để in như thường). */
    async save(title, jpeg) {
      const folder = path.join(dir, folderName(title))
      const file = path.join(folder, `${vnTime(now())} ${crypto.randomBytes(3).toString('hex')}.jpg`)
      try {
        if (!room()) throw new Error('ổ đĩa sắp đầy')
        await fs.promises.mkdir(folder, { recursive: true })
        await fs.promises.writeFile(file, jpeg)
        return file
      } catch (e) {
        console.error('[khách gửi] không lưu được ảnh:', e?.message ?? e)
        await fs.promises.rm(file, { force: true }).catch(() => undefined)
        return null
      }
    },
    async drop(file) {
      if (file) await fs.promises.rm(file, { force: true }).catch(() => undefined)
    }
  }
}
