import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { describeWinPaper, listWinPapers, parseReply, printWindows } from '../src/main/print-win'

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

  it('báo lỗi rõ khi không có máy in', async () => {
    await expect(printWindows({ file: 'x', printer: 'Không có', inches: [4, 6], copies: 1 })).rejects.toThrow('Không thấy máy in')
  }, 30000)
})
