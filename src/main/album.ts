import fs from 'node:fs'
import path from 'node:path'
import type { BoothEvent, SessionRecord } from '@shared/types'

/**
 * Album của sự kiện: chép ảnh của mỗi lượt vào các thư mục đồng bộ (vd. thư mục Google Drive
 * trên Mac, thư mục Synology Drive / NAS). App đồng bộ của Google hay NAS lo việc đẩy lên mạng,
 * nên mất mạng ở sự kiện cũng không sao: có mạng lại là tự đẩy.
 *
 * Cấu trúc: <thư mục>/<ngày> <tên sự kiện>/<mã lượt>-in.jpg, <mã lượt>-1.jpg, ...
 * Chép lại nhiều lần không sao: file đã có cùng dung lượng thì bỏ qua.
 */

/** Tên thư mục an toàn cho mọi hệ điều hành và NAS (bỏ ký tự cấm, giữ tiếng Việt). */
export function folderName(ev: Pick<BoothEvent, 'name' | 'date'>): string {
  const name = ev.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
  return `${ev.date} ${name || 'Sự kiện'}`.trim()
}

export function albumFiles(rec: SessionRecord): { src: string; name: string }[] {
  return [
    { src: rec.compositeFile, name: `${rec.id}-in.jpg` },
    ...rec.photoFiles.map((src, i) => ({ src, name: `${rec.id}-${i + 1}${path.extname(src) || '.jpg'}` }))
  ]
}

export interface SyncResult {
  copied: number
  skipped: number
  errors: string[]
}

/** Chép một lượt vào mọi thư mục album. Không ném lỗi: lỗi được trả về để hiện và thử lại sau. */
export async function syncSession(rec: SessionRecord, ev: Pick<BoothEvent, 'name' | 'date'>, folders: string[]): Promise<SyncResult> {
  const out: SyncResult = { copied: 0, skipped: 0, errors: [] }
  for (const root of folders) {
    if (!root) continue
    if (!fs.existsSync(root)) {
      out.errors.push(`Không thấy thư mục ${root} (ổ NAS hoặc Google Drive chưa kết nối?)`)
      continue
    }
    const dir = path.join(root, folderName(ev))
    try {
      await fs.promises.mkdir(dir, { recursive: true })
      for (const f of albumFiles(rec)) {
        if (!fs.existsSync(f.src)) continue
        const dst = path.join(dir, f.name)
        const size = fs.statSync(f.src).size
        if (fs.existsSync(dst) && fs.statSync(dst).size === size) {
          out.skipped++
          continue
        }
        // Chép vào file tạm rồi đổi tên, để app đồng bộ không đẩy lên file chép dở.
        const tmp = `${dst}.part`
        await fs.promises.copyFile(f.src, tmp)
        await fs.promises.rename(tmp, dst)
        out.copied++
      }
    } catch (e) {
      out.errors.push(`${dir}: ${(e as Error).message}`)
    }
  }
  return out
}

/** Chép mọi lượt còn thiếu của một sự kiện (dùng khi mở app, định kỳ, hoặc bấm nút trong Admin). */
export async function syncEvent(sessions: SessionRecord[], ev: Pick<BoothEvent, 'name' | 'date'>, folders: string[]): Promise<SyncResult> {
  const total: SyncResult = { copied: 0, skipped: 0, errors: [] }
  for (const rec of sessions) {
    const r = await syncSession(rec, ev, folders)
    total.copied += r.copied
    total.skipped += r.skipped
    for (const e of r.errors) if (!total.errors.includes(e)) total.errors.push(e)
  }
  return total
}
