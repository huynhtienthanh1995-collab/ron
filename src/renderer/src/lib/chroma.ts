import { coverCrop } from '@shared/layout'
import { keyPixels, type KeyOptions } from '@shared/chroma'

/** Tách phông trên canvas tại chỗ (canvas thành ảnh người có nền trong suốt). */
export function keyCanvas(c: HTMLCanvasElement, opts: KeyOptions): void {
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const img = ctx.getImageData(0, 0, c.width, c.height)
  keyPixels(img.data, opts)
  ctx.putImageData(img, 0, 0)
}

/** Vẽ ảnh nền phủ kín (cắt giữa) rồi đặt người đã tách phông lên trên. */
export function overBackground(person: HTMLCanvasElement, bg: CanvasImageSource & { width: number; height: number } | null): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = person.width
  out.height = person.height
  const ctx = out.getContext('2d')!
  if (bg) {
    const bw = (bg as HTMLImageElement).naturalWidth || bg.width
    const bh = (bg as HTMLImageElement).naturalHeight || bg.height
    const c = coverCrop(bw, bh, out.width, out.height)
    ctx.drawImage(bg, c.x, c.y, c.w, c.h, 0, 0, out.width, out.height)
  } else {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, out.width, out.height)
  }
  ctx.drawImage(person, 0, 0)
  return out
}
