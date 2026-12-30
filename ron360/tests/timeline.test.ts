import { expect, test } from 'vitest'
import { MOTIONS } from '@shared/types'
import { framesFor, makeTimeline, slowWarning } from '@shared/timeline'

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
