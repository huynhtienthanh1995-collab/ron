import { describe, expect, it } from 'vitest'
import { composeScale, printSize } from '../src/shared/layout'
import { sharpenPixels } from '../src/shared/sharpen'

/** Ảnh có một mép dọc mờ dần ở giữa, từ `lo` sang `hi`. */
function edge(w: number, h: number, lo: number, hi: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const t = Math.min(1, Math.max(0, ((i % w) - w / 2 + 2) / 4))
    px.fill(lo + (hi - lo) * t, i * 4, i * 4 + 3)
    px[i * 4 + 3] = 255
  }
  return px
}

describe('làm nét ảnh trong khung', () => {
  it('tăng tương phản ở mép, giữ nguyên vùng phẳng và độ trong suốt', () => {
    const px = edge(20, 4, 60, 180)
    const before = px.slice()
    sharpenPixels(px, 20, 4)
    const at = (d: Uint8ClampedArray, x: number): number => d[(20 + x) * 4]
    expect(at(px, 8)).toBeLessThan(at(before, 8))
    expect(at(px, 12)).toBeGreaterThan(at(before, 12))
    expect(at(px, 2)).toBe(60)
    expect(at(px, 17)).toBe(180)
    expect(px[3]).toBe(255)
  })

  it('không đụng tới chênh lệch rất nhỏ (nhiễu, da mịn)', () => {
    const px = edge(20, 4, 120, 126)
    const before = px.slice()
    sharpenPixels(px, 20, 4, 2)
    expect(px).toEqual(before)
  })
})

describe('độ phân giải ảnh ghép', () => {
  it('khổ 4x6 và dải 2x6 gấp đôi 300 dpi', () => {
    expect(composeScale('4x6', 'portrait')).toBe(2)
    expect(composeScale('4x6', 'landscape')).toBe(2)
    expect(composeScale('2x6', 'portrait')).toBe(2)
  })

  it('A4 giữ nguyên cỡ in', () => {
    expect(composeScale('A4', 'portrait')).toBe(1)
  })

  it('khổ lớn không vượt quá 3600 px và không nhỏ hơn cỡ in', () => {
    for (const paper of ['5x7', '6x8', 'A4'] as const) {
      const { width, height } = printSize(paper, 'portrait')
      const k = composeScale(paper, 'portrait')
      expect(k).toBeGreaterThanOrEqual(1)
      expect(Math.round(Math.max(width, height) * k)).toBeLessThanOrEqual(3600)
    }
  })
})
