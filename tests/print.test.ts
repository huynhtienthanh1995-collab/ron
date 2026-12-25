import { describe, expect, it, vi } from 'vitest'
import { paperInches } from '../src/shared/layout'

vi.mock('electron', () => ({ BrowserWindow: class {}, app: {}, ipcMain: {}, nativeImage: {} }))
const { describePageSize, lpArgs, parseCupsPageSizes } = await import('../src/main/print')
const { printerTarget } = await import('../src/main/remote-run')
const { helperPath } = await import('../src/main/camera/manager')

describe('in trên Mac (CUPS)', () => {
  it('đọc danh sách khổ giấy từ lpoptions', () => {
    const out = 'Resolution/Resolution: *300dpi\nPageSize/Media Size: w288h432 *w288h432-div2 w360h504\nColorModel/Color: RGB'
    const sizes = parseCupsPageSizes(out)
    expect(sizes.map((s) => s.value)).toEqual(['w288h432', 'w288h432-div2', 'w360h504'])
    expect(sizes[1].isDefault).toBe(true)
    expect(sizes[1].label).toContain('4x6 inch (div2)')
    expect(parseCupsPageSizes('Duplex/2-Sided: *None')).toEqual([])
  })

  it('mô tả khổ giấy không theo mẫu thì giữ nguyên', () => {
    expect(describePageSize('PC_6x4')).toBe('PC_6x4')
  })

  it('tạo tham số lệnh lp', () => {
    expect(
      lpArgs({ imageFile: '/tmp/a.jpg', orientation: 'portrait', copies: 2, printerName: 'DNP', cupsPageSize: 'w288h432-div2' })
    ).toEqual(['-d', 'DNP', '-n', '2', '-o', 'fit-to-page', '-o', 'PageSize=w288h432-div2', '--', '/tmp/a.jpg'])
    expect(lpArgs({ imageFile: '/tmp/b.jpg', orientation: 'landscape', copies: 0 })).toEqual([
      '-n', '1', '-o', 'fit-to-page', '-o', 'landscape', '--', '/tmp/b.jpg'
    ])
  })

  it('A4 không chọn khổ của driver thì tự yêu cầu giấy A4', () => {
    const job = { imageFile: '/tmp/c.jpg', orientation: 'portrait' as const, copies: 1, inches: paperInches('A4') }
    expect(lpArgs(job)).toEqual(['-n', '1', '-o', 'fit-to-page', '-o', 'media=A4', '--', '/tmp/c.jpg'])
    expect(lpArgs({ ...job, cupsPageSize: 'A4.Borderless' })).not.toContain('media=A4')
  })
})

describe('chọn máy in theo khổ khung', () => {
  const p = { enabled: true, name: 'DNP', cupsPageSize: 'PR (4x6)', devmode: 'xx' }
  it('A4 ra máy in riêng; để trống thì ra máy chính nhưng không mang theo khổ 4x6', () => {
    expect(printerTarget({ ...p, sizes: { A4: { name: 'Epson' } } }, 'A4')).toEqual({ name: 'Epson' })
    expect(printerTarget(p, 'A4')).toEqual({ name: 'DNP' })
  })
  it('các khổ cũ giữ nguyên cách chọn', () => {
    const main = { name: 'DNP', cupsPageSize: 'PR (4x6)', devmode: 'xx' }
    expect(printerTarget(p, '4x6')).toEqual(main)
    expect(printerTarget(p, '5x7')).toEqual(main)
    expect(printerTarget(p, '2x6')).toEqual({ ...main, devmode: undefined })
    expect(printerTarget({ ...p, strip: { cupsPageSize: 'div2' } }, '2x6')).toEqual({ name: 'DNP', cupsPageSize: 'div2' })
  })
})

describe('đường dẫn chương trình máy ảnh', () => {
  it('có .exe trên Windows, không có trên Mac', () => {
    expect(helperPath('/r', 'canon', 'win32')).toMatch(/canon[\\/]ronbooth-canon-helper\.exe$/)
    expect(helperPath('/r', 'sony', 'darwin')).toMatch(/sony[\\/]ronbooth-sony-helper$/)
  })
})
