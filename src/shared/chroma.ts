/**
 * Tách phông màu (chroma key) theo khoảng cách màu trong mặt phẳng CbCr, nên ít bị ảnh hưởng
 * bởi độ sáng tối của phông. Viết thuần để dùng cho cả xem trước (canvas) và ảnh in.
 */
export interface KeyOptions {
  color: string
  /** 0..100 */
  tolerance: number
  /** 0..100 */
  smoothness: number
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  const n = m ? parseInt(m[1], 16) : 0x00ff00
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const cbOf = (r: number, g: number, b: number): number => 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
const crOf = (r: number, g: number, b: number): number => 128 + 0.5 * r - 0.418688 * g - 0.081312 * b

/** Ghi kênh alpha vào `data` (RGBA): 0 là phông, 255 là người. Kèm khử ám màu phông ở viền. */
export function keyPixels(data: Uint8ClampedArray, opts: KeyOptions): void {
  const [kr, kg, kb] = hexToRgb(opts.color)
  const kcb = cbOf(kr, kg, kb)
  const kcr = crOf(kr, kg, kb)
  // Ngưỡng khoảng cách CbCr: độ nhạy 0..100 ứng với ~10..70.
  const t0 = 10 + (opts.tolerance / 100) * 60
  const t1 = t0 + 2 + (opts.smoothness / 100) * 40
  const greenKey = kg >= kr && kg >= kb
  const blueKey = kb > kr && kb > kg
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const dcb = cbOf(r, g, b) - kcb
    const dcr = crOf(r, g, b) - kcr
    const d = Math.sqrt(dcb * dcb + dcr * dcr)
    let a: number
    if (d <= t0) a = 0
    else if (d >= t1) a = 1
    else a = (d - t0) / (t1 - t0)
    // Khử ám xanh ở viền tóc/vai.
    if (a > 0) {
      if (greenKey && g > Math.max(r, b)) data[i + 1] = Math.max(r, b) + (g - Math.max(r, b)) * (1 - Math.min(1, 1.2 - a))
      else if (blueKey && b > Math.max(r, g)) data[i + 2] = Math.max(r, g) + (b - Math.max(r, g)) * (1 - Math.min(1, 1.2 - a))
    }
    data[i + 3] = Math.round(a * data[i + 3])
  }
}

/** Màu phông đoán từ viền ảnh (trung vị các điểm ở mép trên và hai mép bên). */
export function guessKeyColor(data: Uint8ClampedArray, w: number, h: number): string {
  const rs: number[] = []
  const gs: number[] = []
  const bs: number[] = []
  const take = (x: number, y: number): void => {
    const i = (y * w + x) * 4
    rs.push(data[i])
    gs.push(data[i + 1])
    bs.push(data[i + 2])
  }
  const step = Math.max(1, Math.floor(Math.min(w, h) / 40))
  for (let x = 0; x < w; x += step) take(x, Math.min(h - 1, 2))
  for (let y = 0; y < h * 0.7; y += step) {
    take(Math.min(w - 1, 2), Math.floor(y))
    take(Math.max(0, w - 3), Math.floor(y))
  }
  const med = (a: number[]): number => a.sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0
  return '#' + [med(rs), med(gs), med(bs)].map((v) => v.toString(16).padStart(2, '0')).join('')
}
