import { expect, test } from 'vitest'
import { MOTIONS, NO_EFFECTS, type Segment, type Template } from '@shared/types'
import { cleanTemplate, customTimeline, framesFor, makeTimeline, segmentsOf, slowWarning, sourceNeeded, styleAt, templateSec } from '@shared/timeline'

test.each(MOTIONS.map((m) => m.id))('%s: đi hết clip, không nhảy hình, không vượt ra ngoài', (id) => {
  const tl = makeTimeline(id, 10, 12)
  expect(tl.at(0)).toBeCloseTo(0, 3)
  let prev = tl.at(0)
  for (let n = 1; n <= 360; n++) {
    const s = tl.at(n / 30)
    expect(s).toBeGreaterThanOrEqual(0)
    expect(s).toBeLessThanOrEqual(10)
    expect(Math.abs(s - prev)).toBeLessThan(0.25)
    prev = s
  }
  for (let n = 0; n < 360; n++) {
    const f = framesFor(tl, n / 30, { fps: 120, count: 1200, outFps: 30, blur: true })
    expect(f.length).toBeLessThanOrEqual(8)
    expect(f.reduce((a, x) => a + x.weight, 0)).toBeCloseTo(1, 5)
    for (const x of f) {
      expect(Number.isInteger(x.index)).toBe(true)
      expect(x.index).toBeGreaterThanOrEqual(0)
      expect(x.index).toBeLessThan(1200)
    }
  }
})

test('Nhanh chậm có đoạn nhanh hơn 2,5 lần và đoạn chậm dưới 0,6 lần', () => {
  const tl = makeTimeline('ramp', 10, 12)
  const v = Array.from({ length: 360 }, (_, n) => tl.speed(n / 30))
  expect(Math.max(...v)).toBeGreaterThan(2.5)
  expect(tl.speed(3.5)).toBeLessThan(0.6)
  expect(tl.hits.length).toBe(2)
})

test('Tới lui có tua ngược, Dừng hình có lúc đứng yên', () => {
  const b = makeTimeline('boomerang', 10, 12)
  expect(Math.min(...Array.from({ length: 360 }, (_, n) => b.speed(n / 30)))).toBeLessThan(-2)
  expect(Math.abs(makeTimeline('freeze', 10, 12).speed(0.13 * 12))).toBeLessThan(0.01)
})

test('nhắc khi clip gốc quá ít hình cho đoạn chậm', () => {
  const tl = makeTimeline('ramp', 10, 12)
  expect(slowWarning(tl, 30, 30)).toContain('Nên quay 100')
  expect(slowWarning(tl, 120, 30)).toBeUndefined()
  // Clip ngắn kéo dài cần hơn 120 hình, nhưng máy quay không quay hơn được nên không nhắc.
  const short = makeTimeline('ramp', 4, 12)
  expect(slowWarning(short, 120, 30)).toBeUndefined()
  expect(slowWarning(short, 30, 30)).toContain('Nên quay 120')
})

const seg = (sec: number, speed: number, p: Partial<Segment> = {}): Segment => ({ sec, speed, fx: { ...NO_EFFECTS }, ...p })
const tpl = (segments: Segment[], trim = 0): Template => ({ id: 'a', name: 'Mẫu', trim, segments })

test('mẫu tự chỉnh: chạy đúng tốc độ đã đặt, kể cả tua ngược và đứng hình', () => {
  const t = tpl([seg(2, 3), seg(3, 0.5), seg(1, -2), seg(1, 0)], 1)
  const tl = customTimeline(t, 12)
  expect(tl.duration).toBeCloseTo(7)
  expect(tl.at(0)).toBeCloseTo(1, 3)
  expect(tl.speed(1)).toBeCloseTo(3, 2)
  expect(tl.speed(3.5)).toBeCloseTo(0.5, 2)
  expect(tl.speed(5.5)).toBeCloseTo(-2, 2)
  expect(tl.speed(6.5)).toBeCloseTo(0, 2)
  expect(tl.at(7)).toBeCloseTo(1 + 6 + 1.5 - 2, 3)
  expect(sourceNeeded(t)).toBeCloseTo(8.5)
  expect(tl.squeeze).toBe(1)
})

test('mẫu cần nhiều hơn clip có: chậm đều lại cho vừa, không đứng hình ở cuối', () => {
  const tl = customTimeline(tpl([seg(2, 4), seg(4, 1)], 2), 6)
  expect(tl.squeeze).toBeCloseTo(0.5)
  expect(tl.at(0)).toBeCloseTo(0, 3)
  expect(tl.at(6)).toBeCloseTo(6, 3)
  expect(tl.speed(5)).toBeCloseTo(0.5, 2)
})

test('mẫu mở đầu bằng tua ngược vẫn có hình để lùi', () => {
  const tl = customTimeline(tpl([seg(2, -2), seg(2, 1)]), 10)
  expect(tl.at(0)).toBeCloseTo(4, 3)
  expect(tl.speed(1)).toBeCloseTo(-2, 2)
})

test('hiệu ứng và màu chỉ ở đúng đoạn, chuyển êm ở chỗ nối', () => {
  const segs = [seg(2, 1, { look: 'mono', fx: { ...NO_EFFECTS, glow: true } }), seg(2, 1, { fx: { ...NO_EFFECTS, mirror: true, zoom: true } })]
  const a = styleAt(1, segs, 'warm')
  expect(a.fx.glow).toBeCloseTo(1)
  expect([a.fx.mirror, a.push]).toEqual([0, 0])
  expect(a.looks.map((l) => l.id)).toEqual(['mono'])
  const m = styleAt(2, segs, 'warm')
  expect(m.fx.glow).toBeCloseTo(0.5)
  expect(m.looks.reduce((x, l) => x + l.weight, 0)).toBeCloseTo(1)
  const b = styleAt(4, segs, 'warm')
  expect(b.fx.mirror).toBeCloseTo(1)
  expect(b.push).toBeCloseTo(1)
  expect(b.looks[0].id).toBe('warm')
  expect(styleAt(0, segs, 'warm').fx.glow).toBeCloseTo(1)
})

test('lưu bóng trộn tối đa 4 khung, tổng độ sáng không đổi', () => {
  const f = framesFor(customTimeline(tpl([seg(4, 1)]), 10), 2, { fps: 120, count: 1200, outFps: 30, blur: true, ghost: 1 })
  expect(f.length).toBe(4)
  expect(f.reduce((a, x) => a + x.weight, 0)).toBeCloseTo(1)
})

test.each(MOTIONS.map((m) => m.id))('%s đổi thành đoạn: thời lượng và nhịp gần như cũ', (id) => {
  const t = cleanTemplate(tpl(segmentsOf(id, 10, 12, { ...NO_EFFECTS, flash: true })))
  expect(Math.abs(templateSec(t) - 12)).toBeLessThan(0.5)
  const a = makeTimeline(id, 10, 12), b = customTimeline(t, 10)
  for (let x = 0.5; x < 11.5; x += 0.5) expect(Math.abs(a.at(x) - b.at(x))).toBeLessThan(0.6)
})

test('mẫu hỏng được đưa về trong giới hạn', () => {
  const t = cleanTemplate({ id: 'a', name: 'x', trim: NaN, segments: [seg(99, 50), seg(1, 0.0001), { sec: 1, speed: -1, look: 'la' } as unknown as Segment] })
  expect(t.trim).toBe(0)
  expect(t.segments.map((s) => [s.sec, s.speed])).toEqual([[12, 6], [1, 0.1], [1, -1]])
  expect(t.segments[2]).toEqual({ sec: 1, speed: -1, look: undefined, fx: NO_EFFECTS })
  expect(cleanTemplate(tpl([])).segments.length).toBe(1)
})
