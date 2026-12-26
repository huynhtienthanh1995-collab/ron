import { describe, expect, it } from 'vitest'
import { canonEv, describeProps, sonyLabel } from '../src/shared/camera-props'

describe('thông số máy ảnh', () => {
  it('Canon: mã ra chữ', () => {
    const p = describeProps('canon', [
      { key: 'iso', value: 0x58, options: [0x00, 0x48, 0x58] },
      { key: 'av', value: 0x30, options: [0x30] },
      { key: 'tv', value: 0x70, options: [0x68, 0x70] },
      { key: 'mode', value: 3, options: [] }
    ])
    expect(p.map((x) => [x.key, x.label, x.writable])).toEqual([
      ['mode', 'M', false],
      ['iso', '400', true],
      ['av', 'f/5.6', false],
      ['tv', '1/125', true]
    ])
    expect(canonEv(0x0b)).toBe('+1 1/3')
    expect(canonEv(0xfb)).toBe('-2/3')
  })
  it('Sony: mã ra chữ', () => {
    expect(sonyLabel('iso', 0xffffff)).toBe('Auto')
    expect(sonyLabel('iso', 400)).toBe('400')
    expect(sonyLabel('av', 560)).toBe('f/5.6')
    expect(sonyLabel('tv', (1 << 16) | 125)).toBe('1/125')
    expect(sonyLabel('tv', (13 << 16) | 10)).toBe('1.3"')
    expect(sonyLabel('ev', -333 & 0xffff)).toBe('-0.3')
    expect(sonyLabel('mode', 1)).toBe('M')
  })
})

describe('gphoto2 --list-all-config', () => {
  it('đọc ISO và tốc độ', async () => {
    const { parseGphotoConfig } = await import('../src/main/camera/gphoto')
    const out = `/main/imgsettings/iso
Label: ISO Speed
Readonly: 0
Type: RADIO
Current: 400
Choice: 0 Auto
Choice: 1 100
Choice: 2 400
END
/main/capturesettings/shutterspeed
Label: Shutter Speed
Readonly: 0
Type: RADIO
Current: 1/125
Choice: 0 1/60
Choice: 1 1/125
END
/main/capturesettings/autoexposuremode
Label: Canon Auto Exposure Mode
Readonly: 0
Type: RADIO
Current: Manual
Choice: 0 P
END`
    const p = parseGphotoConfig(out)
    expect(p.map((x) => [x.key, x.label, x.writable, x.options.length])).toEqual([
      ['mode', 'Manual', false, 1],
      ['iso', '400', true, 3],
      ['tv', '1/125', true, 2]
    ])
    expect(p[1].options[2].value).toBe('iso=400')
  })
})

describe('tint', () => {
  it('dương là hồng, âm là xanh lá', async () => {
    const { tintLabel } = await import('../src/shared/camera-props')
    expect(tintLabel(3)).toBe('M3 (hồng)')
    expect(tintLabel(-2)).toBe('G2 (xanh lá)')
    expect(tintLabel(0)).toBe('0')
  })
})

describe('ấm/lạnh và nhiệt độ màu trên Canon', () => {
  const range = Array.from({ length: 19 }, (_, i) => i - 9)
  const wb = { key: 'wb' as const, value: 1, options: [0, 1, 8, 2, 3, 4, 5, 6] }
  const kelvin = { key: 'kelvin' as const, value: 5200, options: [] }
  const warm = { key: 'warm' as const, value: -2, options: range }
  const wbOptions = (raw: Parameters<typeof describeProps>[1]): string[][] =>
    describeProps('canon', raw).find((p) => p.key === 'wb')!.options.map((o) => [o.value, o.label])

  it('dương là vàng, âm là xanh dương', () => {
    const [p] = describeProps('canon', [warm])
    expect([p.label, p.writable, p.options.length]).toEqual(['B2 (xanh dương, lạnh hơn)', true, 19])
    expect(p.options.at(-1)).toEqual({ value: '9', label: 'A9 (vàng, ấm hơn)' })
  })
  it('máy không liệt kê nhiệt độ màu (600D, 700D): có mục thử, gửi mã 9', () => {
    expect(wbOptions([wb, kelvin, warm]).at(-1)).toEqual(['9', 'Nhiệt độ màu (thử)'])
  })
  it('không thêm mục thử khi máy đã có, khi không đọc được số K, hoặc helper cũ', () => {
    expect(wbOptions([{ ...wb, options: [0, 1, 9] }, kelvin, warm])).toEqual([['0', 'Tự động'], ['1', 'Nắng'], ['9', 'Nhiệt độ màu']])
    expect(wbOptions([wb, warm])).toHaveLength(8)
    expect(wbOptions([wb, kelvin])).toHaveLength(8)
  })
})
