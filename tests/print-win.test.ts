import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { appliedSetup, presetNote, type PrintMedia, type PrintQuality, type PrintSetup } from '../src/shared/print-preset'
import { describeWinPaper, findCutOption, listWinPapers, parseReply, presetCommandLength, printCommandLength, maybePrinted, presetWants, presetXml, printWindows, winDriverSetup, winPreset, winQueues } from '../src/main/print-win'

describe('in trên Windows', () => {
  it('đọc phản hồi của PowerShell, bỏ dòng lạ', () => {
    expect(parseReply('rác\r\nRB:{"ok":true,"paper":"(6x4)"}\r\n')).toEqual({ ok: true, paper: '(6x4)' })
    expect(parseReply('rác')).toBeNull()
    // Bị ngắt sau khi Windows nhận lệnh, hoặc báo lỗi sau đó: tờ có thể đã in.
    expect(maybePrinted('RBSENT\r\n')).toBe(true)
    expect(maybePrinted('')).toBe(false)
    expect(maybePrinted('RBSENT\r\nRB:{"ok":false,"error":"x","sent":false}\r\n')).toBe(false)
    expect(maybePrinted('RB:{"ok":false,"error":"x","sent":true}')).toBe(true)
  })
  it('mô tả khổ giấy', () => {
    expect(describeWinPaper({ name: '(6x4)', w: 600, h: 400, isDefault: false })).toBe('(6x4) (6x4 inch)')
  })
})

describe('đặt nhanh cho in báo A4', () => {
  const set = (quality: PrintQuality, media: PrintMedia = 'plain', borderless = false): PrintSetup => ({ quality, media, borderless })
  it('chọn đúng chất lượng, loại giấy, viền; tràn viền đặt sau cùng', () => {
    const opt = (s: PrintSetup): string[][] => presetWants(s).map((w) => w.option)
    expect(opt(set('fast'))).toEqual([['OneSided'], ['Plain'], ['Draft'], ['None']])
    expect(opt(set('high', 'glossy', true)).slice(2)).toEqual([['High'], ['Borderless']])
    expect(presetWants(set('fast')).at(-1)?.key).toBe('borderless')
  })
  it('chỉ đặt mục đã biết, lệnh không dài quá mức Windows nhận', () => {
    expect(presetWants({ borderless: true }).map((w) => w.key)).toEqual(['duplex', 'borderless'])
    expect(presetCommandLength()).toBeLessThan(32000)
    expect(printCommandLength()).toBeLessThan(32000)
  })
  it('không nhận là xong khi driver chưa xác nhận', () => {
    const ok = { quality: 'ok', media: 'ok', borderless: 'ok' } as const
    expect(presetNote(set('fast'), { applied: { ...ok, duplex: 'ok' } })).toBe('Đã đặt: chất lượng Nhanh, giấy thường, chừa lề trắng, in một mặt.')
    expect(presetNote(set('fast'), { applied: { ...ok, duplex: 'none' } })).toBe('Đã đặt: chất lượng Nhanh, giấy thường, chừa lề trắng. Driver không có mục in hai mặt.')
    expect(presetNote(set('normal'), { applied: { quality: 'refused', media: 'ok' } })).toContain('Chưa xác nhận được: chất lượng Thường, chừa lề trắng, in một mặt')
    expect(presetNote(set('high'), { applied: {} })).toContain('Driver không nhận mục nào')
  })
  it('không tràn viền được: hiện đúng là chừa lề, nói lý do và cách làm', () => {
    const want = set('fast', 'plain', true)
    const applied = { quality: 'ok', media: 'ok', duplex: 'none', borderless: 'refused' } as const
    expect(appliedSetup(want, { applied })).toEqual({ quality: 'fast', media: 'plain', borderless: false })
    expect(appliedSetup(want, { applied, now: { quality: 'fast', borderless: false } })).toEqual({ quality: 'fast', borderless: false })
    expect(presetNote(want, { applied, alts: [{ media: 'glossy', quality: 'high' }] })).toContain('Máy in không cho in tràn viền với Giấy thường, chất lượng Nhanh')
    expect(presetNote(want, { applied, alts: [], driver: 'Brother DCP-T226' })).toMatch(/Bấm Cài đặt driver….*bật Borderless/)
    expect(presetNote(want, { applied, alts: [], driver: 'Brother DCP-T226' })).not.toContain('driver chung')
    expect(presetNote(want, { applied, driver: 'Microsoft IPP Class Driver' })).toContain('cài driver của hãng')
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
    expect(on).toMatchObject({ paper: 'A4', landscape: true, cut: 'on' })
    const off = await printWindows({ ...job, ...opt, strip: false, printToFile: path.join(dir, '2.pdf') })
    expect(off).toMatchObject({ paper: 'A4', landscape: false, cut: 'off' })
    const none = await printWindows({ ...job, printToFile: path.join(dir, '3.pdf') })
    expect(none.cut).toBe('none')
    expect(none.cutDetail).toContain('PageOrientation')
  }, 90000)

  it('in theo cài đặt driver đã lưu', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-dev-'))
    const jpg = path.join(dir, 'a.jpg')
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      "Add-Type -AssemblyName System.Drawing; $b = New-Object Drawing.Bitmap 1200,1800; $b.Save($env:RB_JPG, [Drawing.Imaging.ImageFormat]::Jpeg)"
    ], { env: { ...process.env, RB_JPG: jpg } })
    // Đổi khổ giấy trong cài đặt thành A5 (dmPaperSize ở byte 78). Không có cài đặt này app sẽ chọn Statement vì gần cỡ hơn.
    const got = await winDriverSetup({ printer, quiet: true })
    const raw = Buffer.from(got.devmode!, 'base64')
    raw.writeInt16LE(11, 78)
    raw.writeUInt32LE(raw.readUInt32LE(72) | 2, 72)
    const saved = await winDriverSetup({ printer, quiet: true, devmode: raw.toString('base64') })
    const job = { file: jpg, printer, inches: [5.65, 8.4] as [number, number], copies: 1, strip: true }
    expect((await printWindows({ ...job, printToFile: path.join(dir, '1.pdf') })).paper).toBe('Statement')
    expect(await printWindows({ ...job, devmode: saved.devmode, printToFile: path.join(dir, '2.pdf') })).toEqual({ paper: 'A5', landscape: false, cut: 'driver' })
  }, 90000)

  it('bảng cài đặt của driver hiện ra, bấm Cancel thì không lưu gì', async () => {
    const wait = winDriverSetup({ printer })
    const seen = execFileSync('powershell.exe', ['-NoProfile', '-Command', `
      $u = Add-Type -PassThru -Namespace T -Name U -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
      foreach ($i in 1..60) {
        $h = [IntPtr]::Zero
        while (($h = $u::FindWindowEx([IntPtr]::Zero, $h, '#32770', [NullString]::Value)) -ne [IntPtr]::Zero) {
          $s = New-Object Text.StringBuilder 300; [void]$u::GetWindowText($h, $s, 300)
          if ($s.ToString() -match 'Print to PDF') { foreach ($j in 1..20) { Start-Sleep -Milliseconds 400; $v = $u::IsWindowVisible($h); if ($v) { break } }; [void]$u::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero); "visible=$v"; exit }
        }
        Start-Sleep -Milliseconds 500
      }
      'khong thay'`]).toString().trim()
    expect(seen).toBe('visible=True')
    expect(await wait).toEqual({ printer })
  }, 60000)

  it('A4 tự chọn đúng khổ; máy không có cỡ cần in thì báo lỗi, không in nhầm giấy', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-a4-'))
    const jpg = path.join(dir, 'a.jpg')
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      "Add-Type -AssemblyName System.Drawing; $b = New-Object Drawing.Bitmap 2480,3508; $b.Save($env:RB_JPG, [Drawing.Imaging.ImageFormat]::Jpeg)"
    ], { env: { ...process.env, RB_JPG: jpg } })
    const job = { file: jpg, printer, copies: 1, strip: false, mustFit: true }
    expect(await printWindows({ ...job, inches: [210 / 25.4, 297 / 25.4], printToFile: path.join(dir, '1.pdf') })).toMatchObject({ paper: 'A4', landscape: false })
    await expect(printWindows({ ...job, inches: [13.3, 57], printToFile: path.join(dir, '2.pdf') })).rejects.toThrow('không có khổ A4')
  }, 60000)

  it('đặt nhanh: nhận tên chuẩn lẫn nhãn riêng của hãng, giữ nguyên mục khác', async () => {
    const ns = 'xmlns:psf="http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework" xmlns:psk="http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords" version="1"'
    const caps = `<psf:PrintCapabilities ${ns} xmlns:ns0="http://vidu/driver">
  <psf:Feature name="psk:PageMediaType"><psf:Option name="psk:Photographic"/><psf:Option name="psk:Plain"/></psf:Feature>
  <psf:Feature name="psk:PageOutputQuality"><psf:Option name="ns0:Q1"><psf:Property name="psk:DisplayName"><psf:Value>Fast</psf:Value></psf:Property></psf:Option><psf:Option name="psk:Normal"/></psf:Feature>
</psf:PrintCapabilities>`
    const ticket = `<psf:PrintTicket ${ns}><psf:Feature name="psk:PageOrientation"><psf:Option name="psk:Portrait"/></psf:Feature><psf:Feature name="psk:PageMediaType"><psf:Option name="psk:Photographic"/></psf:Feature></psf:PrintTicket>`
    const r = await presetXml(caps, ticket, { quality: 'fast', media: 'plain', borderless: false })
    expect(r.applied).toEqual({ borderless: 'none', duplex: 'none', media: 'ok', quality: 'ok' })
    expect(r.xml).toContain('psk:Plain')
    expect(r.xml).toContain(':Q1')
    expect(r.xml).toContain('psk:Portrait')
    expect(r.xml).not.toContain('Photographic')
    const caps2 = `<psf:PrintCapabilities ${ns} xmlns:ns0="http://vidu/driver">
  <psf:Feature name="psk:PageMediaType"><psf:Option name="psk:Plain"/><psf:Option name="ns0:M2"><psf:Property name="psk:DisplayName"><psf:Value>Inkjet Paper</psf:Value></psf:Property></psf:Option><psf:Option name="ns0:M3"><psf:Property name="psk:DisplayName"><psf:Value>Other Glossy</psf:Value></psf:Property></psf:Option></psf:Feature>
  <psf:Feature name="psk:PageBorderless"><psf:Option name="psk:Borderless"/><psf:Option name="psk:None"/></psf:Feature>
</psf:PrintCapabilities>`
    const g = await presetXml(caps2, ticket, { quality: 'high', media: 'glossy', borderless: true })
    expect(g.applied).toEqual({ borderless: 'ok', duplex: 'none', media: 'ok', quality: 'none' })
    expect(g.xml).toContain(':M3')
    expect(g.xml).toContain('psk:Borderless')
    expect((await presetXml(caps2, ticket, { quality: 'high', media: 'inkjet', borderless: false })).xml).toContain(':M2')
    // Driver không cho tràn viền với giấy thường: giữ chừa lề và chỉ ra loại giấy làm được.
    const no = await presetXml(caps2.replace('<psf:Feature name="psk:PageBorderless">', '<psf:Feature name="psk:PageOutputQuality"><psf:Option name="psk:Draft"/><psf:Option name="psk:High"/></psf:Feature><psf:Feature name="psk:PageBorderless">'), ticket, { quality: 'fast', media: 'plain', borderless: true }, [['Plain', 'Borderless'], ['Draft', 'Borderless']])
    expect(no.applied).toEqual({ borderless: 'refused', duplex: 'none', media: 'ok', quality: 'ok' })
    expect(no.now).toEqual({ media: 'plain', quality: 'fast', borderless: false })
    expect(no.alts).toEqual([{ media: 'inkjet', quality: 'high' }, { media: 'glossy', quality: 'high' }])
  }, 60000)

  it('đặt nhanh: cài đặt trả về in được ra A4', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-preset-'))
    const jpg = path.join(dir, 'a.jpg')
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      "Add-Type -AssemblyName System.Drawing; $b = New-Object Drawing.Bitmap 2480,3508; $b.Save($env:RB_JPG, [Drawing.Imaging.ImageFormat]::Jpeg)"
    ], { env: { ...process.env, RB_JPG: jpg } })
    const r = await winPreset(printer, { quality: 'normal', media: 'plain', borderless: false })
    expect(r.printer).toBe(printer)
    expect(r.driver).not.toBe('')
    // Máy in PDF phủ kín tờ giấy: đo được là tràn viền dù driver không khai báo mục này.
    expect((await winPreset(printer, { borderless: true }, r.devmode)).applied.borderless).toBe('ok')
    expect((await winPreset(printer, {}, r.devmode)).now?.borderless).toBe(true)
    const done = await printWindows({ file: jpg, printer, inches: [210 / 25.4, 297 / 25.4], copies: 1, strip: false, mustFit: true, devmode: r.devmode, printToFile: path.join(dir, '1.pdf') })
    expect(done).toMatchObject({ paper: 'A4', landscape: false, cut: 'driver' })
    // Cài đặt đã lưu có số bản là 2: lệnh in một tờ vẫn chỉ ra một bản.
    const two = Buffer.from(r.devmode, 'base64')
    two[73] |= 1
    two.writeInt16LE(2, 86)
    const one = await printWindows({ file: jpg, printer, inches: [210 / 25.4, 297 / 25.4], copies: 1, strip: false, mustFit: true, devmode: two.toString('base64'), printToFile: path.join(dir, '2.pdf') })
    expect(one.copies).toBe('đã lưu 2, gửi 1')
  }, 90000)

  it('đọc hàng chờ: máy rảnh không có lỗi, máy không có thì báo', async () => {
    const q = await winQueues([printer, 'Không có'])
    expect(q[printer]).toEqual({ jobs: [] })
    expect(q['Không có'].problem).toContain('không thấy')
  }, 30000)

  it('báo lỗi rõ khi không có máy in', async () => {
    await expect(printWindows({ file: 'x', printer: 'Không có', inches: [4, 6], copies: 1 })).rejects.toThrow('Không thấy máy in')
  }, 30000)
})
