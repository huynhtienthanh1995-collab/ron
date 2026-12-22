import { describe, expect, it } from 'vitest'
import { installCommand, installResult } from '../src/main/camera/sony-driver'

describe('cài driver Sony', () => {
  it('giữ nguyên đường dẫn có dấu cách và dấu nháy', () => {
    const cmd = installCommand('C:\\Windows\\System32\\pnputil.exe', "C:\\Users\\An's PC\\sony\\srcameradriver.inf")
    expect(cmd).toContain(`'/add-driver "C:\\Users\\An''s PC\\sony\\srcameradriver.inf" /install'`)
    expect(cmd).toContain('-Verb RunAs')
  })
  it('đọc mã thoát của pnputil', () => {
    expect(installResult(0)).toMatch(/Đã cài/)
    expect(installResult(259)).toMatch(/Đã cài/)
    expect(installResult(3010)).toMatch(/Khởi động lại/)
    expect(() => installResult(1223)).toThrow(/bấm Yes/)
    expect(() => installResult(5)).toThrow(/mã 5/)
  })
})
