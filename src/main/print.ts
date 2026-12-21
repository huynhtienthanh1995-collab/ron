import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BrowserWindow } from 'electron'
import type { Orientation } from '@shared/types'

export interface PrintJob {
  imageFile: string
  orientation: Orientation
  copies: number
  printerName?: string
  /** Khổ giấy CUPS (chỉ macOS). */
  cupsPageSize?: string
  /** Cạnh ngắn x cạnh dài của giấy (inch), mặc định 4x6. */
  inches?: [number, number]
}

/** HTML in một ảnh tràn hết khổ giấy, không lề. */
export function printHtml(imageFileName: string, orientation: Orientation, inches: [number, number] = [4, 6]): string {
  const [a, b] = inches
  const size = orientation === 'landscape' ? `${b}in ${a}in` : `${a}in ${b}in`
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: ${size}; margin: 0 }
html,body { margin:0; padding:0; width:100%; height:100%; background:#fff }
img { display:block; width:100vw; height:100vh; object-fit:cover }
</style></head><body><img src="${encodeURI(imageFileName)}"></body></html>`
}

/**
 * In ảnh thẳng ra máy in (không hiện hộp thoại).
 * Với dải 2x6, ảnh đã được ghép 2 dải cạnh nhau trên khổ 4x6; việc cắt đôi do driver DNP đảm nhận
 * (xem docs/may-in.md: tạo bản sao máy in có bật "2 inch cut" rồi gán cho khung dải).
 */
export async function printImage(job: PrintJob): Promise<void> {
  if (process.platform === 'darwin') return printWithLp(job)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ronbooth-print-'))
  const img = path.join(dir, 'in.jpg')
  fs.copyFileSync(job.imageFile, img)
  const html = path.join(dir, 'in.html')
  fs.writeFileSync(html, printHtml('in.jpg', job.orientation, job.inches))

  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  try {
    await win.loadFile(html)
    await new Promise<void>((resolve, reject) => {
      win.webContents.print(
        {
          silent: true,
          printBackground: true,
          deviceName: job.printerName || undefined,
          copies: Math.max(1, job.copies),
          landscape: job.orientation === 'landscape',
          margins: { marginType: 'none' },
          // Micromet, đơn vị Electron dùng cho pageSize.
          pageSize: { width: Math.round((job.inches?.[0] ?? 4) * 25400), height: Math.round((job.inches?.[1] ?? 6) * 25400) }
        },
        (success, reason) => (success ? resolve() : reject(new Error(reason || 'In thất bại')))
      )
    })
  } finally {
    win.destroy()
    fs.rm(dir, { recursive: true, force: true }, () => undefined)
  }
}

export async function listPrinters(win: BrowserWindow): Promise<{ name: string; isDefault: boolean }[]> {
  const list = await win.webContents.getPrintersAsync()
  return list.map((p) => ({ name: p.name, isDefault: !!(p as { isDefault?: boolean }).isDefault }))
}

// ---------------- macOS: in qua CUPS (lệnh lp) ----------------

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout: 30000 }, (err, stdout, stderr) =>
      err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout)
    )
  )
}

/** Tham số cho lệnh lp: in ảnh vừa khít khổ giấy, chọn khổ CUPS nếu có (vd. khổ cắt đôi của DNP). */
export function lpArgs(job: PrintJob): string[] {
  const args: string[] = []
  if (job.printerName) args.push('-d', job.printerName)
  args.push('-n', String(Math.max(1, job.copies)))
  args.push('-o', 'fit-to-page')
  if (job.cupsPageSize) args.push('-o', `PageSize=${job.cupsPageSize}`)
  if (job.orientation === 'landscape') args.push('-o', 'landscape')
  args.push('--', job.imageFile)
  return args
}

async function printWithLp(job: PrintJob): Promise<void> {
  await run('lp', lpArgs(job))
}

/**
 * Đọc dòng PageSize trong kết quả `lpoptions -p <máy in> -l`, ví dụ:
 *   PageSize/Media Size: w288h432 *w288h432-div2 w360h504
 * Dấu * là khổ đang mặc định.
 */
export function parseCupsPageSizes(output: string): { value: string; label: string; isDefault: boolean }[] {
  const line = output.split(/\r?\n/).find((l) => /^PageSize\//.test(l) || /^PageSize:/.test(l))
  if (!line) return []
  const values = line.slice(line.indexOf(':') + 1).trim().split(/\s+/).filter(Boolean)
  return values.map((v) => {
    const isDefault = v.startsWith('*')
    const value = isDefault ? v.slice(1) : v
    return { value, label: describePageSize(value), isDefault }
  })
}

/** Đổi tên khổ dạng w288h432-div2 thành mô tả dễ đọc. */
export function describePageSize(value: string): string {
  const m = /^w(\d+)h(\d+)(.*)$/.exec(value)
  if (!m) return value
  const inch = (pt: string): string => String(Math.round((Number(pt) / 72) * 10) / 10)
  const rest = m[3] ? ` (${m[3].replace(/^[-_]/, '')})` : ''
  return `${inch(m[1])}x${inch(m[2])} inch${rest} – ${value}`
}

export async function listCupsPageSizes(printerName?: string): Promise<{ value: string; label: string; isDefault: boolean }[]> {
  if (process.platform !== 'darwin') return []
  try {
    const args = printerName ? ['-p', printerName, '-l'] : ['-l']
    return parseCupsPageSizes(await run('lpoptions', args))
  } catch {
    return []
  }
}

/** Mac: liệt kê máy in đang cắm USB (CUPS) và cho biết đã có driver/máy in tương ứng chưa. */
export async function listUsbPrinters(): Promise<import('@shared/printer-drivers').UsbPrinter[]> {
  if (process.platform !== 'darwin') return []
  const { findDriver } = await import('@shared/printer-drivers')
  const { execFile } = await import('node:child_process')
  const run = (cmd: string, args: string[]): Promise<string> =>
    new Promise((res) => execFile(cmd, args, { timeout: 30000 }, (_e, out) => res(String(out ?? ''))))
  const [devices, queues] = await Promise.all([run('lpinfo', ['--include-schemes', 'usb', '-v']), run('lpstat', ['-v'])])
  const base = (u: string): string => u.split('?')[0].toLowerCase()
  const installed = new Set([...queues.matchAll(/(usb:\/\/\S+)/g)].map((m) => base(m[1])))
  return [...devices.matchAll(/^direct (usb:\/\/\S+)/gm)].map((m) => {
    const uri = m[1]
    const name = decodeURIComponent(uri.slice('usb://'.length).split('?')[0]).replace('/', ' ')
    return { name, uri, installed: installed.has(base(uri)), driverId: findDriver(uri)?.id }
  })
}
