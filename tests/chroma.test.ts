import { describe, expect, it } from 'vitest'
import { guessKeyColor, keyPixels } from '../src/shared/chroma'

const px = (...rgb: number[][]): Uint8ClampedArray => new Uint8ClampedArray(rgb.flatMap((c) => [...c, 255]))

describe('keyPixels', () => {
  it('xoá phông xanh, giữ da và áo', () => {
    const d = px([60, 180, 70], [40, 140, 50], [220, 170, 140], [30, 30, 30], [250, 250, 250])
    keyPixels(d, { color: '#3cb043', tolerance: 40, smoothness: 30 })
    expect(d[3]).toBe(0)
    expect(d[7]).toBe(0)
    expect(d[11]).toBe(255)
    expect(d[15]).toBe(255)
    expect(d[19]).toBe(255)
  })
  it('phông xanh dương', () => {
    const d = px([30, 90, 216], [200, 60, 60])
    keyPixels(d, { color: '#1e5bd8', tolerance: 40, smoothness: 30 })
    expect(d[3]).toBe(0)
    expect(d[7]).toBe(255)
  })
})

describe('guessKeyColor', () => {
  it('đọc màu ở mép ảnh', () => {
    const w = 10
    const h = 10
    const d = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) d.set([50, 170, 60, 255], i * 4)
    expect(guessKeyColor(d, w, h)).toBe('#32aa3c')
  })
})
