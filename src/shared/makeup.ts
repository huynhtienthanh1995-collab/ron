import type { Tone } from './tone'

/** Điểm theo tỉ lệ 0..1 của ảnh gốc. */
export type Point = [number, number]

/** Các vùng trang điểm của một khuôn mặt, tính theo ảnh gốc nên cắt vào ô nào cũng dùng được. */
export interface Face {
  /** Viền khuôn mặt. */
  oval: Point[]
  lips: Point[]
  /** Khoảng giữa hai môi (răng), không tô. */
  mouth: Point[]
  cheeks: [Point, Point]
  /** Khách chạm để không trang điểm người này. */
  off?: boolean
}

export interface Shade {
  id: string
  label: string
  lip: string
  blush: string
  /** Môi đậm hơn màu môi thật bao nhiêu: 1 là giữ độ sáng cũ. */
  depth: number
}

export const SHADES: Shade[] = [
  { id: 'hong', label: 'Hồng', lip: '#c8465f', blush: '#e8746f', depth: 0.88 },
  { id: 'cam', label: 'Cam đất', lip: '#c04a33', blush: '#e67d58', depth: 0.82 },
  { id: 'do', label: 'Đỏ', lip: '#b8142a', blush: '#e4685f', depth: 0.68 }
]

export const MAKEUP_MAX = 100
const LIP_MAX = 0.8
const BLUSH_MAX = 0.38

const level = (v?: number): number => Math.min(1, Math.max(0, Number(v) || 0) / MAKEUP_MAX)

export function hasMakeup(t?: Tone | null): boolean {
  return !!t && level(t.lips) + level(t.blush) > 0 && !!t.faces?.some((f) => !f.off)
}

/** Mức tô thật của son và má hồng, 0..1. */
export function makeupAmounts(t: Tone): { lips: number; blush: number; shade: Shade } {
  return { lips: level(t.lips) * LIP_MAX, blush: level(t.blush) * BLUSH_MAX, shade: SHADES.find((s) => s.id === t.shade) ?? SHADES[0] }
}

export function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/**
 * Nhuộm màu tại chỗ (RGBA) theo mặt nạ (kênh alpha của `mask`, cùng cỡ).
 * Chỉ mượn sắc của màu son, độ sáng lấy theo chính vùng đó: giữ được bóng, nếp môi, và hợp cả da sáng, da ngăm lẫn ảnh tối.
 */
export function tintPixels(data: Uint8ClampedArray, mask: Uint8ClampedArray, color: [number, number, number], amount: number, depth: number): void {
  const luma = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2]
  for (let p = 0; p < data.length; p += 4) {
    if (!mask[p + 3]) continue
    const a = (mask[p + 3] / 255) * amount
    const k = ((0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / luma) * depth
    for (let c = 0; c < 3; c++) data[p + c] += (Math.min(255, color[c] * k) - data[p + c]) * a
  }
}

/** Răng ít đỏ hơn môi khoảng 25 đến 30%, vệt bóng trên môi chỉ khoảng 15%: từ mức này trở xuống thì không tô, tăng dần tới khi tô đủ. */
const TEETH = 0.73
const LIP_EDGE = 0.08

/**
 * Bớt mặt nạ son ở răng: lưới khuôn mặt có lúc lệch vài điểm ảnh nên son lem lên răng khi cười.
 * So độ đỏ (đỏ trên xanh lá) với chính môi trong ảnh, nên đèn vàng hay ảnh đã chỉnh màu vẫn phân biệt được.
 * `near` (kênh alpha) là vùng sát mép miệng: chỉ xét ở đó, để vệt bóng giữa môi vẫn được tô.
 */
export function spareTeeth(data: Uint8ClampedArray, mask: Uint8ClampedArray, near: Uint8ClampedArray): void {
  const red = (p: number): number => (data[p] + 1) / (data[p + 1] + 1)
  const lips: number[] = []
  for (let p = 0; p < data.length; p += 4) if (mask[p + 3] > 200) lips.push(red(p))
  if (!lips.length) return
  const usual = lips.sort((a, b) => a - b)[lips.length >> 1]
  for (let p = 0; p < data.length; p += 4) {
    if (!mask[p + 3] || !near[p + 3]) continue
    const lip = Math.min(1, Math.max(0, (red(p) / usual - TEETH) / LIP_EDGE))
    mask[p + 3] *= 1 - (near[p + 3] / 255) * (1 - lip)
  }
}

const mid = (f: Face): Point => [(f.cheeks[0][0] + f.cheeks[1][0]) / 2, (f.cheeks[0][1] + f.cheeks[1][1]) / 2]

/** Bề ngang và bề cao khuôn mặt theo tỉ lệ ảnh. */
export function faceBox(f: Face): { x: number; y: number; w: number; h: number } {
  const xs = f.oval.map((p) => p[0])
  const ys = f.oval.map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Gộp kết quả dò ở nhiều vùng chồng nhau: một người chỉ giữ một lần (lần dò trước được ưu tiên), xếp từ trái sang phải. */
export function mergeFaces(found: Face[]): Face[] {
  const out: Face[] = []
  for (const f of found) {
    const b = faceBox(f)
    const m = mid(f)
    const same = out.some((o) => {
      const ob = faceBox(o)
      const om = mid(o)
      return Math.abs(m[0] - om[0]) < Math.max(b.w, ob.w) / 2 && Math.abs(m[1] - om[1]) < Math.max(b.h, ob.h) / 2
    })
    if (!same) out.push(f)
  }
  return out.sort((a, b) => mid(a)[0] - mid(b)[0])
}
