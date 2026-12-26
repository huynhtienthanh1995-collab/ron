import { coverCrop } from '@shared/layout'
import { loadImage } from './compose'

const SEND_MAX = 1536

function cropTo(img: HTMLImageElement, aspect: number, max: number): HTMLCanvasElement {
  const c = coverCrop(img.naturalWidth, img.naturalHeight, aspect, 1)
  const k = Math.min(1, max / Math.max(c.w, c.h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(c.w * k))
  canvas.height = Math.max(1, Math.round(c.h * k))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** Ảnh gửi cho AI: cắt sẵn theo ô của khung để AI không vẽ phần sẽ bị cắt bỏ, thu nhỏ cho nhanh. */
export async function photoForAi(photo: string, aspect: number): Promise<string> {
  return cropTo(await loadImage(photo), aspect, SEND_MAX).toDataURL('image/jpeg', 0.9)
}

/** Cắt ảnh AI đúng ô; `label`: ghi thêm dòng "Ảnh tạo bằng AI" ở góc. */
export async function finishAi(image: string, aspect: number, label: boolean): Promise<string> {
  const canvas = cropTo(await loadImage(image), aspect, 4096)
  if (label) drawLabel(canvas)
  return canvas.toDataURL('image/jpeg', 0.94)
}

function drawLabel(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')!
  const size = Math.round(Math.min(canvas.width, canvas.height) * 0.03)
  const text = 'Ảnh tạo bằng AI'
  ctx.font = `600 ${size}px "Segoe UI", system-ui, sans-serif`
  const w = ctx.measureText(text).width + size * 1.4
  const h = size * 1.9
  const x = size * 1.2
  const y = canvas.height - h - size * 1.2
  ctx.fillStyle = 'rgba(0,0,0,0.5)'
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, h / 2)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + size * 0.7, y + h / 2)
}
