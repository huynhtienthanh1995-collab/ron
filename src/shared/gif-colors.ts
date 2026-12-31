import { quantize } from 'gifenc'

// GIF chỉ có 256 màu mỗi khung hình. Hai việc dưới đây quyết định ảnh trông mịn hay bị vằn:
// chọn 256 màu thật sát ảnh, và rải sai số màu sang điểm ảnh bên cạnh (dithering).

export type Palette = number[][]

/** Độ lệch màu theo mắt người: xanh lá nhạy nhất. */
const WR = 2
const WG = 4
const WB = 3

/** Số điểm ảnh lấy mẫu để chọn bảng màu; nhiều hơn chỉ chậm thêm chứ không đẹp hơn. */
const SAMPLES = 40000

function nearest(p: Float32Array, n: number, r: number, g: number, b: number): number {
  let best = 0
  let min = Infinity
  for (let k = 0, j = 0; k < n; k++, j += 3) {
    const dr = r - p[j]
    const dg = g - p[j + 1]
    const db = b - p[j + 2]
    const d = WR * dr * dr + WG * dg * dg + WB * db * db
    if (d < min) {
      min = d
      best = k
    }
  }
  return best
}

const flat = (palette: Palette): Float32Array => Float32Array.from(palette.flatMap((c) => [c[0], c[1], c[2]]))

/**
 * Chọn bảng màu cho một hoặc nhiều khung hình. gifenc làm tròn màu về 5-6 bit nên da và phông trơn bị ngả màu,
 * vì vậy chỉ dùng kết quả của nó làm điểm xuất phát rồi tinh chỉnh (k-means) trên màu gốc 8 bit.
 */
export function bestPalette(frames: Uint8ClampedArray[], colors = 256): Palette {
  const each = Math.max(1, Math.floor(SAMPLES / frames.length))
  const parts = frames.map((f) => {
    const total = f.length / 4
    const n = Math.min(total, each)
    const out = new Uint8ClampedArray(n * 4)
    for (let i = 0; i < n; i++) {
      const s = Math.floor((i * total) / n) * 4
      out[i * 4] = f[s]
      out[i * 4 + 1] = f[s + 1]
      out[i * 4 + 2] = f[s + 2]
      out[i * 4 + 3] = 255
    }
    return out
  })
  const px = new Uint8ClampedArray(parts.reduce((n, p) => n + p.length, 0))
  parts.reduce((at, p) => (px.set(p, at), at + p.length), 0)

  const start = quantize(px, colors)
  const p = flat(start)
  const n = start.length
  for (let round = 0; round < 4; round++) {
    const sum = new Float64Array(n * 4)
    for (let i = 0; i < px.length; i += 4) {
      const k = nearest(p, n, px[i], px[i + 1], px[i + 2]) * 4
      sum[k] += px[i]
      sum[k + 1] += px[i + 1]
      sum[k + 2] += px[i + 2]
      sum[k + 3]++
    }
    for (let k = 0; k < n; k++) {
      const c = sum[k * 4 + 3]
      if (c) for (let j = 0; j < 3; j++) p[k * 3 + j] = sum[k * 4 + j] / c
    }
  }
  return Array.from({ length: n }, (_, k) => [0, 1, 2].map((j) => Math.max(0, Math.min(255, Math.round(p[k * 3 + j])))))
}

/** Bảng tra màu gần nhất theo 6 bit mỗi kênh, tính dần khi cần. Dùng chung cho các khung hình cùng bảng màu. */
export function colorLookup(palette: Palette): (r: number, g: number, b: number) => number {
  const p = flat(palette)
  const cache = new Int16Array(1 << 18).fill(-1)
  return (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)
    const hit = cache[key]
    if (hit >= 0) return hit
    return (cache[key] = nearest(p, palette.length, (r & 252) + 1.5, (g & 252) + 1.5, (b & 252) + 1.5))
  }
}

const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v)

/** Rải sai số Floyd–Steinberg, đi zigzag: chuyển màu mịn nhất, hợp với ảnh đứng yên. */
export function ditherPhoto(rgba: Uint8ClampedArray, width: number, height: number, palette: Palette, find = colorLookup(palette)): Uint8Array {
  const out = new Uint8Array(width * height)
  // Giữ lại một phần sai số để hạt không lan vào vùng phẳng.
  const keep = 0.9
  let cur = new Float32Array((width + 2) * 3)
  let next = new Float32Array((width + 2) * 3)
  for (let y = 0; y < height; y++) {
    const dir = y & 1 ? -1 : 1
    for (let n = 0, x = dir > 0 ? 0 : width - 1; n < width; n++, x += dir) {
      const s = (y * width + x) * 4
      const e = (x + 1) * 3
      const r = clamp(rgba[s] + cur[e])
      const g = clamp(rgba[s + 1] + cur[e + 1])
      const b = clamp(rgba[s + 2] + cur[e + 2])
      const k = find(r, g, b)
      out[y * width + x] = k
      const c = palette[k]
      for (let j = 0; j < 3; j++) {
        const err = (((j === 0 ? r : j === 1 ? g : b) - c[j]) * keep) / 16
        cur[e + dir * 3 + j] += err * 7
        next[e - dir * 3 + j] += err * 3
        next[e + j] += err * 5
        next[e + dir * 3 + j] += err
      }
    }
    ;[cur, next] = [next, cur]
    next.fill(0)
  }
  return out
}

const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21]

/** Rải theo hoa văn cố định: khung hình nối nhau không bị lấm tấm nhấp nháy, hợp với clip chuyển động. */
export function ditherMotion(rgba: Uint8ClampedArray, width: number, height: number, palette: Palette, find = colorLookup(palette), strength = 6): Uint8Array {
  const out = new Uint8Array(width * height)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const t = (BAYER[(y & 7) * 8 + (x & 7)] / 63 - 0.5) * strength
      const s = i * 4
      out[i] = find(clamp(rgba[s] + t), clamp(rgba[s + 1] + t), clamp(rgba[s + 2] + t))
    }
  }
  return out
}

/** Cỡ ảnh động theo tổng số điểm ảnh, để ảnh dọc và ảnh ngang nặng như nhau. Không phóng to quá ảnh gốc. */
export function gifSize(aspect: number, pixels: number, maxWidth = Infinity): { width: number; height: number } {
  const width = Math.max(1, Math.round(Math.min(Math.sqrt(pixels * aspect), maxWidth)))
  return { width, height: Math.max(1, Math.round(width / aspect)) }
}
