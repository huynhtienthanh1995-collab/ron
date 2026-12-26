import { describe, expect, it } from 'vitest'
import { hasTone, NO_TONE, tonePixels, toneTables } from '../src/shared/tone'

const px = (light: number, warm: number, rgba = [120, 120, 120, 255]): number[] => {
  const d = new Uint8ClampedArray(rgba)
  tonePixels(d, { light, warm })
  return [...d]
}
const luma = ([r, g, b]: number[]): number => 0.2126 * r + 0.7152 * g + 0.0722 * b

describe('chỉnh sáng và nhiệt độ màu', () => {
  it('mức 0 giữ nguyên từng điểm ảnh', () => {
    for (const t of toneTables(NO_TONE)) expect([...t]).toEqual(Array.from({ length: 256 }, (_, i) => i))
    expect(hasTone(NO_TONE)).toBe(false)
    expect(hasTone(undefined)).toBe(false)
    expect(hasTone({ light: 5, warm: 0 })).toBe(true)
  })
  it('sáng lên, tối đi, và không ngả màu', () => {
    const [r, g, b] = px(60, 0)
    expect(r).toBeGreaterThan(150)
    expect([g, b]).toEqual([r, r])
    expect(px(-60, 0)[0]).toBeLessThan(90)
  })
  it('sáng hết cỡ vẫn không cháy: đen vẫn đen, trắng vẫn trắng, các mức không đảo', () => {
    for (const light of [-100, 100]) {
      const [t] = toneTables({ light, warm: 0 })
      expect([t[0], t[255]]).toEqual([0, 255])
      for (let i = 1; i < 256; i++) expect(t[i]).toBeGreaterThanOrEqual(t[i - 1])
    }
    expect(toneTables({ light: 100, warm: 0 })[0][230]).toBeLessThan(255)
  })
  it('ấm thì thêm đỏ bớt xanh dương, lạnh thì ngược lại, độ sáng gần như cũ', () => {
    const warm = px(0, 80)
    const cool = px(0, -80)
    expect(warm[0]).toBeGreaterThan(warm[1])
    expect(warm[1]).toBeGreaterThan(warm[2])
    expect(cool[0]).toBeLessThan(cool[1])
    expect(cool[1]).toBeLessThan(cool[2])
    expect(Math.abs(luma(warm) - 120)).toBeLessThan(4)
    expect(Math.abs(luma(cool) - 120)).toBeLessThan(4)
  })
  it('giữ độ trong suốt và chặn số ngoài khoảng', () => {
    expect(px(50, 50, [10, 20, 30, 77])[3]).toBe(77)
    expect(px(999, NaN)).toEqual(px(100, 0))
  })
})
