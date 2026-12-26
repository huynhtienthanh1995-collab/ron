import type { Orientation, PaperKind, PrintQr, Slot, Template } from './types'

export const DPI = 300

/** Cạnh ngắn x cạnh dài (inch) của tờ giấy thật cho từng khổ. Dải 2x6 in trên giấy 4x6. */
export function paperInches(paper: PaperKind): [number, number] {
  if (paper === '5x7') return [5, 7]
  if (paper === '6x8') return [6, 8]
  if (paper === 'A4') return [210 / 25.4, 297 / 25.4]
  return [4, 6]
}

/** Khổ khung ứng với cỡ giấy (inch); cỡ lạ thì coi là 4x6. */
export function paperOf(inches: [number, number], strip = false): PaperKind {
  if (strip) return '2x6'
  return (['5x7', '6x8', 'A4'] as const).find((p) => paperInches(p).every((v, i) => Math.abs(v - inches[i]) < 0.01)) ?? '4x6'
}

/** Tên khổ cho người dùng, vd. "5x7 dọc". */
export function paperLabel(paper: PaperKind, orientation: Orientation): string {
  if (paper === '2x6') return 'Dải 2x6 (cắt đôi)'
  if (paper === 'A4') return orientation === 'portrait' ? 'A4 dọc' : 'A4 ngang'
  const [a, b] = paperInches(paper)
  return orientation === 'portrait' ? `${a}x${b} dọc` : `${b}x${a} ngang`
}

/** Kích thước (px) của một "trang thiết kế" của khung: cả tờ, hoặc một dải 2x6. */
export function designSize(paper: PaperKind, orientation: Orientation): { width: number; height: number } {
  if (paper === '2x6') return { width: 2 * DPI, height: 6 * DPI }
  const [a, b] = paperInches(paper).map((v) => Math.round(v * DPI))
  return orientation === 'portrait' ? { width: a, height: b } : { width: b, height: a }
}

/** Kích thước (px) của tờ in thật. Dải 2x6 được nhân đôi lên giấy 4x6 dọc. */
export function printSize(paper: PaperKind, orientation: Orientation): { width: number; height: number } {
  if (paper === '2x6') return { width: 4 * DPI, height: 6 * DPI }
  return designSize(paper, orientation)
}

/** Cạnh dài tối đa (px) của ảnh ghép lưu lại. */
const COMPOSE_LONG = 3600

/**
 * Hệ số phóng khi ghép ảnh để lưu, in và gửi khách: gấp đôi 300 dpi để các ô nhỏ còn đủ chi tiết khi khách phóng to.
 * Khổ lớn được giới hạn theo cạnh dài để file không quá nặng; A4 đã đủ lớn nên giữ nguyên, tránh phóng lẻ làm mềm khung.
 */
export function composeScale(paper: PaperKind, orientation: Orientation): number {
  const { width, height } = printSize(paper, orientation)
  const k = COMPOSE_LONG / Math.max(width, height)
  return k < 1.25 ? 1 : Math.min(2, k)
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Đổi ô tỉ lệ sang toạ độ pixel trong trang thiết kế. */
export function slotToRect(slot: Slot, width: number, height: number): Rect {
  return {
    x: Math.round(slot.x * width),
    y: Math.round(slot.y * height),
    w: Math.round(slot.w * width),
    h: Math.round(slot.h * height)
  }
}

/**
 * Vùng ảnh khách nằm dưới ảnh khung, tính bằng pixel của trang thiết kế.
 * Có ảnh khung phủ lên thì nới ô ra một chút: ô dò từ ảnh khung có thể lệch vài px so với lỗ trong suốt,
 * phần ảnh thừa nằm dưới viền khung nên không lộ, còn ô hụt thì lộ nền (khe xám quanh ảnh).
 */
export function photoRect(slot: Slot, width: number, height: number, hasOverlay: boolean): Rect {
  const r = slotToRect(slot, width, height)
  const bleed = hasOverlay ? Math.round(Math.max(width, height) * 0.006) : 0
  return { x: r.x - bleed, y: r.y - bleed, w: r.w + 2 * bleed, h: r.h + 2 * bleed }
}

/**
 * Cắt ảnh nguồn kiểu "cover": lấp đầy ô đích, giữ tỉ lệ, cắt phần thừa ở giữa.
 * Trả về vùng cần lấy trên ảnh nguồn.
 */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number): Rect {
  const srcRatio = srcW / srcH
  const dstRatio = dstW / dstH
  if (srcRatio > dstRatio) {
    const w = srcH * dstRatio
    return { x: (srcW - w) / 2, y: 0, w, h: srcH }
  }
  const h = srcW / dstRatio
  return { x: 0, y: (srcH - h) / 2, w: srcW, h }
}

/** Chia lưới cols x rows với lề ngoài, khe giữa và chừa chân khung (tỉ lệ 0..1). */
export function gridSlots(
  cols: number,
  rows: number,
  opts: { margin?: number; gap?: number; footer?: number; aspect?: number } = {}
): Slot[] {
  const margin = opts.margin ?? 0.04
  const gap = opts.gap ?? 0.02
  const footer = opts.footer ?? 0.12
  const areaW = 1 - margin * 2
  const areaH = 1 - margin * 2 - footer
  const w = (areaW - gap * (cols - 1)) / cols
  const h = (areaH - gap * (rows - 1)) / rows
  const slots: Slot[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      slots.push({ x: margin + c * (w + gap), y: margin + r * (h + gap), w, h })
    }
  }
  return slots
}

/** Các khung mặc định có sẵn khi cài app lần đầu (không dùng ảnh bên ngoài). */
export function defaultTemplates(): Template[] {
  return [
    {
      id: 'tpl-strip-3',
      name: 'Dải 2x6 - 3 ảnh (cắt đôi)',
      paper: '2x6',
      orientation: 'portrait',
      background: '#ffffff',
      slots: gridSlots(1, 3, { margin: 0.06, gap: 0.015, footer: 0.12 }),
      showCaption: true
    },
    {
      id: 'tpl-strip-4',
      name: 'Dải 2x6 - 4 ảnh (cắt đôi)',
      paper: '2x6',
      orientation: 'portrait',
      background: '#111111',
      slots: gridSlots(1, 4, { margin: 0.06, gap: 0.012, footer: 0.1 }),
      showCaption: true
    },
    {
      id: 'tpl-4x6-grid4',
      name: '4x6 dọc - lưới 4 ảnh',
      paper: '4x6',
      orientation: 'portrait',
      background: '#ffffff',
      slots: gridSlots(2, 2, { margin: 0.05, gap: 0.025, footer: 0.14 }),
      showCaption: true
    },
    {
      id: 'tpl-6x4-single',
      name: '6x4 ngang - 1 ảnh lớn',
      paper: '4x6',
      orientation: 'landscape',
      background: '#ffffff',
      slots: gridSlots(1, 1, { margin: 0.04, gap: 0, footer: 0.12 }),
      showCaption: true
    }
  ]
}

/** Cỡ mã QR in trên ảnh (mm). Ở 8 mm mỗi ô vuông của mã chỉ còn khoảng 2,5 chấm của máy in 300 dpi. */
export const QR_MM = { min: 8, max: 40, normal: 16 }

/** Lời nhắc khi mã nhỏ tới mức có thể khó quét, null nếu đủ lớn. */
export function qrSizeWarning(mm: number): string | null {
  if (mm < 11) return 'Mã dưới 11 mm rất nhỏ, chỉ quét được khi tờ in sắc nét. Hãy in thử và quét trước khi dùng.'
  if (mm < 14) return 'Mã nhỏ hơn 14 mm, một số điện thoại cũ có thể khó quét.'
  return null
}

/** Ô trắng chứa mã QR, tính bằng pixel của trang thiết kế, luôn nằm trọn trong trang. */
export function qrRect(qr: PrintQr, paper: PaperKind, orientation: Orientation): Rect {
  const { width, height } = designSize(paper, orientation)
  const side = Math.round((Math.min(QR_MM.max, Math.max(QR_MM.min, qr.mm)) / 25.4) * DPI)
  const at = (v: number, len: number): number => Math.round(Math.min(Math.max(v * len, 0), len - side))
  return { x: at(qr.x, width), y: at(qr.y, height), w: side, h: side }
}

/** Mã QR có đè lên ô ảnh nào không. */
export function qrHitsPhoto(qr: PrintQr, tpl: Pick<Template, 'paper' | 'orientation' | 'slots'>): boolean {
  const { width, height } = designSize(tpl.paper, tpl.orientation)
  const q = qrRect(qr, tpl.paper, tpl.orientation)
  return tpl.slots.some((s) => {
    const r = slotToRect(s, width, height)
    return q.x < r.x + r.w && r.x < q.x + q.w && q.y < r.y + r.h && r.y < q.y + q.h
  })
}

/** Chỗ đặt mã QR lúc mới bật: góc đầu tiên không đè lên ảnh khách, ưu tiên góc dưới bên phải. */
export function defaultQr(tpl: Pick<Template, 'paper' | 'orientation' | 'slots'>): PrintQr {
  const { width, height } = designSize(tpl.paper, tpl.orientation)
  const side = (QR_MM.normal / 25.4) * DPI
  // Lề 4 mm: máy in tràn viền cắt mất một ít ở mép giấy.
  const edge = (4 / 25.4) * DPI
  const right = (width - side - edge) / width
  const bottom = (height - side - edge) / height
  const corners = [[right, bottom], [edge / width, bottom], [right, edge / height], [edge / width, edge / height]]
  const all = corners.map(([x, y]): PrintQr => ({ x, y, mm: QR_MM.normal }))
  return all.find((q) => !qrHitsPhoto(q, tpl)) ?? all[0]
}

/** Kiểm tra ô hợp lệ: nằm trong khung và có kích thước dương. */
export function validateSlots(slots: Slot[]): string | null {
  if (slots.length === 0) return 'Khung cần ít nhất 1 ô ảnh'
  for (const [i, s] of slots.entries()) {
    if (s.w <= 0 || s.h <= 0) return `Ô ${i + 1} có kích thước không hợp lệ`
    if (s.x < 0 || s.y < 0 || s.x + s.w > 1.0001 || s.y + s.h > 1.0001) return `Ô ${i + 1} vượt ra ngoài khung`
  }
  return null
}
