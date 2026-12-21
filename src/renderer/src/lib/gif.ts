import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { coverCrop } from '@shared/layout'
import { loadImage } from './compose'

export interface MotionOptions {
  /** Khung hình (data URL) theo thứ tự chụp. */
  frames: string[]
  /** boomerang: chạy tới rồi lui; gif: nối từng tấm. */
  kind: 'gif' | 'boomerang'
  width?: number
  /** Tỉ lệ khung (rộng/cao); mặc định theo khung hình đầu, hoặc theo ảnh phủ. */
  aspect?: number
  overlay?: HTMLImageElement | null
  filterCss?: string
}

/** Ghép các khung hình thành GIF lặp vô hạn, trả về data URL. */
export async function buildGif(opts: MotionOptions): Promise<string> {
  const imgs = await Promise.all(opts.frames.map(loadImage))
  if (!imgs.length) throw new Error('Chưa có khung hình')
  const aspect = opts.overlay ? opts.overlay.naturalWidth / opts.overlay.naturalHeight : (opts.aspect ?? imgs[0].naturalWidth / imgs[0].naturalHeight)
  const width = opts.width ?? (opts.kind === 'boomerang' ? 540 : 720)
  const height = Math.round(width / aspect)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  let order = imgs.map((_, i) => i)
  if (opts.kind === 'boomerang') order = [...order, ...order.slice(1, -1).reverse()]
  const delay = opts.kind === 'boomerang' ? 70 : 600
  const gif = GIFEncoder()
  for (const i of order) {
    const img = imgs[i]
    const c = coverCrop(img.naturalWidth, img.naturalHeight, width, height)
    ctx.filter = opts.filterCss && opts.filterCss !== 'none' ? opts.filterCss : 'none'
    ctx.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, width, height)
    ctx.filter = 'none'
    if (opts.overlay) ctx.drawImage(opts.overlay, 0, 0, width, height)
    const { data } = ctx.getImageData(0, 0, width, height)
    const palette = quantize(data, 256)
    gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay })
    // Nhường luồng giao diện để màn hình không bị đứng.
    await new Promise((r) => setTimeout(r, 0))
  }
  gif.finish()
  const bytes = gif.bytes()
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/gif;base64,${btoa(bin)}`
}
