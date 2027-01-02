import { describe, expect, it } from 'vitest'
import { hasMakeup, hexRgb, makeupAmounts, mergeFaces, SHADES, spareTeeth, tintPixels, type Face } from '../src/shared/makeup'
import { NO_TONE } from '../src/shared/tone'

const face = (x: number, y = 0.5, s = 0.1): Face => ({
  oval: [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]],
  lips: [],
  mouth: [],
  cheeks: [[x - s / 2, y], [x + s / 2, y]]
})
const luma = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b

describe('trang điểm', () => {
  it('chỉ tô khi có mức và có người được chọn', () => {
    expect(hasMakeup(NO_TONE)).toBe(false)
    expect(hasMakeup({ ...NO_TONE, lips: 50 })).toBe(false)
    expect(hasMakeup({ ...NO_TONE, lips: 0, faces: [face(0.5)] })).toBe(false)
    expect(hasMakeup({ ...NO_TONE, lips: 50, faces: [face(0.5)] })).toBe(true)
    expect(hasMakeup({ ...NO_TONE, blush: 50, faces: [{ ...face(0.5), off: true }] })).toBe(false)
  })
  it('mã màu lạ hay mức quá lớn vẫn an toàn', () => {
    const a = makeupAmounts({ ...NO_TONE, lips: 9999, shade: 'xyz' })
    expect(a.lips).toBeLessThanOrEqual(1)
    expect(a.shade).toBe(SHADES[0])
  })
  it('giữ độ sáng tối của môi, chỉ đổi trong mặt nạ', () => {
    const data = new Uint8ClampedArray([180, 120, 110, 255, 90, 60, 55, 255, 180, 120, 110, 255])
    const mask = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 0])
    tintPixels(data, mask, hexRgb('#c8465f'), 1, 1)
    expect(Math.abs(luma(data[0], data[1], data[2]) - luma(180, 120, 110))).toBeLessThan(6)
    expect(Math.abs(luma(data[4], data[5], data[6]) - luma(90, 60, 55))).toBeLessThan(3)
    expect(data[0] - data[1]).toBeGreaterThan(60)
    expect([...data.slice(8)]).toEqual([180, 120, 110, 255])
  })
  it('không tô son lên răng, kể cả dưới đèn vàng', () => {
    for (const cast of [[1, 1, 1], [1.12, 1, 0.75]]) {
      const px = [[180, 115, 105], [175, 112, 104], [200, 140, 130], [205, 190, 170]]
      const data = new Uint8ClampedArray(px.flatMap((c) => [...c.map((v, i) => v * cast[i]), 255]))
      const mask = new Uint8ClampedArray(px.flatMap(() => [0, 0, 0, 255]))
      spareTeeth(data, mask, mask.slice())
      expect(mask[3]).toBe(255)
      expect(mask[7]).toBe(255)
      expect(mask[11]).toBeGreaterThan(200)
      expect(mask[15]).toBe(0)
    }
    // Vệt bóng nằm xa mép miệng thì vẫn tô đủ.
    const shine = new Uint8ClampedArray([180, 115, 105, 255, 175, 112, 104, 255, 230, 215, 205, 255])
    const mask = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
    spareTeeth(shine, mask, new Uint8ClampedArray(12))
    expect(mask[11]).toBe(255)
  })
  it('một người dò thấy hai lần thì giữ một, xếp từ trái sang phải', () => {
    const r = mergeFaces([face(0.7), face(0.3), face(0.71, 0.51)])
    expect(r.map((f) => f.cheeks[0][0].toFixed(2))).toEqual(['0.25', '0.65'])
  })
})
