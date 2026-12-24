/** Căn chỉnh tờ in cho từng khổ khung, bù phần máy in cắt lẹm. Ảnh lưu trên máy và album không đổi. */
export interface PrintAdjust {
  /** Phóng to/thu nhỏ khung (%), quanh tâm của khung (dải 2x6: quanh tâm từng dải). */
  scale: number
  /** Dời khung sang phải / xuống dưới (mm), số âm là trái / lên. */
  x: number
  y: number
  /** Dải 2x6: khoảng tách thêm giữa hai dải, hai bên đường cắt (mm). */
  gap: number
}

export const NO_ADJUST: PrintAdjust = { scale: 100, x: 0, y: 0, gap: 0 }

export const ADJUST_LIMITS: Record<keyof PrintAdjust, { min: number; max: number; step: number }> = {
  scale: { min: 85, max: 110, step: 0.5 },
  x: { min: -8, max: 8, step: 0.25 },
  y: { min: -8, max: 8, step: 0.25 },
  gap: { min: -4, max: 8, step: 0.25 }
}

/** Đưa số liệu đọc từ file cài đặt về khoảng cho phép. */
export function cleanAdjust(a?: Partial<PrintAdjust>): PrintAdjust {
  const out = { ...NO_ADJUST }
  for (const k of Object.keys(out) as (keyof PrintAdjust)[]) {
    const v = Number(a?.[k] ?? NO_ADJUST[k])
    if (Number.isFinite(v)) out[k] = Math.min(ADJUST_LIMITS[k].max, Math.max(ADJUST_LIMITS[k].min, v))
  }
  return out
}

export function isAdjusted(a?: Partial<PrintAdjust>): boolean {
  const c = cleanAdjust(a)
  return c.scale !== 100 || c.x !== 0 || c.y !== 0 || c.gap !== 0
}

/**
 * Vẽ lại tờ in (4 byte mỗi điểm, thứ tự màu tuỳ ý) theo căn chỉnh.
 * Dải 2x6 (`cols` = 2) chỉnh từng dải trong nửa tờ của nó, nên không dải nào lấn sang dải kia.
 * Chỗ trống lộ ra ở mép được kéo dài từ điểm ngoài cùng của khung, để viền liền màu chứ không thành vệt trắng.
 */
export function adjustPixels(src: Uint8Array | Uint8ClampedArray, width: number, height: number, cols: 1 | 2, adjust: Partial<PrintAdjust>, pxPerMm: number): Uint8ClampedArray {
  const a = cleanAdjust(adjust)
  const out = new Uint8ClampedArray(width * height * 4)
  const scale = a.scale / 100
  const cellW = width / cols
  // Với mỗi điểm đích, tìm hai điểm nguồn kề nhau và tỉ lệ pha giữa chúng.
  const axis = (n: number, from: number, size: number, shift: number): { i0: Int32Array; i1: Int32Array; f: Float32Array } => {
    const i0 = new Int32Array(n)
    const i1 = new Int32Array(n)
    const f = new Float32Array(n)
    const mid = (size - 1) / 2
    for (let i = 0; i < n; i++) {
      const p = Math.min(size - 1, Math.max(0, (i - mid - shift) / scale + mid))
      const lo = Math.floor(p)
      i0[i] = from + lo
      i1[i] = from + Math.min(size - 1, lo + 1)
      f[i] = p - lo
    }
    return { i0, i1, f }
  }
  const ys = axis(height, 0, height, a.y * pxPerMm)
  for (let c = 0; c < cols; c++) {
    const left = Math.round(c * cellW)
    const w = Math.round((c + 1) * cellW) - left
    const spread = cols === 2 ? ((c === 0 ? -1 : 1) * a.gap) / 2 : 0
    const xs = axis(w, left, w, (a.x + spread) * pxPerMm)
    for (let y = 0; y < height; y++) {
      const r0 = ys.i0[y] * width
      const r1 = ys.i1[y] * width
      const fy = ys.f[y]
      let o = (y * width + left) * 4
      for (let x = 0; x < w; x++) {
        const fx = xs.f[x]
        const p00 = (r0 + xs.i0[x]) * 4
        const p01 = (r0 + xs.i1[x]) * 4
        const p10 = (r1 + xs.i0[x]) * 4
        const p11 = (r1 + xs.i1[x]) * 4
        for (let k = 0; k < 4; k++) {
          const top = src[p00 + k] + (src[p01 + k] - src[p00 + k]) * fx
          const bottom = src[p10 + k] + (src[p11 + k] - src[p10 + k]) * fx
          out[o++] = top + (bottom - top) * fy
        }
      }
    }
  }
  return out
}
