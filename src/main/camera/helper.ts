import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import readline from 'node:readline'
import { describeProps, type CameraProp, type CameraPropKey, type RawProp } from '@shared/camera-props'
import type { CameraDriverKind, CameraStatus } from '@shared/types'
import type { CameraDriver } from './types'

/**
 * Driver nói chuyện với một chương trình phụ (helper) qua stdin/stdout, mỗi dòng một JSON.
 * Dùng cho Canon (EDSDK), Sony (Camera Remote SDK) và Lumix (driver có sẵn của Windows), sau này thêm được Nikon/Fuji.
 *
 * Giao thức (xem native/README.md):
 *   -> {"id":1,"cmd":"connect"}       <- {"id":1,"ok":true,"model":"ILCE-7M4"}
 *   -> {"id":2,"cmd":"liveview"}      <- {"id":2,"ok":true,"jpeg":"<base64>"}
 *   -> {"id":3,"cmd":"capture"}       <- {"id":3,"ok":true,"path":"C:\\...\\DSC0001.JPG"}
 *   -> {"id":4,"cmd":"disconnect"}    <- {"id":4,"ok":true}
 * Lỗi: {"id":n,"ok":false,"error":"..."}
 */
export class HelperDriver implements CameraDriver {
  private proc: ChildProcessWithoutNullStreams | null = null
  private nextId = 1
  private pending = new Map<number, { resolve: (v: HelperReply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>()
  private st: CameraStatus
  private liveTimer: NodeJS.Timeout | null = null
  private liveBusy = false

  constructor(
    readonly kind: CameraDriverKind,
    private exePath: string,
    private args: string[] = [],
    private liveFps = 15
  ) {
    this.st = { driver: kind, connected: false }
  }

  status(): CameraStatus {
    return { ...this.st }
  }

  private ensureProc(): ChildProcessWithoutNullStreams {
    if (this.proc) return this.proc
    if (!fs.existsSync(this.exePath)) {
      throw new Error(`Không tìm thấy chương trình điều khiển máy ảnh: ${this.exePath}`)
    }
    const proc = spawn(this.exePath, this.args, { stdio: 'pipe', windowsHide: true })
    const rl = readline.createInterface({ input: proc.stdout })
    rl.on('line', (line) => this.onLine(line))
    proc.stderr.on('data', (d) => console.warn(`[${this.kind}-helper]`, String(d).trim()))
    proc.on('exit', (code) => {
      this.proc = null
      this.st = { driver: this.kind, connected: false, message: `Helper đã thoát (mã ${code})` }
      for (const p of this.pending.values()) {
        clearTimeout(p.timer)
        p.reject(new Error('Helper máy ảnh đã dừng'))
      }
      this.pending.clear()
    })
    this.proc = proc
    return proc
  }

  private onLine(line: string): void {
    let msg: HelperReply
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    const p = this.pending.get(msg.id)
    if (!p) return
    this.pending.delete(msg.id)
    clearTimeout(p.timer)
    if (msg.ok) p.resolve(msg)
    else p.reject(new Error(msg.error || 'Lỗi máy ảnh'))
  }

  private call(cmd: string, timeoutMs = 10000, extra: Record<string, string | number> = {}): Promise<HelperReply> {
    const proc = this.ensureProc()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Máy ảnh không phản hồi lệnh "${cmd}"`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      proc.stdin.write(JSON.stringify({ id, cmd, ...extra }) + '\n')
    })
  }

  async connect(): Promise<CameraStatus> {
    try {
      const r = await this.call('connect', 30000)
      this.st = { driver: this.kind, connected: true, model: r.model }
    } catch (e) {
      this.st = { driver: this.kind, connected: false, message: (e as Error).message }
    }
    return this.status()
  }

  async disconnect(): Promise<void> {
    await this.stopLiveView()
    if (this.proc) {
      await this.call('disconnect', 5000).catch(() => undefined)
      this.proc.kill()
      this.proc = null
    }
    this.st = { driver: this.kind, connected: false }
  }

  async startLiveView(onFrame: (jpeg: Buffer) => void): Promise<void> {
    await this.stopLiveView()
    this.liveTimer = setInterval(async () => {
      if (this.liveBusy) return
      this.liveBusy = true
      try {
        const r = await this.call('liveview', 3000)
        if (r.jpeg) onFrame(Buffer.from(r.jpeg, 'base64'))
      } catch {
        // bỏ qua khung lỗi, thử lại ở nhịp sau
      } finally {
        this.liveBusy = false
      }
    }, Math.round(1000 / this.liveFps))
  }

  async stopLiveView(): Promise<void> {
    if (this.liveTimer) clearInterval(this.liveTimer)
    this.liveTimer = null
  }

  private brand(): 'canon' | 'sony' | 'lumix' {
    return this.kind === 'sony' || this.kind === 'lumix' ? this.kind : 'canon'
  }

  async props(): Promise<CameraProp[]> {
    if (!this.st.connected) await this.connect()
    const r = await this.call('props', 10000)
    return describeProps(this.brand(), r.props ?? [])
  }

  async setProp(key: CameraPropKey, value: string): Promise<CameraProp[]> {
    if (!/^-?\d+$/.test(value)) throw new Error('Giá trị không hợp lệ')
    const r = await this.call('set', 10000, { key, value: Number(value) })
    return describeProps(this.brand(), r.props ?? [])
  }

  async capture(): Promise<Buffer> {
    const r = await this.call('capture', 40000)
    if (r.jpeg) return Buffer.from(r.jpeg, 'base64')
    if (r.path) {
      const buf = await fs.promises.readFile(r.path)
      // Helper tải ảnh vào thư mục tạm; app đã lưu bản riêng nên xoá để không đầy ổ.
      if (r.temp) fs.promises.unlink(r.path).catch(() => undefined)
      return buf
    }
    throw new Error('Helper không trả về ảnh')
  }
}

interface HelperReply {
  id: number
  ok: boolean
  error?: string
  model?: string
  jpeg?: string
  path?: string
  temp?: boolean
  props?: RawProp[]
}
