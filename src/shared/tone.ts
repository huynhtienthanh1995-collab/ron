import type { Face } from './makeup'

/** Mức chỉnh (sáng, màu, da, trang điểm) cho một ảnh sau khi chụp. 0 là giữ nguyên, mỗi trục từ -100 đến 100. */
export interface Tone {
  /** Âm là tối hơn, dương là sáng hơn. */
  light: number
  /** Âm là lạnh hơn (xanh), dương là ấm hơn (vàng). */
  warm: number
  /** Làm mịn da 0..10. Trống là theo mức của sự kiện. */
  smooth?: number
  /** Son môi và má hồng 0..100. */
  lips?: number
  blush?: number
  /** Tông màu trang điểm (SHADES). */
  shade?: string
  /** Khuôn mặt tìm thấy trong ảnh. */
  faces?: Face[]
}

export const NO_TONE: Tone = { light: 0, warm: 0 }
export const TONE_MAX = 100

/** Kéo hết "Sáng" thì vùng tối sáng gấp 2^1.8 lần, đủ cứu ảnh thiếu khoảng hai khẩu. */
const LIGHT_STOPS = 1.8
/** Kéo hết "Ấm / lạnh" thì tỉ lệ đỏ trên xanh dương đổi 2^1.2 lần, cỡ ảnh chụp đèn vàng mà máy để cân bằng trắng ban ngày. */
const WARM_STOPS = 0.6

const clamp = (v: number): number => Math.min(TONE_MAX, Math.max(-TONE_MAX, Number.isFinite(v) ? v : 0))

export function hasTone(t?: Tone | null): t is Tone {
  return !!t && (clamp(t.light) !== 0 || clamp(t.warm) !== 0)
}

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** Bảng tra 256 mức cho từng kênh đỏ, xanh lá, xanh dương. */
export function toneTables(t: Tone): [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray] {
  const gain = 2 ** ((clamp(t.light) / TONE_MAX) * LIGHT_STOPS)
  const shift = (clamp(t.warm) / TONE_MAX) * WARM_STOPS
  const r = 2 ** shift
  const b = 2 ** -shift
  // Chia lại để đổi nhiệt độ màu không làm ảnh sáng lên hay tối đi.
  const norm = 0.2126 * r + 0.7152 + 0.0722 * b
  const table = (k: number): Uint8ClampedArray => {
    const out = new Uint8ClampedArray(256)
    for (let i = 0; i < 256; i++) {
      const x = toLinear(i / 255)
      // Vùng tối nhân đủ `gain`, càng gần trắng càng ít đổi: da và áo trắng không bị cháy.
      const lit = (x * gain) / (1 + x * (gain - 1))
      out[i] = Math.round(toSrgb(Math.min(1, lit * k)) * 255)
    }
    return out
  }
  return [table(r / norm), table(1 / norm), table(b / norm)]
}

/** Chỉnh tại chỗ (RGBA), giữ nguyên độ trong suốt. */
export function tonePixels(data: Uint8ClampedArray, t: Tone): void {
  const [r, g, b] = toneTables(t)
  for (let p = 0; p < data.length; p += 4) {
    data[p] = r[data[p]]
    data[p + 1] = g[data[p + 1]]
    data[p + 2] = b[data[p + 2]]
  }
}
