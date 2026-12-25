/** Mức làm nét ảnh trong khung. Vừa đủ bù phần mềm đi khi thu nhỏ và khi in, không tạo viền sáng quanh người. */
const AMOUNT = 0.5
/** Chênh lệch nhỏ hơn mức này là nhiễu hoặc da mịn, để yên. */
const THRESHOLD = 3
/** Giới hạn mỗi điểm ảnh đổi tối đa bao nhiêu, để mép tương phản mạnh không bị viền trắng. */
const LIMIT = 24

/** Lọc mờ 3 điểm (1-2-1) lặp `passes` lần theo cả hai chiều. */
function blur(src: Float32Array, w: number, h: number, passes: number): Float32Array {
  let a = src
  let b: Float32Array = new Float32Array(src.length)
  for (let n = 0; n < passes; n++) {
    const from = n === 0 ? src : a
    for (let y = 0; y < h; y++) {
      const row = y * w
      for (let x = 0; x < w; x++) {
        const l = x > 0 ? x - 1 : x
        const r = x < w - 1 ? x + 1 : x
        b[row + x] = (from[row + l] + 2 * from[row + x] + from[row + r]) / 4
      }
    }
    const out: Float32Array = n === 0 ? new Float32Array(src.length) : a
    for (let y = 0; y < h; y++) {
      const row = y * w
      const up = y > 0 ? row - w : row
      const down = y < h - 1 ? row + w : row
      for (let x = 0; x < w; x++) out[row + x] = (b[up + x] + 2 * b[row + x] + b[down + x]) / 4
    }
    a = out
  }
  return a
}

/**
 * Làm nét tại chỗ (RGBA). Chỉ tăng độ sáng tối nên không lệch màu.
 * `scale` là hệ số phóng của ảnh ghép so với 300 dpi, để độ nét trên giấy như nhau ở mọi độ phân giải.
 */
export function sharpenPixels(data: Uint8ClampedArray, width: number, height: number, scale = 1): void {
  const luma = new Float32Array(width * height)
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) luma[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
  const soft = blur(luma, width, height, Math.max(1, Math.round(scale * scale)))
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    const d = luma[i] - soft[i]
    const over = Math.abs(d) - THRESHOLD
    if (over <= 0) continue
    const add = Math.sign(d) * Math.min(LIMIT, over * AMOUNT)
    data[p] += add
    data[p + 1] += add
    data[p + 2] += add
  }
}
