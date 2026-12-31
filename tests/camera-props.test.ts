import { describe, expect, it } from 'vitest'
import { canonEv, describeProps, lumixLabel, sonyLabel } from '../src/shared/camera-props'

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
  it('Lumix: mã ra chữ', () => {
    expect(lumixLabel('iso', 0xffffffff)).toBe('Auto')
    expect(lumixLabel('iso', 400)).toBe('400')
    expect(lumixLabel('av', 56)).toBe('f/5.6')
    expect(lumixLabel('tv', 125000)).toBe('1/125')
    expect(lumixLabel('tv', 0x80000000 + 1300)).toBe('1.3"')
    expect(lumixLabel('ev', 0x8004)).toBe('-1 1/3')
    expect(lumixLabel('ev', 2)).toBe('+2/3')
    expect(lumixLabel('wb', 0x8010)).toBe('Nhiệt độ màu 1')
    const [p] = describeProps('lumix', [{ key: 'iso', value: 400, options: [0xffffffff, 100, 400] }])
    expect(p).toMatchObject({ value: '400', label: '400', writable: true })
    expect(p.options[0]).toEqual({ value: '4294967295', label: 'Auto' })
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
