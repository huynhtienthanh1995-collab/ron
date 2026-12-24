import { execFile } from 'node:child_process'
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

export function albumFiles(rec: SessionRecord, originals = true): { src: string; name: string }[] {
  const print = rec.compositeFile.endsWith('.gif')
    ? { src: rec.compositeFile, name: `${rec.id}-${rec.kind === 'boomerang' ? 'boomerang' : 'gif'}.gif` }
    : { src: rec.compositeFile, name: `${rec.id}-in.jpg` }
  const gif = rec.gifFile ? [{ src: rec.gifFile, name: `${rec.id}-gif.gif` }] : []
  if (!originals) return [print, ...gif]
  return [print, ...gif, ...rec.photoFiles.map((src, i) => ({ src, name: `${rec.id}-${i + 1}${path.extname(src) || '.jpg'}` }))]
}

export interface SyncResult {
  copied: number
  skipped: number
  errors: string[]
}

/** Chép một lượt vào mọi thư mục album. Không ném lỗi: lỗi được trả về để hiện và thử lại sau. */
export async function syncSession(
  rec: SessionRecord,
  ev: Pick<BoothEvent, 'name' | 'date'>,
  folders: string[],
  originals = true
): Promise<SyncResult> {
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
      for (const f of albumFiles(rec, originals)) {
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
export async function syncEvent(
  sessions: SessionRecord[],
  ev: Pick<BoothEvent, 'name' | 'date'>,
  folders: string[],
  originals = true
): Promise<SyncResult> {
  const total: SyncResult = { copied: 0, skipped: 0, errors: [] }
  for (const rec of sessions) {
    const r = await syncSession(rec, ev, folders, originals)
    total.copied += r.copied
    total.skipped += r.skipped
    for (const e of r.errors) if (!total.errors.includes(e)) total.errors.push(e)
  }
  return total
}

/** Tạo sẵn thư mục của sự kiện trong mọi thư mục album; trả về các đường dẫn đã tạo được. */
export async function ensureEventFolders(ev: Pick<BoothEvent, 'name' | 'date'>, folders: string[]): Promise<string[]> {
  const made: string[] = []
  for (const root of folders) {
    if (!root || !fs.existsSync(root)) continue
    const dir = path.join(root, folderName(ev))
    try {
      await fs.promises.mkdir(dir, { recursive: true })
      made.push(dir)
    } catch (e) {
      console.warn('[album] không tạo được thư mục', dir, (e as Error).message)
    }
  }
  return made
}

/**
 * Thư mục nằm trong Google Drive cho máy tính.
 * macOS: ~/Library/CloudStorage/GoogleDrive-...; Windows: ổ ảo (vd. G:\\My Drive) hoặc thư mục đồng bộ cùng tên.
 */
export function isGoogleDrivePath(p: string): boolean {
  if (/^[A-Z]:\\(?:.*\\)?(?:My Drive|Drive của tôi|Shared drives|Bộ nhớ dùng chung)(?:\\|$)/i.test(p.normalize('NFC'))) return true
  return /[\\/]CloudStorage[\\/]GoogleDrive-[^\\/]+[\\/]/.test(p)
}

/** Link xem một file trên web Google Drive từ mã file. */
export function driveFileUrl(id: string): string {
  return `https://drive.google.com/file/d/${id}/view`
}

/** Link mở thư mục trên web Google Drive từ mã thư mục. */
export function driveFolderUrl(id: string): string {
  return `https://drive.google.com/drive/folders/${id}`
}

/**
 * Đọc mã thư mục Google Drive mà app Google Drive gắn vào thư mục (thuộc tính mở rộng
 * com.google.drivefs.item-id#S; trên Windows là luồng dữ liệu phụ user.drive.id). Thư mục mới tạo cần vài giây để Drive cấp mã, nên chờ tối đa `waitMs`.
 */
export async function readDriveId(dir: string, waitMs = 30000, read = readXattr): Promise<string | null> {
  const until = Date.now() + waitMs
  for (;;) {
    const id = (await read(dir).catch(() => '')).trim()
    // Mã tạm của thư mục chưa đồng bộ xong có dạng "local-..."; chỉ nhận mã thật.
    if (/^[A-Za-z0-9_-]{10,}$/.test(id) && !id.startsWith('local')) return id
    if (Date.now() >= until) return null
    await new Promise((r) => setTimeout(r, 1500))
  }
}

function readXattr(dir: string): Promise<string> {
  if (process.platform === 'win32') return fs.promises.readFile(`${dir}:user.drive.id`, 'utf8')
  return new Promise((resolve, reject) =>
    execFile('xattr', ['-p', 'com.google.drivefs.item-id#S', dir], { timeout: 5000 }, (err, out) => (err ? reject(err) : resolve(String(out))))
  )
}
