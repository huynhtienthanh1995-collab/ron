import { detectSlots } from '@shared/detect'
import type { Slot } from '@shared/types'

/** Đọc ảnh khung, thu nhỏ còn khoảng 1000 px rồi dò các vùng trong suốt làm ô ảnh. */
export async function analyzeOverlay(path: string): Promise<{ slots: Slot[]; width: number; height: number } | null> {
  const src = await window.ronbooth.templates.readOverlay(path)
  if (!src) return null
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('Không đọc được ảnh khung'))
    i.src = src
  })
  const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * k))
  const h = Math.max(1, Math.round(img.naturalHeight * k))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const alpha = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) alpha[i] = data[i * 4 + 3]
  return { slots: detectSlots(alpha, w, h), width: img.naturalWidth, height: img.naturalHeight }
}
