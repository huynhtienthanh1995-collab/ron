import { execFile, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { tintLabel, warmLabel, type CameraProp, type CameraPropKey } from '@shared/camera-props'
import type { CameraStatus } from '@shared/types'
import type { CameraDriver } from './types'

/**
 * Tách từng ảnh JPEG trong luồng MJPEG (nối liền các ảnh, mỗi ảnh mở đầu FFD8, kết thúc FFD9).
 * gphoto2 --capture-movie --stdout xuất ra đúng dạng này.
 */
export class MjpegSplitter {
  private buf: Buffer = Buffer.alloc(0)

  constructor(
    private onFrame: (jpeg: Buffer) => void,
    private maxBuffer = 20 * 1024 * 1024
  ) {}

  push(chunk: Buffer): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk
    for (;;) {
      const start = this.buf.indexOf(SOI)
      if (start < 0) {
        this.buf = Buffer.alloc(0)
        return
      }
      const end = this.buf.indexOf(EOI, start + 2)
      if (end < 0) {
        if (start > 0) this.buf = this.buf.subarray(start)
        if (this.buf.length > this.maxBuffer) this.buf = Buffer.alloc(0)
        return
      }
      this.onFrame(Buffer.from(this.buf.subarray(start, end + 2)))
      this.buf = this.buf.subarray(end + 2)
    }
  }
}
const SOI = Buffer.from([0xff, 0xd8])
const EOI = Buffer.from([0xff, 0xd9])

/** Đọc danh sách máy từ `gphoto2 --auto-detect`. */
export function parseAutoDetect(out: string): { model: string; port: string }[] {
  return out
    .split(/\r?\n/)
    .slice(2) // bỏ dòng tiêu đề và dòng gạch ngang
    .map((l) => /^(.*?)\s{2,}(usb:\S*|ptpip:\S*|serial:\S*)\s*$/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ model: m[1].trim(), port: m[2] }))
}

/**
 * Tham số live view. Máy Canon EOS (đã thử: EOS M50) mặc định gửi khung 480x320, quá nhỏ cho
 * màn hình chờ; đặt liveviewsize=Large (960x640) trong cùng lệnh, vì máy quên cài đặt này
 * khi gphoto2 thoát. Máy hãng khác không có mục này nên không thêm.
 */
export function liveViewArgs(model?: string): string[] {
  const big = /canon/i.test(model ?? '') ? ['--set-config', 'liveviewsize=0'] : []
  return [...big, '--capture-movie', '--stdout']
}

/** Tên mục cài đặt của gphoto2 cho từng thông số (mỗi hãng đặt tên hơi khác). */
const GP_NAMES: Record<CameraPropKey, string[]> = {
  mode: ['autoexposuremode', 'expprogram', 'exposureprogram'],
  iso: ['iso', 'isospeed'],
  av: ['aperture', 'f-number', 'fnumber'],
  tv: ['shutterspeed', 'shutterspeed2'],
  ev: ['exposurecompensation', 'exposurecompensation2'],
  wb: ['whitebalance'],
  kelvin: ['colortemperature', 'colortemp', 'whitebalancecolortemperature', 'wb_colortemperature'],
  warm: ['whitebalanceadjusta'],
  tint: ['whitebalanceadjustb']
}

const shiftLabel = (key: CameraPropKey, v: string): string =>
  key === 'tint' ? tintLabel(Number(v)) : key === 'warm' ? warmLabel(Number(v)) : v

/** Đọc kết quả `gphoto2 --list-all-config` thành danh sách thông số chụp. */
export function parseGphotoConfig(out: string): CameraProp[] {
  const blocks = new Map<string, { label: string; current: string; choices: string[]; readonly: boolean; type: string }>()
  let name = ''
  let cur: { label: string; current: string; choices: string[]; readonly: boolean; type: string } | null = null
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('/')) {
      name = line.trim().split('/').pop() ?? ''
      cur = { label: '', current: '', choices: [], readonly: false, type: '' }
      blocks.set(name, cur)
    } else if (cur) {
      const m = /^(\w+):\s?(.*)$/.exec(line)
      if (!m) continue
      if (m[1] === 'Label') cur.label = m[2]
      else if (m[1] === 'Current') cur.current = m[2]
      else if (m[1] === 'Readonly') cur.readonly = m[2].trim() === '1'
      else if (m[1] === 'Type') cur.type = m[2].trim()
      else if (m[1] === 'Choice') cur.choices.push(m[2].replace(/^\d+\s/, ''))
    }
  }
  const props: CameraProp[] = []
  for (const key of Object.keys(GP_NAMES) as CameraPropKey[]) {
    const n = GP_NAMES[key].find((x) => blocks.has(x))
    if (!n) continue
    const b = blocks.get(n)!
    let choices = [...new Set(b.choices)]
    // Nhiệt độ màu thường là ô nhập số (TEXT/RANGE), không có danh sách: tự tạo 2500–10000K, bước 100.
    const kelvinFree = key === 'kelvin' && choices.length < 2
    if (kelvinFree) choices = Array.from({ length: 76 }, (_, i) => String(2500 + i * 100))
    props.push({
      key,
      value: `${n}=${b.current}`,
      label: shiftLabel(key, b.current),
      options: choices.map((c) => ({ value: `${n}=${c}`, label: shiftLabel(key, c) })),
      writable: key !== 'mode' && !b.readonly && (kelvinFree || b.type === 'RADIO' || b.type === 'MENU') && choices.length > 1
    })
  }
  return props
}

export function findGphoto2(candidates = ['/opt/homebrew/bin/gphoto2', '/usr/local/bin/gphoto2', '/usr/bin/gphoto2']): string {
  return candidates.find((p) => fs.existsSync(p)) ?? 'gphoto2'
}

/**
 * Máy ảnh qua thư viện mở gphoto2 (đã thử: Panasonic Lumix S1II trên macOS).
 * Dùng được cho nhiều hãng khác (Nikon, Fuji, Canon, Sony đời cũ) mà không cần SDK.
 *
 * Live view: chạy `gphoto2 --capture-movie --stdout`, đọc luồng MJPEG.
 * Chụp: dừng live view, chạy `--capture-image-and-download`, rồi bật lại live view.
 * Trên macOS, dịch vụ ptpcamerad tự chiếm cổng USB của máy ảnh, nên trước mỗi lần dùng
 * gphoto2 app tắt nó (macOS tự bật lại, không ảnh hưởng gì).
 */
export class GPhotoDriver implements CameraDriver {
  readonly kind = 'gphoto2' as const
  private st: CameraStatus = { driver: 'gphoto2', connected: false }
  private live: ChildProcess | null = null
  private onFrame: ((jpeg: Buffer) => void) | null = null
  private lastFrameAt = 0
  private busy: Promise<unknown> = Promise.resolve()

  constructor(
    private bin = findGphoto2(),
    private liveFps = 15,
    private platform: NodeJS.Platform = process.platform,
    private settleMs = 600,
    /** Tham số đứng trước tham số của gphoto2 (kiểm thử chạy bản giả lập qua node, dùng được cả trên Windows). */
    private preArgs: string[] = []
  ) {}

  status(): CameraStatus {
    return { ...this.st }
  }

  /** Giải phóng cổng USB khỏi dịch vụ chụp ảnh của macOS. */
  private async freeUsb(): Promise<void> {
    if (this.platform !== 'darwin') return
    await run('killall', ['-9', 'ptpcamerad']).catch(() => undefined)
  }

  private gp(args: string[], timeout = 30000): Promise<string> {
    return run(this.bin, [...this.preArgs, ...args], timeout).catch((e: Error) => {
      if (/ENOENT/.test(e.message)) throw new Error('Chưa cài gphoto2. Trên Mac chạy: brew install gphoto2')
      throw new Error(friendlyError(e.message))
    })
  }

  async connect(): Promise<CameraStatus> {
    try {
      await this.freeUsb()
      const cams = parseAutoDetect(await this.gp(['--auto-detect'], 15000))
      if (cams.length === 0) throw new Error('Không thấy máy ảnh. Kiểm tra cáp USB, bật máy và chọn chế độ PC (Tether) trên máy')
      this.st = { driver: 'gphoto2', connected: true, model: cams[0].model }
    } catch (e) {
      this.st = { driver: 'gphoto2', connected: false, message: (e as Error).message }
    }
    return this.status()
  }

  async disconnect(): Promise<void> {
    await this.stopLiveView()
    this.onFrame = null
    this.st = { driver: 'gphoto2', connected: false }
  }

  async startLiveView(onFrame: (jpeg: Buffer) => void): Promise<void> {
    this.onFrame = onFrame
    await this.stopProc()
    await this.freeUsb()
    const minGap = 1000 / this.liveFps
    const splitter = new MjpegSplitter((jpeg) => {
      const now = Date.now()
      if (now - this.lastFrameAt < minGap) return
      this.lastFrameAt = now
      this.onFrame?.(jpeg)
    })
    const proc = spawn(this.bin, [...this.preArgs, ...liveViewArgs(this.st.model)], { stdio: ['ignore', 'pipe', 'pipe'] })
    proc.stdout!.on('data', (c: Buffer) => splitter.push(c))
    proc.stderr!.on('data', (d) => {
      const s = String(d).trim()
      if (s && !/^Capturing preview frames/i.test(s)) console.warn('[gphoto2]', s)
    })
    proc.on('error', (e) => console.warn('[gphoto2] không chạy được:', e.message))
    proc.on('exit', () => {
      if (this.live === proc) this.live = null
    })
    this.live = proc
  }

  async stopLiveView(): Promise<void> {
    this.onFrame = null
    await this.stopProc()
  }

  /** Dừng tiến trình live view và chờ nó nhả cổng USB. */
  private async stopProc(): Promise<void> {
    const p = this.live
    if (!p) return
    this.live = null
    await new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        p.kill('SIGKILL')
        resolve()
      }, 3000)
      p.once('exit', () => {
        clearTimeout(t)
        resolve()
      })
      p.kill('SIGINT')
    })
  }

  /** Đọc thông số chụp (tạm dừng live view vì gphoto2 cần cổng USB). */
  props(): Promise<CameraProp[]> {
    return this.exclusive(async () => parseGphotoConfig(await this.gp(['--list-all-config'], 30000)))
  }

  /** value có dạng "tên-mục=giá-trị" như props() trả về. */
  setProp(_key: CameraPropKey, value: string): Promise<CameraProp[]> {
    return this.exclusive(async () => {
      await this.gp(['--set-config', value], 20000)
      return parseGphotoConfig(await this.gp(['--list-all-config'], 30000))
    })
  }

  /** Chạy một việc cần cổng USB: dừng live view, làm, rồi bật lại. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.busy.then(async () => {
      const resume = this.onFrame
      await this.stopProc()
      try {
        await sleep(this.settleMs)
        await this.freeUsb()
        return await fn()
      } finally {
        if (resume) void this.startLiveView(resume)
      }
    })
    this.busy = job.catch(() => undefined)
    return job
  }

  capture(): Promise<Buffer> {
    // Xếp hàng để hai lần chụp không chạy chồng lên nhau.
    const job = this.busy.then(() => this.doCapture())
    this.busy = job.catch(() => undefined)
    return job
  }

  private async doCapture(): Promise<Buffer> {
    const resume = this.onFrame
    await this.stopProc()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ronbooth-gphoto-'))
    try {
      const args = ['--capture-image-and-download', '--force-overwrite', '--filename', path.join(dir, 'shot.%C')]
      // Sau khi dừng live view, máy cần một nhịp để thoát chế độ xem trước; macOS cũng có thể
      // giành lại cổng USB. Nên chờ ngắn rồi thử tối đa 3 lần.
      let lastErr: Error | null = null
      for (let attempt = 0; attempt < 3; attempt++) {
        await sleep(attempt === 0 ? this.settleMs : this.settleMs * 2)
        await this.freeUsb()
        try {
          await this.gp(args, 45000)
          lastErr = null
          break
        } catch (e) {
          // Một số máy (vd. Lumix S1II) đã gửi ảnh về nhưng từ chối xoá ảnh trên thẻ, làm gphoto2
          // trả mã lỗi. Có ảnh JPEG trong thư mục là coi như chụp thành công.
          if (jpegsIn(dir).length > 0) {
            lastErr = null
            break
          }
          lastErr = e as Error
          console.warn(`[gphoto2] chụp lần ${attempt + 1} lỗi:`, lastErr.message)
        }
      }
      if (lastErr) throw lastErr
      const files = jpegsIn(dir)
      if (files.length === 0) throw new Error('Máy ảnh không trả về ảnh JPEG (đặt chất lượng ảnh là JPEG hoặc RAW+JPEG)')
      return fs.readFileSync(path.join(dir, files[0]))
    } finally {
      fs.rm(dir, { recursive: true, force: true }, () => undefined)
      if (resume) void this.startLiveView(resume)
    }
  }
}

const jpegsIn = (dir: string): string[] => fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f))

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function run(cmd: string, args: string[], timeout = 30000): Promise<string> {
  return new Promise((resolve, reject) =>
    // LANG=C: thông báo lỗi tiếng Anh, ổn định để nhận diện.
    execFile(cmd, args, { timeout, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, LANG: 'C', LC_ALL: 'C' } }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout)
      // gphoto2 có lúc in lỗi ra stdout thay vì stderr: gộp cả hai để biết nguyên nhân.
      const detail = [stderr, stdout].map((x) => String(x ?? '').trim()).filter(Boolean).join(' | ')
      const enoent = (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'ENOENT ' : ''
      reject(new Error(enoent + (detail || err.message)))
    })
  )
}

/** Đổi lỗi thường gặp của gphoto2 sang lời dễ hiểu. */
export function friendlyError(msg: string): string {
  if (/Could not claim the USB device/i.test(msg))
    return 'Cổng USB của máy ảnh đang bị phần mềm khác giữ (Photos, Image Capture, EOS Utility, Evoto, LUMIX Tether, Lightroom). Hãy tắt chúng rồi thử lại'
  if (/Could not find the requested device|No camera found/i.test(msg)) return 'Không thấy máy ảnh. Kiểm tra cáp USB và bật máy'
  if (/focus/i.test(msg)) return 'Máy ảnh không lấy nét được. Kiểm tra ánh sáng hoặc chuyển sang lấy nét tay'
  return msg.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ')
}
