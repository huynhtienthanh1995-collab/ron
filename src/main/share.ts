import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { SessionRecord, ShareInfo } from '@shared/types'

/** Chọn địa chỉ IPv4 trong mạng LAN (ưu tiên 192.168.x.x) để khách quét QR. */
export function pickLanIp(ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string | null {
  const ips: string[] = []
  for (const list of Object.values(ifaces)) {
    for (const i of list ?? []) {
      if (i.family === 'IPv4' && !i.internal) ips.push(i.address)
    }
  }
  return ips.find((ip) => ip.startsWith('192.168.')) ?? ips.find((ip) => ip.startsWith('10.')) ?? ips[0] ?? null
}

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Trang tải ảnh cho khách: gọn, chạy tốt trên điện thoại, không cần internet. */
export function sessionPage(rec: SessionRecord, title: string): string {
  const files = [path.basename(rec.compositeFile), ...rec.photoFiles.map((f) => path.basename(f))]
  const items = files
    .map(
      (f, i) => `<figure><img src="/f/${rec.id}/${encodeURIComponent(f)}" loading="lazy" alt="">
<a class="btn" href="/f/${rec.id}/${encodeURIComponent(f)}?dl=1" download="${esc(`${rec.id}-${f}`)}">${i === 0 ? 'Tải ảnh in' : `Tải ảnh ${i}`}</a></figure>`
    )
    .join('\n')
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#111;color:#fff;text-align:center}
h1{font-size:20px;margin:20px 12px 4px}p{color:#aaa;font-size:14px;margin:0 12px 16px}
figure{margin:0 12px 24px}img{max-width:100%;border-radius:8px;display:block;margin:0 auto 10px}
.btn{display:inline-block;background:#fff;color:#111;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600}
</style></head><body><h1>${esc(title)}</h1><p>Nhấn giữ ảnh hoặc bấm nút để lưu về máy</p>${items}</body></html>`
}

export class ShareServer {
  private server: http.Server | null = null
  private port = 0

  constructor(
    private findSession: (id: string) => SessionRecord | null,
    private titleFor: (rec: SessionRecord) => string
  ) {}

  async start(port: number): Promise<void> {
    await this.stop()
    const server = http.createServer((req, res) => this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '0.0.0.0', () => resolve())
    })
    this.server = server
    this.port = port
  }

  async stop(): Promise<void> {
    if (!this.server) return
    await new Promise<void>((r) => this.server!.close(() => r()))
    this.server = null
  }

  info(wifiName?: string, wifiPassword?: string): ShareInfo {
    const ip = pickLanIp()
    if (!this.server || !ip) return { running: !!this.server, wifiName, wifiPassword }
    return { running: true, ip, port: this.port, url: `http://${ip}:${this.port}`, wifiName, wifiPassword }
  }

  urlFor(sessionId: string): string | null {
    const i = this.info()
    return i.url ? `${i.url}/s/${sessionId}` : null
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://x')
    const parts = url.pathname.split('/').filter(Boolean)
    if (req.method !== 'GET') return this.send(res, 405, 'Method not allowed')

    if (parts[0] === 's' && parts.length === 2 && ID_RE.test(parts[1])) {
      const rec = this.findSession(parts[1])
      if (!rec) return this.send(res, 404, 'Không tìm thấy ảnh')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return void res.end(sessionPage(rec, this.titleFor(rec)))
    }

    if (parts[0] === 'f' && parts.length === 3 && ID_RE.test(parts[1])) {
      const rec = this.findSession(parts[1])
      const name = decodeURIComponent(parts[2])
      // Chỉ phục vụ đúng các file thuộc lượt chụp, không cho đọc file khác.
      const file = rec ? [rec.compositeFile, ...rec.photoFiles].find((f) => path.basename(f) === name) : undefined
      if (!file || !fs.existsSync(file)) return this.send(res, 404, 'Không tìm thấy ảnh')
      const headers: Record<string, string> = { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' }
      if (url.searchParams.has('dl')) headers['Content-Disposition'] = `attachment; filename="${rec!.id}-${name}"`
      res.writeHead(200, headers)
      return void fs.createReadStream(file).pipe(res)
    }

    if (parts.length === 0) return this.send(res, 200, 'RonBooth')
    return this.send(res, 404, 'Not found')
  }

  private send(res: http.ServerResponse, code: number, text: string): void {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(text)
  }
}
