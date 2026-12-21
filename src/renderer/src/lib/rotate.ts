import { loadImage } from './compose'

/** Xoay ảnh (data URL) theo chiều kim đồng hồ 90/180/270 độ, trả về JPEG. */
export async function rotateDataUrl(src: string, deg: number): Promise<string> {
  const d = ((deg % 360) + 360) % 360
  if (!d) return src
  const img = await loadImage(src)
  const swap = d === 90 || d === 270
  const c = document.createElement('canvas')
  c.width = swap ? img.naturalHeight : img.naturalWidth
  c.height = swap ? img.naturalWidth : img.naturalHeight
  const ctx = c.getContext('2d')!
  ctx.translate(c.width / 2, c.height / 2)
  ctx.rotate((d * Math.PI) / 180)
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2)
  return c.toDataURL('image/jpeg', 0.95)
}
