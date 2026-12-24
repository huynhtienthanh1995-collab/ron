import fs from 'node:fs'
import path from 'node:path'
import { app, nativeImage } from 'electron'
import { adjustPixels, isAdjusted, type PrintAdjust } from '@shared/print-adjust'

/** Tạo bản đã căn chỉnh để gửi máy in. Không có căn chỉnh thì trả về chính ảnh gốc. */
export function adjustedFile(file: string, strip: boolean, shortInches: number, adjust?: Partial<PrintAdjust>): string {
  if (!isAdjusted(adjust)) return file
  const img = nativeImage.createFromPath(file)
  if (img.isEmpty()) throw new Error('Không đọc được ảnh để căn chỉnh')
  const { width, height } = img.getSize()
  const pxPerMm = Math.min(width, height) / shortInches / 25.4
  const px = adjustPixels(img.toBitmap(), width, height, strip ? 2 : 1, adjust!, pxPerMm)
  const jpeg = nativeImage.createFromBitmap(Buffer.from(px.buffer), { width, height }).toJPEG(96)
  const dir = path.join(app.getPath('temp'), 'ronbooth-in')
  fs.mkdirSync(dir, { recursive: true })
  // Giữ bản của lần in trước vì hàng đợi máy in có thể còn đọc; bản cũ hơn một giờ thì dọn.
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f)
    try {
      if (Date.now() - fs.statSync(p).mtimeMs > 3600_000) fs.unlinkSync(p)
    } catch {
      // đang được dùng: để lần sau
    }
  }
  const dst = path.join(dir, `${Date.now()}.jpg`)
  fs.writeFileSync(dst, jpeg)
  return dst
}
