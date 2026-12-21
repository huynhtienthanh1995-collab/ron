import { describe, expect, it } from 'vitest'
import { FILTERS, filterCss, startFilter } from '../src/shared/filters'

describe('bộ lọc', () => {
  it('mã lạ thì không lọc', () => {
    expect(filterCss('xyz')).toBe('none')
    expect(filterCss('bw')).toContain('grayscale')
    expect(new Set(FILTERS.map((f) => f.id)).size).toBe(FILTERS.length)
  })
  it('bộ lọc ban đầu theo chế độ sự kiện', () => {
    expect(startFilter(null)).toBe('none')
    expect(startFilter({ filterMode: 'off', filter: 'bw' })).toBe('none')
    expect(startFilter({ filterMode: 'fixed', filter: 'bw' })).toBe('bw')
    expect(startFilter({ filterMode: 'guest', filter: 'nope' })).toBe('none')
  })
})
