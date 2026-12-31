import { applyPalette, quantize } from 'gifenc'
import { describe, expect, it } from 'vitest'
import { bestPalette, ditherMotion, ditherPhoto, gifSize, type Palette } from '../src/shared/gif-colors'

const W = 160
const H = 120
/** Phông chuyển màu da mịn, chỗ dễ bị vằn nhất. */
const photo = new Uint8ClampedArray(W * H * 4)
for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) photo.set([150 + (x * 90) / W, 110 + (y * 90) / H, 90 + ((x + y) * 60) / (W + H), 255], i)

/** Sai màu trung bình theo ô 4x4, gần với cách mắt nhìn từ xa. */
function blockError(index: Uint8Array, palette: Palette): number {
  let total = 0
  for (let by = 0; by < H; by += 4)
    for (let bx = 0; bx < W; bx += 4)
      for (let c = 0; c < 3; c++) {
        let d = 0
        for (let y = by; y < by + 4; y++) for (let x = bx; x < bx + 4; x++) d += palette[index[y * W + x]][c] - photo[(y * W + x) * 4 + c]
        total += Math.abs(d / 16)
      }
  return total / ((W * H) / 16) / 3
}

describe('màu của GIF', () => {
  it('chuyển màu mịn hơn hẳn cách nén mặc định của gifenc', () => {
    const old = quantize(photo, 256)
    const before = blockError(applyPalette(photo, old), old)
    const palette = bestPalette([photo])
    expect(palette.length).toBeLessThanOrEqual(256)
    expect(blockError(ditherPhoto(photo, W, H, palette), palette)).toBeLessThan(before / 2)
    expect(blockError(ditherMotion(photo, W, H, palette), palette)).toBeLessThan(before)
  })

  it('ảnh một màu giữ đúng màu gốc', () => {
    const one = new Uint8ClampedArray(64).map((_, i) => [203, 151, 119, 255][i % 4])
    const p = bestPalette([one])
    expect([...ditherPhoto(one, 4, 4, p)].map((k) => p[k])).toEqual(Array(16).fill([203, 151, 119]))
  })

  it('ảnh dọc và ngang có cùng số điểm ảnh, không phóng to quá ảnh gốc', () => {
    expect(gifSize(1.5, 1_000_000)).toEqual({ width: 1225, height: 817 })
    expect(gifSize(1 / 1.5, 1_000_000)).toEqual({ width: 816, height: 1224 })
    expect(gifSize(1.5, 1_000_000, 960)).toEqual({ width: 960, height: 640 })
  })
})
