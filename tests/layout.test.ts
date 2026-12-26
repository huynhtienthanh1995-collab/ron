import { describe, expect, it } from 'vitest'
import { coverCrop, defaultQr, defaultTemplates, designSize, gridSlots, photoRect, printSize, QR_MM, qrHitsPhoto, qrRect, qrSizeWarning, slotToRect, validateSlots } from '@shared/layout'

describe('layout', () => {
  it('kích thước khổ in @300dpi', () => {
    expect(designSize('4x6', 'portrait')).toEqual({ width: 1200, height: 1800 })
    expect(designSize('4x6', 'landscape')).toEqual({ width: 1800, height: 1200 })
    expect(designSize('2x6', 'portrait')).toEqual({ width: 600, height: 1800 })
    // Dải 2x6 in đôi trên giấy 4x6
    expect(printSize('2x6', 'portrait')).toEqual({ width: 1200, height: 1800 })
  })

  it('coverCrop cắt giữa và giữ tỉ lệ ô đích', () => {
    const c = coverCrop(4000, 3000, 1000, 1000)
    expect(c).toEqual({ x: 500, y: 0, w: 3000, h: 3000 })
    const d = coverCrop(3000, 4000, 1600, 900)
    expect(d.w / d.h).toBeCloseTo(1600 / 900)
    expect(d.x).toBe(0)
  })

  it('gridSlots nằm trong khung và không chồng nhau', () => {
    const s = gridSlots(2, 3)
    expect(s).toHaveLength(6)
    expect(validateSlots(s)).toBeNull()
    expect(s[1].x).toBeGreaterThan(s[0].x + s[0].w)
    expect(s[2].y).toBeGreaterThan(s[0].y + s[0].h)
  })

  it('slotToRect đổi sang pixel', () => {
    expect(slotToRect({ x: 0.1, y: 0.2, w: 0.5, h: 0.25 }, 1200, 1800)).toEqual({ x: 120, y: 360, w: 600, h: 450 })
  })

  it('validateSlots bắt lỗi', () => {
    expect(validateSlots([])).toMatch(/ít nhất/)
    expect(validateSlots([{ x: 0.8, y: 0, w: 0.5, h: 0.5 }])).toMatch(/vượt/)
    expect(validateSlots([{ x: 0, y: 0, w: 0, h: 0.5 }])).toMatch(/không hợp lệ/)
  })

  it('khung mặc định đều hợp lệ', () => {
    for (const t of defaultTemplates()) expect(validateSlots(t.slots)).toBeNull()
  })
})

import { designSize as ds2, paperInches, paperLabel, paperOf } from '../src/shared/layout'
import { guessPaper } from '../src/shared/detect'
describe('khổ 5x7 và 6x8', () => {
  it('kích thước thiết kế', () => {
    expect(ds2('5x7', 'portrait')).toEqual({ width: 1500, height: 2100 })
    expect(ds2('6x8', 'landscape')).toEqual({ width: 2400, height: 1800 })
    expect(paperLabel('5x7', 'landscape')).toBe('7x5 ngang')
  })
  it('đoán khổ theo tỉ lệ ảnh', () => {
    expect(guessPaper(1500, 2100)).toEqual({ paper: '5x7', orientation: 'portrait' })
    expect(guessPaper(2400, 1800)).toEqual({ paper: '6x8', orientation: 'landscape' })
    expect(guessPaper(1200, 1800)).toEqual({ paper: '4x6', orientation: 'portrait' })
  })
})

describe('khổ A4 (in báo)', () => {
  it('kích thước 300dpi là số nguyên, đúng cỡ file thiết kế A4', () => {
    expect(ds2('A4', 'portrait')).toEqual({ width: 2480, height: 3508 })
    expect(printSize('A4', 'landscape')).toEqual({ width: 3508, height: 2480 })
    expect(paperLabel('A4', 'landscape')).toBe('A4 ngang')
  })
  it('đoán A4 mà không lẫn với 5x7 và 4x6', () => {
    expect(guessPaper(2480, 3508)).toEqual({ paper: 'A4', orientation: 'portrait' })
    expect(guessPaper(1754, 1240)).toEqual({ paper: 'A4', orientation: 'landscape' })
    expect(guessPaper(2100, 1500)).toEqual({ paper: '5x7', orientation: 'landscape' })
    // Ảnh 4x6 hơi lệch tỉ lệ vẫn là 4x6 như trước.
    expect(guessPaper(1236, 1800)).toEqual({ paper: '4x6', orientation: 'portrait' })
  })
  it('suy khổ khung từ cỡ giấy', () => {
    for (const p of ['4x6', '5x7', '6x8', 'A4'] as const) expect(paperOf(paperInches(p))).toBe(p)
    expect(paperOf([4, 6], true)).toBe('2x6')
  })
})

describe('vùng ảnh dưới ảnh khung', () => {
  const slot = { x: 0.1, y: 0.2, w: 0.4, h: 0.3 }
  it('không có ảnh khung thì đúng bằng ô', () => {
    expect(photoRect(slot, 1200, 1800, false)).toEqual(slotToRect(slot, 1200, 1800))
  })
  it('có ảnh khung thì nới đều bốn phía', () => {
    expect(photoRect(slot, 1200, 1800, true)).toEqual({ x: 109, y: 349, w: 502, h: 562 })
  })
})

describe('mã QR in trên ảnh', () => {
  it('đúng cỡ mm và luôn nằm trọn trong trang', () => {
    expect(qrRect({ x: 0, y: 0, mm: 25.4 }, '4x6', 'portrait')).toEqual({ x: 0, y: 0, w: 300, h: 300 })
    expect(qrRect({ x: 1, y: 1, mm: 25.4 }, '2x6', 'portrait')).toEqual({ x: 300, y: 1500, w: 300, h: 300 })
    expect(qrRect({ x: 0, y: 0, mm: 1 }, '4x6', 'portrait').w).toBe(Math.round((QR_MM.min / 25.4) * 300))
  })

  it('nhắc khi mã nhỏ', () => {
    expect(QR_MM.min).toBe(8)
    expect(qrSizeWarning(8)).toContain('in thử')
    expect(qrSizeWarning(12)).toContain('14 mm')
    expect(qrSizeWarning(14)).toBeNull()
  })

  it('chỗ mặc định tránh ô ảnh', () => {
    const base = { paper: '4x6' as const, orientation: 'portrait' as const }
    const low = { ...base, slots: [{ x: 0.5, y: 0.3, w: 0.5, h: 0.7 }] }
    const q = defaultQr(low)
    expect(q.x).toBeLessThan(0.5)
    expect(qrHitsPhoto(q, low)).toBe(false)
    for (const t of defaultTemplates()) expect(qrRect(defaultQr(t), t.paper, t.orientation).w).toBe(189)
  })
})
