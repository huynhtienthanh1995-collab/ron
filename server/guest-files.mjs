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

/** opts: dir, now(), room() còn chỗ trên ổ đĩa không, company(email): { folder, over } của công ty mua, null nếu không thuộc công ty nào. */
export function createGuestFiles({ dir, now, room, company = () => null }) {
  /** Ảnh của công ty mua nằm riêng trong khach-gui/Công ty mua/<tên công ty>, để không lẫn với sự kiện trùng tên. */
  const orgDir = (folder) => path.join(dir, 'Công ty mua', folder)
  const usage = new Map()
  return {
    used: (folder) => usage.get(folder) ?? 0,
    /** Đếm lại dung lượng các thư mục của công ty. */
    async measure(folders) {
      for (const f of folders) {
        let n = 0
        for (const e of await fs.promises.readdir(orgDir(f), { recursive: true, withFileTypes: true }).catch(() => [])) {
          if (e.isFile()) n += (await fs.promises.stat(path.join(e.parentPath, e.name)).catch(() => null))?.size ?? 0
        }
        usage.set(f, n)
      }
    },

    /** Ghi ảnh ra ổ đĩa; trả về đường dẫn, hoặc null nếu không ghi được (ảnh vẫn tới booth để in như thường). */
    async save(title, jpeg, email) {
      const org = company(email)
      const folder = path.join(org ? orgDir(org.folder) : dir, folderName(title))
      const file = path.join(folder, `${vnTime(now())} ${crypto.randomBytes(3).toString('hex')}.jpg`)
      try {
        if (!room()) throw new Error('ổ đĩa sắp đầy')
        if (org?.over) throw new Error('công ty đã hết dung lượng')
        await fs.promises.mkdir(folder, { recursive: true })
        await fs.promises.writeFile(file, jpeg)
        if (org) usage.set(org.folder, (usage.get(org.folder) ?? 0) + jpeg.length)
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
