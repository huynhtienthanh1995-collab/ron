import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { PhoneCamera } from './phone'

/** Địa chỉ trong mạng LAN; bỏ mạng riêng của GoPro vì điện thoại khách không vào đó. */
export function lanIps(ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string[] {
  const ips = Object.values(ifaces)
    .flatMap((l) => l ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address)
    .filter((ip) => !ip.startsWith('10.5.5.') && !/^172\.2\d\.1\d\d\./.test(ip))
  const rank = (ip: string): number => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2)
  return ips.sort((a, b) => rank(a) - rank(b))
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const page = (title: string, body: string): string => `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Roboto,sans-serif;background:#17110e;color:#fff;text-align:center;padding:20px 16px 40px}
h1{font-size:22px;margin:4px 0 6px}p{color:#cbbfb8;font-size:16px;line-height:1.5;margin:0 auto 18px;max-width:34em}
video{width:100%;max-width:380px;border-radius:14px;background:#000;display:block;margin:0 auto 18px}
.btn{display:block;width:100%;max-width:380px;margin:0 auto 12px;background:#f25500;color:#fff;border:0;padding:16px;border-radius:12px;font:600 18px inherit;font-family:inherit;text-decoration:none}
.btn.alt{background:#3a2d26}input{display:none}progress{width:100%;max-width:380px;height:14px;accent-color:#f25500}
</style></head><body>${body}</body></html>`

function resultPage(id: string, title: string): string {
  return page(title, `<h1>${esc(title)}</h1><video src="/v/${id}.mp4" controls autoplay muted loop playsinline></video>
<a class="btn" href="/v/${id}.mp4?tai=1" download="${id}.mp4">Tải video</a>
<p>Trên iPhone: bấm Tải video, mở file vừa tải, bấm nút Chia sẻ rồi chọn Lưu video.</p>`)
}

function phonePage(): string {
  return page('Gửi clip', `<h1>Gửi clip vào Ron360</h1><p>Quay bằng ứng dụng Camera của điện thoại, rồi chọn clip ở đây. Máy tính nhận xong sẽ tự dựng.</p>
<label class="btn">Chọn clip vừa quay<input id="f" type="file" accept="video/*"></label><p id="s"></p><progress id="p" max="1" value="0" hidden></progress>
<script>const f=document.getElementById('f'),s=document.getElementById('s'),p=document.getElementById('p');
f.onchange=()=>{const v=f.files[0];if(!v)return;f.value='';const x=new XMLHttpRequest();x.open('POST',location.pathname);
x.setRequestHeader('X-Name',encodeURIComponent(v.name));p.hidden=false;p.value=0;s.textContent='Đang gửi…';
x.upload.onprogress=e=>{if(e.lengthComputable){p.value=e.loaded/e.total;s.textContent='Đang gửi '+Math.round(100*e.loaded/e.total)+'%'}};
x.onload=()=>{p.hidden=true;s.textContent=x.status===200?'Đã gửi xong. Gửi tiếp clip khác được ngay.':x.responseText};
x.onerror=()=>{p.hidden=true;s.textContent='Mất kết nối. Kiểm tra điện thoại có chung Wi-Fi với máy tính không, rồi gửi lại.'};x.send(v)}</script>`)
}

async function small(req: http.IncomingMessage): Promise<Buffer | null> {
  const parts: Buffer[] = []
  let n = 0
  for await (const b of req) {
    n += (b as Buffer).length
    if (n > 400_000) return null
    parts.push(b as Buffer)
  }
  return Buffer.concat(parts)
}

const MAX_CLIP = 4 * 1024 ** 3

export interface ServerHooks {
  /** File thành phẩm và tên sự kiện của một clip, null nếu chưa có. */
  find(id: string): { file: string; title: string } | null
  onClip(file: string): void
  uploadDir: string
  phone: PhoneCamera
  /** Hình ngắm từ iPhone, để canh khung ngay trên máy tính. */
  onPreview(jpeg: Buffer): void
  /** Clip từ app iPhone sang khi không còn ai đợi. */
  onLateClip(id: string, file: string): void
}

export class LanServer {
  private server: http.Server | null = null
  port = 0
  constructor(private hooks: ServerHooks, readonly token: string) {}

  async start(port: number): Promise<void> {
    for (let p = port; ; p++) {
      const s = http.createServer((q, r) => {
        this.handle(q, r).catch(() => {
          if (!r.headersSent) this.text(r, 500, 'Có lỗi, hãy thử lại.')
          else r.destroy()
        })
      })
      s.requestTimeout = 0
      try {
        await new Promise<void>((ok, bad) => {
          s.once('error', bad)
          s.listen(p, '0.0.0.0', () => ok())
        })
        this.server = s
        this.port = p
        return
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || p > port + 20) throw e
      }
    }
  }

  stop(): void {
    this.server?.close()
    this.server?.closeAllConnections()
  }

  private text(res: http.ServerResponse, code: number, t: string): void {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(t)
  }
  private html(res: http.ServerResponse, t: string): void {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(t)
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x')
    const [kind, name] = url.pathname.split('/').filter(Boolean)
    if (kind === 'gui' && name === this.token) {
      if (req.method === 'GET') return this.html(res, phonePage())
      if (req.method === 'POST') {
        const file = await this.receive(req, res, 'dien-thoai')
        if (file) this.hooks.onClip(file)
        return
      }
    }
    if (kind === 'may' && name === this.token) return this.phone(req, res, url)
    if (req.method !== 'GET' && req.method !== 'HEAD') return this.text(res, 405, 'Không hỗ trợ')
    const m = /^([\w-]{8,40})(\.mp4)?$/.exec(name ?? '')
    if (kind === 'v' && m) {
      const hit = this.hooks.find(m[1])
      if (!hit || !fs.existsSync(hit.file)) return this.text(res, 404, 'Không tìm thấy video')
      if (!m[2]) return this.html(res, resultPage(m[1], hit.title))
      return this.file(req, res, hit.file, url.searchParams.has('tai') ? `${m[1]}.mp4` : null)
    }
    this.text(res, 404, 'Ron360')
  }

  /** Safari chỉ phát video khi máy chủ trả từng đoạn theo Range. */
  private async file(req: http.IncomingMessage, res: http.ServerResponse, file: string, dl: string | null): Promise<void> {
    const size = fs.statSync(file).size
    const h: http.OutgoingHttpHeaders = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' }
    if (dl) h['Content-Disposition'] = `attachment; filename="${dl}"`
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    let [from, to] = [0, size - 1]
    let code = 200
    if (m && (m[1] || m[2])) {
      if (m[1]) {
        from = Number(m[1])
        if (m[2]) to = Math.min(to, Number(m[2]))
      } else from = Math.max(0, size - Number(m[2]))
      if (from > to) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` })
        return void res.end()
      }
      code = 206
      h['Content-Range'] = `bytes ${from}-${to}/${size}`
    }
    h['Content-Length'] = to - from + 1
    res.writeHead(code, h)
    if (req.method === 'HEAD') return void res.end()
    await pipeline(fs.createReadStream(file, { start: from, end: to }), res).catch(() => undefined)
  }

  /** Đường riêng cho app iPhone: chờ lệnh, báo đã quay, gửi hình ngắm và gửi clip. */
  private async phone(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const cam = this.hooks.phone
    const act = url.pathname.split('/').filter(Boolean)[2]
    const id = url.searchParams.get('id') ?? ''
    const num = (k: string): number | undefined => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) || 0 : undefined)
    if (req.method === 'GET' && act === 'cho') {
      const info = { name: (url.searchParams.get('ten') ?? 'iPhone').slice(0, 40), battery: num('pin'), fps: num('fps'), ready: url.searchParams.get('san') === '1' }
      const c = await cam.wait(info, res)
      if (res.destroyed) return
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      return void res.end(JSON.stringify(c))
    }
    if (req.method !== 'POST') return this.text(res, 405, 'Không hỗ trợ')
    if (act === 'hinh' || act === 'loi') {
      const body = await small(req)
      if (!body) return this.text(res, 413, 'Quá lớn')
      if (act === 'loi') cam.failed(id, body.toString())
      else if (body[0] === 0xff && body[1] === 0xd8) this.hooks.onPreview(body)
      return this.text(res, 200, 'OK')
    }
    if (!/^[\w-]{8,40}$/.test(id)) return this.text(res, 400, 'Thiếu mã clip')
    if (act === 'bat-dau') {
      cam.started(id)
      return this.text(res, 200, 'OK')
    }
    if (act === 'clip') {
      if (cam.has(id)) {
        req.resume()
        return this.text(res, 200, 'OK')
      }
      const file = await this.receive(req, res, 'iphone', (p) => cam.progress(id, p))
      if (!file) return
      if (cam.has(id)) return fs.rmSync(file, { force: true })
      if (!cam.arrived(id, file)) this.hooks.onLateClip(id, file)
      return
    }
    this.text(res, 404, 'Không có')
  }

  /** Nhận clip vào thư mục clip gốc. Trả về null khi clip hỏng (đã trả lời lỗi cho bên gửi). */
  private async receive(req: http.IncomingMessage, res: http.ServerResponse, from: string, onProgress?: (p: number) => void): Promise<string | null> {
    const size = Number(req.headers['content-length'] ?? 0)
    if (!size || size > MAX_CLIP) {
      this.text(res, 413, 'Clip quá lớn (tối đa 4 GB).')
      return null
    }
    let ext = '.mov'
    try {
      ext = path.extname(decodeURIComponent(String(req.headers['x-name'] ?? ''))).toLowerCase()
    } catch {
      /* tên lạ thì dùng đuôi mặc định */
    }
    if (!['.mov', '.mp4', '.m4v', '.webm', '.mkv', '.3gp'].includes(ext)) ext = '.mov'
    fs.mkdirSync(this.hooks.uploadDir, { recursive: true })
    const file = path.join(this.hooks.uploadDir, `${from}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}${ext}`)
    let got = 0
    if (onProgress) req.on('data', (b: Buffer) => onProgress((got += b.length) / size))
    try {
      await pipeline(req, fs.createWriteStream(file))
      if (fs.statSync(file).size !== size) throw new Error('thiếu')
    } catch {
      fs.rmSync(file, { force: true })
      if (!res.destroyed) this.text(res, 400, 'Clip gửi bị đứt, hãy gửi lại.')
      return null
    }
    this.text(res, 200, 'OK')
    return file
  }
}
