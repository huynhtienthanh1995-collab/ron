import fs from 'node:fs'
import os from 'node:os'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'

interface MediaList {
  media?: { d: string; fs: { n: string; s?: string }[] }[]
}
export interface GoProStatus {
  busy: boolean
  encoding: boolean
  battery?: number
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Địa chỉ có thể có của GoPro: mạng Wi-Fi do máy phát ra, hoặc cáp USB (máy luôn là .51 trong dải 172.2x.1yz). */
export function goproAddresses(ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string[] {
  const usb: string[] = []
  let wifi = false
  for (const i of Object.values(ifaces).flatMap((l) => l ?? [])) {
    if (i.family !== 'IPv4' || i.internal) continue
    const m = /^(172\.2\d\.1\d\d)\.\d+$/.exec(i.address)
    if (m) usb.push(`${m[1]}.51:8080`)
    if (i.address.startsWith('10.5.5.')) wifi = true
  }
  return [...usb, ...(wifi ? ['10.5.5.9:8080'] : [])]
}

/** Điều khiển GoPro HERO9 trở lên theo Open GoPro HTTP API. */
export class GoPro {
  constructor(readonly address: string) {}

  private async get(path: string, timeout = 5000): Promise<Response> {
    const r = await fetch(`http://${this.address}${path}`, { signal: AbortSignal.timeout(timeout) })
    if (!r.ok) {
      await r.body?.cancel()
      throw new Error(`GoPro từ chối lệnh (${r.status})`)
    }
    return r
  }
  private async cmd(path: string): Promise<void> {
    await (await this.get(path)).arrayBuffer()
  }

  async status(timeout = 2500): Promise<GoProStatus> {
    const s = (await (await this.get('/gopro/camera/state', timeout)).json()) as { status?: Record<string, number> }
    const st = s.status ?? {}
    return { busy: !!st['8'], encoding: !!st['10'], battery: st['70'] }
  }

  keepAlive(): Promise<void> {
    return this.cmd('/gopro/camera/keep_alive')
  }

  async idle(ms = 15000): Promise<void> {
    const end = Date.now() + ms
    for (;;) {
      const s = await this.status()
      if (!s.busy && !s.encoding) return
      if (Date.now() > end) throw new Error('GoPro bận quá lâu, hãy kiểm tra máy quay.')
      await wait(250)
    }
  }

  /** Đặt chế độ quay 1080p, 120 hình/giây (100 khi máy đang để chống nháy 50 Hz). */
  async prepare(): Promise<void> {
    if (!this.address.startsWith('10.5.5.')) await this.cmd('/gopro/camera/control/wired_usb?p=1').catch(() => undefined)
    await this.idle()
    await this.cmd('/gopro/camera/presets/set_group?id=1000')
    await this.idle()
    await this.cmd('/gopro/camera/setting?setting=2&option=9')
    await this.idle()
    await this.cmd('/gopro/camera/setting?setting=3&option=1').catch(() => this.cmd('/gopro/camera/setting?setting=3&option=2'))
    await this.idle()
  }

  private async videos(): Promise<{ key: string; size: number }[]> {
    const l = (await (await this.get('/gopro/media/list', 10000)).json()) as MediaList
    return (l.media ?? []).flatMap((d) =>
      d.fs.filter((f) => /\.mp4$/i.test(f.n)).map((f) => ({ key: `${d.d}/${f.n}`, size: Number(f.s ?? 0) }))
    )
  }

  /** Quay đúng số giây rồi trả về file mới có trong thẻ nhớ. */
  async record(seconds: number, onStart: () => void): Promise<{ key: string; size: number }> {
    await this.idle()
    const before = new Set((await this.videos()).map((v) => v.key))
    await this.cmd('/gopro/camera/shutter/start')
    onStart()
    try {
      await wait(seconds * 1000)
    } finally {
      // Lệnh dừng mà rớt thì máy quay mãi, nên thử lại vài lần.
      for (let i = 0; ; i++) {
        try {
          await this.cmd('/gopro/camera/shutter/stop')
          break
        } catch (e) {
          if (i >= 4) throw e
          await wait(400)
        }
      }
    }
    await this.idle()
    for (let i = 0; i < 12; i++) {
      const fresh = (await this.videos()).filter((v) => !before.has(v.key))
      if (fresh.length) return fresh[fresh.length - 1]
      await wait(500)
    }
    throw new Error('GoPro đã quay nhưng không thấy file mới trong thẻ nhớ.')
  }

  async download(v: { key: string; size: number }, dest: string, onProgress: (p: number) => void): Promise<void> {
    const ctl = new AbortController()
    let idle = setTimeout(() => ctl.abort(), 15000)
    const r = await fetch(`http://${this.address}/videos/DCIM/${v.key}`, { signal: ctl.signal })
    if (!r.ok || !r.body) throw new Error(`Không tải được video từ GoPro (${r.status})`)
    const total = Number(r.headers.get('content-length')) || v.size
    let got = 0
    const count = new Transform({
      transform(chunk: Buffer, _e, cb) {
        got += chunk.length
        clearTimeout(idle)
        idle = setTimeout(() => ctl.abort(), 15000)
        if (total) onProgress(Math.min(1, got / total))
        cb(null, chunk)
      }
    })
    try {
      await pipeline(Readable.fromWeb(r.body as never), count, fs.createWriteStream(`${dest}.tai`))
      if (total && got !== total) throw new Error('Video tải về bị thiếu.')
      fs.renameSync(`${dest}.tai`, dest)
    } catch (e) {
      fs.rmSync(`${dest}.tai`, { force: true })
      throw ctl.signal.aborted ? new Error('Mất kết nối với GoPro khi đang tải video.') : e
    } finally {
      clearTimeout(idle)
    }
  }
}
