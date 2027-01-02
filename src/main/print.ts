import { execFile } from 'node:child_process'
import type { BrowserWindow } from 'electron'
import type { Orientation } from '@shared/types'
import { paperOf } from '@shared/layout'
import type { PresetKey, PresetResult, PrintSetup } from '@shared/print-preset'
import { listWinPapers, NO_A4, printWindows, winQueues, type CutState } from './print-win'
import { parseCupsState, type QueueState } from './print-pool'

export interface PrintJob {
  imageFile: string
  orientation: Orientation
  copies: number
  printerName?: string
  /** Khổ giấy của driver: tên CUPS trên macOS, tên khổ giấy trong driver trên Windows. */
  cupsPageSize?: string
  /** Cạnh ngắn x cạnh dài của giấy (inch), mặc định 4x6. */
  inches?: [number, number]
  /** Khung dải 2x6 cần cắt đôi (Windows: tự bật/tắt tuỳ chọn cắt của driver). */
  strip?: boolean
  /** Windows: cài đặt driver đã lưu cho loại khung này. */
  devmode?: string
  /** Mac: tuỳ chọn driver đã lưu cho loại khung này. */
  cupsOptions?: string[]
}

const isA4 = (job: PrintJob): boolean => !!job.inches && paperOf(job.inches, job.strip) === 'A4'

/**
 * In ảnh thẳng ra máy in (không hiện hộp thoại).
 * Với dải 2x6, ảnh đã được ghép 2 dải cạnh nhau trên khổ 4x6; việc cắt đôi do driver DNP đảm nhận
 * (xem docs/may-in.md: tạo bản sao máy in có bật "2 inch cut" rồi gán cho khung dải).
 */
export async function printImage(job: PrintJob): Promise<{ cut?: CutState; cutDetail?: string; paper?: string; copies?: string }> {
  if (process.platform === 'win32') {
    return printWindows({
      file: job.imageFile,
      printer: job.printerName || undefined,
      paper: job.cupsPageSize,
      inches: job.inches ?? [4, 6],
      copies: job.copies,
      strip: job.strip,
      ...(isA4(job) ? { mustFit: true } : {}),
      devmode: job.devmode
    })
  }
  const a4 = isA4(job) && !job.cupsPageSize
  if (a4 && process.platform === 'darwin') {
    const sizes = await listPageSizes(job.printerName)
    if (sizes.length && !sizes.some((z) => /^a4(?![0-9])|_a4_|^w595h842/i.test(z.value))) throw new Error(NO_A4)
  }
  await printWithLp(job)
  return {}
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

/** Hàng chờ và lỗi của các máy in (Windows, Mac). */
export async function printerQueues(names: string[]): Promise<Record<string, QueueState>> {
  if (process.platform === 'win32') return winQueues(names)
  const out: Record<string, QueueState> = {}
  await Promise.all(
    names.map(async (n) => {
      try {
        const [jobs, options] = await Promise.all([run('lpstat', ['-o', n]), run('lpoptions', ['-p', n])])
        out[n] = parseCupsState(jobs, options, n)
      } catch {
        out[n] = { jobs: [], problem: 'không thấy máy in trong máy Mac' }
      }
    })
  )
  return out
}

/** Tham số cho lệnh lp: in ảnh vừa khít khổ giấy, chọn khổ CUPS nếu có (vd. khổ cắt đôi của DNP). */
export function lpArgs(job: PrintJob): string[] {
  const args: string[] = []
  if (job.printerName) args.push('-d', job.printerName)
  args.push('-n', String(Math.max(1, job.copies)))
  args.push('-o', 'fit-to-page')
  if (job.cupsPageSize) args.push('-o', `PageSize=${job.cupsPageSize}`)
  else if (isA4(job)) args.push('-o', 'media=A4')
  for (const o of job.cupsOptions ?? []) args.push('-o', o)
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

/** Danh sách khổ giấy của driver máy in (macOS qua CUPS, Windows qua System.Drawing). */
export async function listPageSizes(printerName?: string): Promise<{ value: string; label: string; isDefault: boolean }[]> {
  try {
    if (process.platform === 'win32') return await listWinPapers(printerName)
    const args = printerName ? ['-p', printerName, '-l'] : ['-l']
    return parseCupsPageSizes(await run('lpoptions', args))
  } catch {
    return []
  }
}

/**
 * Mac: cài đặt in báo A4 từ kết quả `lpoptions -l`: chất lượng, loại giấy, khổ A4 chừa lề hoặc tràn viền, luôn in một mặt.
 * Chỉ lấy lựa chọn có thật trong driver; không đổi mặc định của hàng in.
 */
export function cupsPreset(output: string, setup: PrintSetup): { cupsPageSize: string; cupsOptions: string[]; applied: PresetResult } {
  const q = { fast: /^(draft|fast)/i, normal: /^(normal|standard)/i, high: /^(high|best|fine)/i }[setup.quality]
  const media = { plain: /^(stationery|plain.*)$/i, inkjet: /^(stationery-inkjet|inkjet.*|photographic-matte)$/i, glossy: /^(photographic-glossy|.*gloss.*)$/i }[setup.media]
  const wants: [PresetKey, RegExp, RegExp][] = [
    ['duplex', /^(Duplex|.*Duplex)$/i, /^(None|Off|False|OneSided)$/i],
    ['media', /^.*MediaType$/i, media],
    ['quality', /^.*(PrintQuality|OutputMode)$/i, q]
  ]
  const features = output.split(/\r?\n/).flatMap((l) => {
    const m = /^([^\s/:]+)(?:\/[^:]*)?:\s*(.*)$/.exec(l)
    return m ? [{ key: m[1], values: m[2].trim().split(/\s+/).map((v) => v.replace(/^\*/, '')) }] : []
  })
  const sizes = features.find((f) => f.key === 'PageSize')?.values ?? []
  const plain = sizes.find((v) => /^(iso_)?a4$|^w595h842$/i.test(v))
  const full = sizes.find((v) => /^(iso_)?a4[._-]?(fullbleed|borderless)/i.test(v))
  const a4 = setup.borderless ? (full ?? plain) : (plain ?? full)
  if (!a4) throw new Error(NO_A4)
  const applied: PresetResult = { borderless: (a4 === full) === setup.borderless ? 'ok' : 'none' }
  const cupsOptions: string[] = []
  for (const [key, feature, option] of wants) {
    const hit = features.flatMap((f) => (feature.test(f.key) ? f.values.filter((v) => option.test(v)).map((v) => `${f.key}=${v}`) : []))[0]
    applied[key] = hit ? 'ok' : 'none'
    if (hit) cupsOptions.push(hit)
  }
  return { cupsPageSize: a4, cupsOptions, applied }
}

export async function macPreset(printer: string | undefined, setup: PrintSetup): Promise<{ printer?: string } & ReturnType<typeof cupsPreset>> {
  return { printer, ...cupsPreset(await run('lpoptions', printer ? ['-p', printer, '-l'] : ['-l']), setup) }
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
