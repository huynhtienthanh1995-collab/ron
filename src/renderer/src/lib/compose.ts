import { composeScale, coverCrop, designSize, photoRect, printSize, qrRect } from '@shared/layout'
import type { BoothEvent, Template } from '@shared/types'
import { filterCss } from '@shared/filters'
import { sharpenPixels } from '@shared/sharpen'
import { hasTone, tonePixels, type Tone } from '@shared/tone'
import { hasMakeup } from '@shared/makeup'
import { smoothSkin } from './effects'
import { paintMakeup } from './makeup'
import type { KeyOptions } from '@shared/chroma'
import { keyCanvas, overBackground } from './chroma'
import { drawQr, SAMPLE_QR } from './print-qr'

export interface Look {
  /** Mã bộ lọc màu (FILTERS). */
  filter?: string
  /** Làm mịn da 0..10. */
  beauty?: number
  /** Phông xanh: tách phông rồi đặt lên ảnh nền. */
  chroma?: KeyOptions & { bg: HTMLImageElement | null }
  /** Chỉnh sáng, màu, da và trang điểm sau khi chụp, theo thứ tự ảnh. Chỉ đổi ảnh khách, không đổi khung hay ảnh nền. */
  tones?: Tone[]
  /** Làm nét nhẹ ảnh trong ô (ảnh để lưu và in). */
  sharpen?: boolean
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Không đọc được ảnh'))
    img.src = src
  })
}

/** Cắt ảnh vừa ô rồi áp phông xanh, chỉnh sáng, làm mịn da, trang điểm, bộ lọc màu và làm nét. `index`: ảnh thứ mấy, `scale`: hệ số so với cỡ 300 dpi. */
export function dressPhoto(img: HTMLImageElement, w: number, h: number, look: Look, index: number, scale = 1): HTMLCanvasElement {
  const c = coverCrop(img.naturalWidth, img.naturalHeight, w, h)
  const css = filterCss(look.filter)
  let work = document.createElement('canvas')
  work.width = Math.max(1, Math.round(w))
  work.height = Math.max(1, Math.round(h))
  const wctx = work.getContext('2d', { willReadFrequently: true })!
  wctx.imageSmoothingQuality = 'high'
  wctx.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, work.width, work.height)
  // Tách phông theo màu gốc rồi mới chỉnh, không thì phông đổi màu và tách hỏng.
  if (look.chroma) keyCanvas(work, look.chroma)
  const tone = look.tones?.[index]
  if (hasTone(tone)) {
    const px = wctx.getImageData(0, 0, work.width, work.height)
    tonePixels(px.data, tone)
    wctx.putImageData(px, 0, 0)
  }
  if (look.chroma) {
    work = overBackground(work, look.chroma.bg)
  }
  // Da và son nhận theo màu thật nên làm trước bộ lọc (ảnh đen trắng thì không còn màu da để nhận).
  const smooth = tone?.smooth ?? look.beauty
  if (smooth) smoothSkin(work, smooth)
  if (hasMakeup(tone)) paintMakeup(work, tone!, c, img.naturalWidth, img.naturalHeight)
  if (css !== 'none') {
    const f = document.createElement('canvas')
    f.width = work.width
    f.height = work.height
    const fctx = f.getContext('2d', { willReadFrequently: true })!
    fctx.filter = css
    fctx.drawImage(work, 0, 0)
    work = f
  }
  if (look.sharpen) {
    const sctx = work.getContext('2d', { willReadFrequently: true })!
    const px = sctx.getImageData(0, 0, work.width, work.height)
    sharpenPixels(px.data, work.width, work.height, scale)
    sctx.putImageData(px, 0, 0)
  }
  return work
}

/** Vẽ một "trang thiết kế" (4x6 hoặc một dải 2x6) gồm ảnh, overlay và chú thích. */
async function drawDesign(
  ctx: CanvasRenderingContext2D,
  tpl: Template,
  photos: (HTMLImageElement | null)[],
  overlay: HTMLImageElement | null,
  ev: Pick<BoothEvent, 'name' | 'date' | 'accentColor'> | null,
  ox: number,
  look: Look,
  cache: Map<string, HTMLCanvasElement>,
  scale: number,
  qr: string | null
): Promise<void> {
  const { width, height } = designSize(tpl.paper, tpl.orientation)
  ctx.save()
  ctx.translate(ox, 0)
  ctx.fillStyle = tpl.background
  ctx.fillRect(0, 0, width, height)

  tpl.slots.forEach((slot, i) => {
    const r = photoRect(slot, width, height, !!overlay)
    const img = photos[i]
    if (!img) {
      ctx.fillStyle = 'rgba(128,128,128,0.35)'
      ctx.fillRect(r.x, r.y, r.w, r.h)
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      ctx.font = `bold ${Math.round(r.h * 0.25)}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(i + 1), r.x + r.w / 2, r.y + r.h / 2)
      return
    }
    if (!look.beauty && !look.sharpen && filterCss(look.filter) === 'none' && !look.chroma && !look.tones?.[i]) {
      const c = coverCrop(img.naturalWidth, img.naturalHeight, r.w, r.h)
      ctx.drawImage(img, c.x, c.y, c.w, c.h, r.x, r.y, r.w, r.h)
      return
    }
    // Xử lý ảnh ở đúng số điểm ảnh của ô trên canvas (dải 2x6 vẽ 2 lần nên giữ lại bản đã xử lý).
    const key = `${i}`
    let done = cache.get(key)
    if (!done) {
      done = dressPhoto(img, r.w * scale, r.h * scale, look, i, scale)
      cache.set(key, done)
    }
    ctx.drawImage(done, r.x, r.y, r.w, r.h)
  })

  if (overlay) {
    ctx.drawImage(overlay, 0, 0, width, height)
  } else if (tpl.showCaption && ev) {
    const last = tpl.slots.reduce((m, s) => Math.max(m, s.y + s.h), 0)
    const footerTop = last * height
    const footerH = height - footerTop
    const dark = isDark(tpl.background)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = ev.accentColor || (dark ? '#fff' : '#111')
    const titleSize = Math.min(footerH * 0.38, width / Math.max(8, ev.name.length * 0.62))
    ctx.font = `600 ${Math.round(titleSize)}px "Segoe UI", system-ui, sans-serif`
    ctx.fillText(ev.name, width / 2, footerTop + footerH * 0.42)
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.55)'
    ctx.font = `${Math.round(titleSize * 0.5)}px "Segoe UI", system-ui, sans-serif`
    ctx.fillText(formatDate(ev.date), width / 2, footerTop + footerH * 0.74)
  }
  if (tpl.qr && qr) drawQr(ctx, qr, qrRect(tpl.qr, tpl.paper, tpl.orientation), scale)
  ctx.restore()
}

/**
 * Ghép ảnh thành tờ in hoàn chỉnh (JPEG data URL).
 * Dải 2x6 được vẽ 2 lần cạnh nhau trên khổ 4x6 để máy in cắt đôi.
 * `qr`: link in thành mã QR nếu khung có đặt; bỏ trống thì vẽ mã mẫu (xem trước), null thì không vẽ.
 */
export async function composePrint(
  tpl: Template,
  photoUrls: (string | null)[],
  ev: Pick<BoothEvent, 'name' | 'date' | 'accentColor'> | null,
  opts: { scale?: number; quality?: number; qr?: string | null } & Look = {}
): Promise<string> {
  const scale = opts.scale ?? 1
  const { width, height } = printSize(tpl.paper, tpl.orientation)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.imageSmoothingQuality = 'high'

  const photos = await Promise.all(photoUrls.map((u) => (u ? loadImage(u) : Promise.resolve(null))))
  let overlay: HTMLImageElement | null = null
  if (tpl.overlayPath) {
    const data = await window.ronbooth.templates.readOverlay(tpl.overlayPath)
    if (data) overlay = await loadImage(data)
  }

  const copies = tpl.paper === '2x6' ? 2 : 1
  const stripW = designSize(tpl.paper, tpl.orientation).width
  const cache = new Map<string, HTMLCanvasElement>()
  for (let k = 0; k < copies; k++) await drawDesign(ctx, tpl, photos, overlay, ev, k * stripW, opts, cache, scale, opts.qr === undefined ? SAMPLE_QR : opts.qr)
  return canvas.toDataURL('image/jpeg', opts.quality ?? 0.93)
}

/** Ghép tờ ảnh để lưu, in và gửi khách: độ phân giải cao, ảnh trong ô được làm nét nhẹ. */
export function composeFinal(
  tpl: Template,
  photoUrls: (string | null)[],
  ev: Pick<BoothEvent, 'name' | 'date' | 'accentColor'> | null,
  look: Look,
  qr: string | null
): Promise<string> {
  return composePrint(tpl, photoUrls, ev, { ...look, qr, sharpen: true, scale: composeScale(tpl.paper, tpl.orientation) })
}

function isDark(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return false
  const n = parseInt(m[1], 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b < 128
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return y && m && d ? `${d}.${m}.${y}` : iso
}
