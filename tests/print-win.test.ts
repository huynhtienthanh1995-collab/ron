import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { describeWinPaper, findCutOption, listWinPapers, parseReply, printWindows } from '../src/main/print-win'

describe('in trên Windows', () => {
  it('đọc phản hồi của PowerShell, bỏ dòng lạ', () => {
    expect(parseReply('rác\r\nRB:{"ok":true,"paper":"(6x4)"}\r\n')).toEqual({ ok: true, paper: '(6x4)' })
    expect(parseReply('rác')).toBeNull()
  })
  it('mô tả khổ giấy', () => {
    expect(describeWinPaper({ name: '(6x4)', w: 600, h: 400, isDefault: false })).toBe('(6x4) (6x4 inch)')
  })
})

// Chạy thật trên Windows, in ra file bằng máy in PDF có sẵn.
describe.runIf(process.platform === 'win32')('in thật ra PDF', () => {
  const printer = 'Microsoft Print to PDF'
  it('liệt kê khổ giấy của driver', async () => {
    const sizes = await listWinPapers(printer)
    expect(sizes.length).toBeGreaterThan(0)
    expect(sizes.filter((s) => s.isDefault).length).toBe(1)
  }, 30000)

  it('in ảnh ngang phủ kín trang nằm, đường dẫn có dấu tiếng Việt', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb in thử '))
    const jpg = path.join(dir, 'ảnh.jpg')
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      "Add-Type -AssemblyName System.Drawing; $b = New-Object Drawing.Bitmap 1800,1200; $g = [Drawing.Graphics]::FromImage($b); $g.Clear('Red'); $b.Save($env:RB_JPG, [Drawing.Imaging.ImageFormat]::Jpeg)"
    ], { env: { ...process.env, RB_JPG: jpg } })
    const pdf = path.join(dir, 'ra.pdf')
    const r = await printWindows({ file: jpg, printer, paper: 'A4', inches: [4, 6], copies: 1, printToFile: pdf })
    expect(r).toEqual({ paper: 'A4', landscape: true })
    for (let i = 0; i < 40 && !(fs.existsSync(pdf) && fs.statSync(pdf).size > 1000); i++) await new Promise((ok) => setTimeout(ok, 250))
    expect(fs.readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-')
  }, 60000)

  it('tìm tuỳ chọn 2inch cut kiểu DNP trong Print Schema', async () => {
    const xml = `<?xml version="1.0"?>
<psf:PrintCapabilities xmlns:psf="http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework" xmlns:psk="http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords" xmlns:ns0="http://vidu/driver" version="1">
  <psf:Feature name="psk:PageOrientation"><psf:Option name="psk:Portrait"/><psf:Option name="psk:Landscape"/></psf:Feature>
  <psf:Feature name="ns0:User0001"><psf:Property name="psk:DisplayName"><psf:Value>2inch cut</psf:Value></psf:Property>
    <psf:Option name="ns0:A"><psf:Property name="psk:DisplayName"><psf:Value>Disable</psf:Value></psf:Property></psf:Option>
    <psf:Option name="ns0:B"><psf:Property name="psk:DisplayName"><psf:Value>Enable</psf:Value></psf:Property></psf:Option>
  </psf:Feature>
</psf:PrintCapabilities>`
    expect(await findCutOption(xml)).toEqual(['User0001', 'B', 'A'])
  }, 30000)

  // Máy in PDF không có dao cắt nên mượn tuỳ chọn hướng giấy: ảnh đứng mà ra trang nằm nghĩa là driver đã nhận.
  it('đặt được tuỳ chọn của driver trong lệnh in, không có thì vẫn in', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-cut-'))
    const jpg = path.join(dir, 'a.jpg')
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      "Add-Type -AssemblyName System.Drawing; $b = New-Object Drawing.Bitmap 1200,1800; $b.Save($env:RB_JPG, [Drawing.Imaging.ImageFormat]::Jpeg)"
    ], { env: { ...process.env, RB_JPG: jpg } })
    const job = { file: jpg, printer, paper: 'A4', inches: [4, 6] as [number, number], copies: 1, strip: true }
    const opt = { cutFeature: 'PageOrientation', cutOn: '^Landscape$', cutOff: '^Portrait$' }
    const on = await printWindows({ ...job, ...opt, printToFile: path.join(dir, '1.pdf') })
    expect(on).toEqual({ paper: 'A4', landscape: true, cut: 'on' })
    const off = await printWindows({ ...job, ...opt, strip: false, printToFile: path.join(dir, '2.pdf') })
    expect(off).toEqual({ paper: 'A4', landscape: false, cut: 'off' })
    const none = await printWindows({ ...job, printToFile: path.join(dir, '3.pdf') })
    expect(none.cut).toBe('none')
    expect(none.cutDetail).toContain('PageOrientation')
  }, 90000)

  it('báo lỗi rõ khi không có máy in', async () => {
    await expect(printWindows({ file: 'x', printer: 'Không có', inches: [4, 6], copies: 1 })).rejects.toThrow('Không thấy máy in')
  }, 30000)
})
