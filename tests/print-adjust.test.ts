import { describe, expect, it } from 'vitest'
import { adjustPixels, cleanAdjust, isAdjusted } from '../src/shared/print-adjust'

/** Tờ 40x20: nền 200, mỗi dải có một ô đen (0) cách mép dải 1 điểm. */
function sheet(): Uint8ClampedArray {
  const px = new Uint8ClampedArray(40 * 20 * 4).fill(255)
  for (let y = 0; y < 20; y++)
    for (let x = 0; x < 40; x++) {
      const cx = x % 20
      const v = cx >= 1 && cx < 19 && y >= 1 && y < 19 ? 0 : 200
      px.fill(v, (y * 40 + x) * 4, (y * 40 + x) * 4 + 3)
    }
  return px
}
const at = (p: Uint8ClampedArray, x: number, y: number): number => p[(y * 40 + x) * 4]
/** Bề rộng viền sáng ở hai mép của một dải, trên hàng giữa. */
function margins(p: Uint8ClampedArray, col: number): [number, number] {
  let l = 0
  let r = 0
  while (at(p, col * 20 + l, 10) > 100) l++
  while (at(p, col * 20 + 19 - r, 10) > 100) r++
  return [l, r]
}

describe('căn chỉnh tờ in', () => {
  it('không chỉnh thì giữ nguyên từng điểm', () => {
    expect(adjustPixels(sheet(), 40, 20, 2, {}, 1)).toEqual(sheet())
  })
  it('thu nhỏ làm rộng viền cả hai bên của từng dải, kể cả sát đường cắt', () => {
    const p = adjustPixels(sheet(), 40, 20, 2, { scale: 85 }, 1)
    for (const c of [0, 1]) {
      const [l, r] = margins(p, c)
      expect(l).toBeGreaterThan(1)
      expect(r).toBe(l)
    }
    expect(at(p, 0, 0)).toBe(200) // chỗ trống lấy màu viền, không thành vệt trắng
  })
  it('tách hai dải ra xa đường cắt', () => {
    const p = adjustPixels(sheet(), 40, 20, 2, { gap: 4 }, 1)
    expect(margins(p, 0)).toEqual([0, 3])
    expect(margins(p, 1)).toEqual([3, 0])
  })
  it('dời cả hai dải cùng chiều', () => {
    const p = adjustPixels(sheet(), 40, 20, 2, { x: 2 }, 1)
    expect(margins(p, 0)).toEqual([3, 0])
    expect(margins(p, 1)).toEqual([3, 0])
  })
  it('đưa số liệu hỏng về khoảng cho phép', () => {
    expect(cleanAdjust({ scale: 5, x: NaN, y: 99 })).toEqual({ scale: 85, x: 0, y: 8, gap: 0 })
    expect(isAdjusted({ scale: 100 })).toBe(false)
    expect(isAdjusted({ gap: 1 })).toBe(true)
  })
})
