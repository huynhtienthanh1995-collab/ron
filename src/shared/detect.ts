import type { Orientation, PaperKind, Slot } from './types'

/**
 * Tự dò ô ảnh trong file PNG khung: mỗi vùng trong suốt liền nhau đủ lớn là một ô.
 * `alpha` là độ trong suốt của từng điểm ảnh (0 = trong suốt hẳn), kích thước w x h
 * (nên thu nhỏ ảnh còn khoảng 400 px trước khi dò cho nhanh).
 * Trả về các ô theo thứ tự đọc: từ trên xuống, cùng hàng thì từ trái sang.
 */
export function detectSlots(
  alpha: ArrayLike<number>,
  w: number,
  h: number,
  opts: { threshold?: number; minArea?: number; bleed?: number } = {}
): Slot[] {
  const threshold = opts.threshold ?? 128
  // Vùng nhỏ hơn 1% khung là chi tiết trang trí, không phải ô ảnh.
  const minArea = (opts.minArea ?? 0.01) * w * h
  // Nới ô ra một chút để ảnh nằm lọt dưới viền khung, không lộ khe hở.
  const bleed = opts.bleed ?? 0.004
  const seen = new Uint8Array(w * h)
  const found: (Slot & { area: number })[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || alpha[start] >= threshold) continue
    let minX = w, minY = h, maxX = 0, maxY = 0, area = 0
    seen[start] = 1
    stack.push(start)
    while (stack.length) {
      const p = stack.pop()!
      const x = p % w
      const y = (p - x) / w
      area++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const next = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]
      for (const q of next) {
        if (q >= 0 && !seen[q] && alpha[q] < threshold) {
          seen[q] = 1
          stack.push(q)
        }
      }
    }
    if (area < minArea) continue
    const bw = maxX - minX + 1
    const bh = maxY - minY + 1
    // Cả khung gần như trong suốt: không phải ô.
    if (bw * bh > 0.95 * w * h) continue
    const x0 = Math.max(0, minX / w - bleed)
    const y0 = Math.max(0, minY / h - bleed)
    const x1 = Math.min(1, (maxX + 1) / w + bleed)
    const y1 = Math.min(1, (maxY + 1) / h + bleed)
    found.push({ x: round(x0), y: round(y0), w: round(x1 - x0), h: round(y1 - y0), area })
  }
  // Thứ tự đọc: ô có tâm lệch nhau dưới 5% chiều cao được coi là cùng hàng.
  found.sort((a, b) => {
    const ay = a.y + a.h / 2
    const by = b.y + b.h / 2
    return Math.abs(ay - by) < 0.05 ? a.x - b.x : ay - by
  })
  return found.map(({ x, y, w, h }) => ({ x, y, w, h }))
}

const round = (v: number): number => Math.round(v * 10000) / 10000

/** Đoán khổ in theo tỉ lệ ảnh khung. Không khớp khổ nào thì trả về null. */
export function guessPaper(w: number, h: number): { paper: PaperKind; orientation: Orientation } | null {
  const r = w / h
  // Chọn khổ có tỉ lệ gần nhất, lệch không quá 4%. A4 rất gần 5x7 và 4x6 nên phải khớp trong 1%.
  const opts: [number, PaperKind, Orientation][] = [
    [1 / 3, '2x6', 'portrait'],
    [2 / 3, '4x6', 'portrait'],
    [3 / 2, '4x6', 'landscape'],
    [5 / 7, '5x7', 'portrait'],
    [7 / 5, '5x7', 'landscape'],
    [3 / 4, '6x8', 'portrait'],
    [4 / 3, '6x8', 'landscape'],
    [210 / 297, 'A4', 'portrait'],
    [297 / 210, 'A4', 'landscape']
  ]
  let best: { paper: PaperKind; orientation: Orientation } | null = null
  let bestD = 0.04
  for (const [t, paper, orientation] of opts) {
    const d = Math.abs(r - t) / t
    if (d < bestD && (paper !== 'A4' || d < 0.01)) {
      bestD = d
      best = { paper, orientation }
    }
  }
  if (best) return best
  return null
}
