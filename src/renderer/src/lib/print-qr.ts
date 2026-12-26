import QRCode from 'qrcode'
import type { Rect } from '@shared/layout'

/** Nội dung mã mẫu khi xem trước, dài bằng link thật để mã trông giống lúc in. */
export const SAMPLE_QR = 'RonBooth - ma QR mau, ma that se mo trang tai anh cua khach'

/** Viền trắng tối thiểu quanh mã, tính bằng ô vuông của mã. */
const QUIET = 2

/**
 * Vẽ mã QR đen trên ô trắng. Mỗi ô vuông chiếm số điểm ảnh nguyên trên canvas để cạnh sắc, không nhoè khi in;
 * phần lẻ dồn vào viền trắng nên ô trắng luôn đúng cỡ đã đặt.
 */
export function drawQr(ctx: CanvasRenderingContext2D, text: string, r: Rect, scale: number): void {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const n = modules.size
  const raw = (r.w * scale) / (n + 2 * QUIET)
  // Ảnh xem trước nhỏ: ô vuông dưới 1 điểm ảnh thì đành vẽ lẻ.
  const px = (raw >= 1 ? Math.floor(raw) : raw) / scale
  const pad = Math.floor(((r.w - n * px) / 2) * scale) / scale
  ctx.save()
  ctx.fillStyle = '#fff'
  ctx.fillRect(r.x, r.y, r.w, r.h)
  ctx.fillStyle = '#000'
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) if (modules.get(y, x)) ctx.fillRect(r.x + pad + x * px, r.y + pad + y * px, px, px)
  }
  ctx.restore()
}
