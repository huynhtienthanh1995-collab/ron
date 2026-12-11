import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: class {} }))
const { describePageSize, lpArgs, parseCupsPageSizes } = await import('../src/main/print')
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
})

describe('đường dẫn chương trình máy ảnh', () => {
  it('có .exe trên Windows, không có trên Mac', () => {
    expect(helperPath('/r', 'canon', 'win32')).toMatch(/canon[\\/]ronbooth-canon-helper\.exe$/)
    expect(helperPath('/r', 'sony', 'darwin')).toMatch(/sony[\\/]ronbooth-sony-helper$/)
  })
})
