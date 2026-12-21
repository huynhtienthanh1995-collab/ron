import { describe, expect, it } from 'vitest'
import { detectSlots, guessPaper } from '../src/shared/detect'

/** Khung giả: đặc khắp nơi, khoét các hình chữ nhật trong suốt. */
function frame(w: number, h: number, holes: [number, number, number, number][]): Uint8Array {
  const a = new Uint8Array(w * h).fill(255)
  for (const [x, y, hw, hh] of holes) for (let j = y; j < y + hh; j++) for (let i = x; i < x + hw; i++) a[j * w + i] = 0
  return a
}

describe('tự dò ô ảnh', () => {
  it('dò 3 ô dải dọc, theo thứ tự từ trên xuống', () => {
    const a = frame(100, 300, [[10, 200, 80, 60], [10, 20, 80, 60], [10, 110, 80, 60]])
    const s = detectSlots(a, 100, 300, { bleed: 0 })
    expect(s).toEqual([
      { x: 0.1, y: 0.0667, w: 0.8, h: 0.2 },
      { x: 0.1, y: 0.3667, w: 0.8, h: 0.2 },
      { x: 0.1, y: 0.6667, w: 0.8, h: 0.2 }
    ])
  })

  it('lưới 2x2: cùng hàng thì từ trái sang, bỏ chi tiết nhỏ', () => {
    const a = frame(200, 300, [[110, 20, 80, 100], [10, 20, 80, 100], [10, 140, 80, 100], [110, 140, 80, 100], [95, 280, 4, 4]])
    const s = detectSlots(a, 200, 300, { bleed: 0 })
    expect(s.map((r) => [r.x, r.y])).toEqual([[0.05, 0.0667], [0.55, 0.0667], [0.05, 0.4667], [0.55, 0.4667]])
  })

  it('khung trong suốt hoàn toàn thì không có ô', () => {
    expect(detectSlots(new Uint8Array(50 * 50), 50, 50)).toEqual([])
  })

  it('đoán khổ in theo tỉ lệ', () => {
    expect(guessPaper(1200, 1800)).toEqual({ paper: '4x6', orientation: 'portrait' })
    expect(guessPaper(1800, 1200)).toEqual({ paper: '4x6', orientation: 'landscape' })
    expect(guessPaper(600, 1800)).toEqual({ paper: '2x6', orientation: 'portrait' })
    expect(guessPaper(1000, 1000)).toBeNull()
  })
})
