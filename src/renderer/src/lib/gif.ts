import { GIFEncoder } from 'gifenc'
import { bestPalette, colorLookup, ditherMotion, ditherPhoto, gifSize } from '@shared/gif-colors'
import { coverCrop } from '@shared/layout'
import { loadImage } from './compose'

/** Số điểm ảnh mỗi khung hình: đủ nét trên màn hình điện thoại mà file vẫn vài MB (khách tải bằng 4G). */
export const GIF_PIXELS = 1_000_000
/** Boomerang có khoảng 30 khung hình nên phải nhỏ hơn nhiều. */
const BOOMERANG_PIXELS = 230_000

export interface MotionOptions {
  /** Khung hình (data URL, hoặc canvas đã xử lý) theo thứ tự chụp. */
  frames: (string | HTMLCanvasElement)[]
  /** boomerang: chạy tới rồi lui; gif: nối từng tấm. */
  kind: 'gif' | 'boomerang'
  /** Tỉ lệ khung (rộng/cao); mặc định theo khung hình đầu, hoặc theo ảnh phủ. */
  aspect?: number
  overlay?: HTMLImageElement | null
  filterCss?: string
}

/** Ghép các khung hình thành GIF lặp vô hạn, trả về data URL. */
export async function buildGif(opts: MotionOptions): Promise<string> {
  const imgs = await Promise.all(
    opts.frames.map(async (f) => {
      const src = typeof f === 'string' ? await loadImage(f) : f
      return src instanceof HTMLCanvasElement ? { src, w: src.width, h: src.height } : { src, w: src.naturalWidth, h: src.naturalHeight }
    })
  )
  if (!imgs.length) throw new Error('Chưa có khung hình')
  const boom = opts.kind === 'boomerang'
  const first = imgs[0]
  const aspect = opts.overlay ? opts.overlay.naturalWidth / opts.overlay.naturalHeight : (opts.aspect ?? first.w / first.h)
  // Khung hình từ live view nhỏ: không phóng to, trừ khi cần chỗ cho ảnh phủ (logo, chữ) còn đọc được.
  const native = coverCrop(first.w, first.h, aspect, 1).w
  const { width, height } = gifSize(aspect, boom ? BOOMERANG_PIXELS : GIF_PIXELS, opts.overlay ? Math.max(native, 720) : native)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  const draw = (img: (typeof imgs)[number]): Uint8ClampedArray => {
    const c = coverCrop(img.w, img.h, width, height)
    ctx.filter = opts.filterCss && opts.filterCss !== 'none' ? opts.filterCss : 'none'
    ctx.drawImage(img.src, c.x, c.y, c.w, c.h, 0, 0, width, height)
    ctx.filter = 'none'
    if (opts.overlay) ctx.drawImage(opts.overlay, 0, 0, width, height)
    return ctx.getImageData(0, 0, width, height).data
  }
  // Nhường luồng giao diện để màn hình không bị đứng.
  const rest = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

  const gif = GIFEncoder()
  if (boom) {
    // Cả clip dùng chung một bảng màu để màu không nhấp nháy giữa các khung hình.
    const frames: Uint8ClampedArray[] = []
    for (const img of imgs) {
      frames.push(draw(img))
      await rest()
    }
    const palette = bestPalette(frames)
    const find = colorLookup(palette)
    const done: Uint8Array[] = []
    for (const f of frames) {
      done.push(ditherMotion(f, width, height, palette, find))
      await rest()
    }
    for (const index of [...done, ...done.slice(1, -1).reverse()]) {
      gif.writeFrame(index, width, height, { palette, delay: 70 })
      await rest()
    }
  } else {
    for (const img of imgs) {
      const data = draw(img)
      const palette = bestPalette([data])
      await rest()
      const index = ditherPhoto(data, width, height, palette)
      await rest()
      gif.writeFrame(index, width, height, { palette, delay: 600 })
      await rest()
    }
  }
  gif.finish()
  const bytes = gif.bytes()
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/gif;base64,${btoa(bin)}`
}
