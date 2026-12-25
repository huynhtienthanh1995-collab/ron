import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { GIF_NAME, type SessionRecord, type ShareInfo } from '@shared/types'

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

/** GIF ghép từ khung thường xong sau vài giây; quá lâu thì coi như không có, trang của khách thôi chờ. */
const GIF_WAIT_MS = 2 * 60 * 1000

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Trang tải ảnh cho khách: gọn, chạy tốt trên điện thoại, không cần internet. */
export function sessionPage(rec: SessionRecord, title: string): string {
  const files = [path.basename(rec.compositeFile), ...rec.photoFiles.map((f) => path.basename(f))]
  const figure = (f: string, label: string): string => `<figure><img src="/f/${rec.id}/${encodeURIComponent(f)}" loading="lazy" alt="">
<a class="btn" href="/f/${rec.id}/${encodeURIComponent(f)}?dl=1" download="${esc(`${rec.id}-${f}`)}">${label}</a></figure>`
  const list = files.map((f, i) => figure(f, i === 0 ? (f.endsWith('.gif') ? 'Tải ảnh động' : 'Tải ảnh in') : `Tải ảnh ${i}`))
  const waiting = !rec.gifFile && !!rec.gifPending && Date.now() - rec.createdAt < GIF_WAIT_MS
  if (rec.gifFile) list.splice(1, 0, figure(path.basename(rec.gifFile), 'Tải ảnh động (GIF)'))
  else if (waiting) list.splice(1, 0, '<div id="gw"><p>Đang tạo ảnh động (GIF), chờ vài giây nhé…</p></div>')
  const items = list.join('\n')
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#111;color:#fff;text-align:center}
h1{font-size:20px;margin:20px 12px 4px}p{color:#aaa;font-size:14px;margin:0 12px 16px}
figure{margin:0 12px 24px}img{max-width:100%;border-radius:8px;display:block;margin:0 auto 10px}
.btn{display:inline-block;background:#fff;color:#111;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600;border:0;font-size:16px;font-family:inherit}
.zalo{background:#0068ff;color:#fff;margin:0 0 22px}#zt{display:none;color:#ddd;font-size:14px;margin:-10px 16px 22px;line-height:1.5}#zt a{color:#6aa8ff}
</style></head><body><h1>${esc(title)}</h1><p>Nhấn giữ ảnh hoặc bấm nút để lưu về máy</p>
<button class="btn zalo" id="zb">Gửi qua Zalo / chia sẻ</button><div id="zt">Nhấn giữ ảnh bên dưới, chọn <b>Lưu ảnh</b> (hoặc bấm nút Tải), rồi mở Zalo và gửi ảnh từ thư viện.<br><a href="zalo://">Mở Zalo</a></div>
${items}
<script>
document.getElementById('zb').onclick=async()=>{const u='/f/${rec.id}/${encodeURIComponent(files[0])}';
try{if(navigator.canShare){const b=await (await fetch(u)).blob();const f=new File([b],${JSON.stringify(`${rec.id}-${files[0]}`)},{type:b.type});
if(navigator.canShare({files:[f]})){await navigator.share({files:[f]});return}}}catch(e){if(e&&e.name==='AbortError')return}
document.getElementById('zt').style.display='block'};
${
  waiting
    ? `(async()=>{const w=document.getElementById('gw');for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,2000));
try{const r=await fetch('/f/${rec.id}/${GIF_NAME}',{cache:'no-store'});if(r.ok){w.innerHTML=${JSON.stringify(figure(GIF_NAME, 'Tải ảnh động (GIF)'))};return}}catch(e){}}w.remove()})();`
    : ''
}
</script></body></html>`
}

/**
 * Trang để khách gửi ảnh từ điện thoại lên RonBooth. Ảnh được thu nhỏ ngay trên điện thoại
 * (cạnh dài tối đa 2400 px, JPEG) rồi gửi từng ảnh một, nên mạng Wi‑Fi yếu vẫn chạy được
 * và ảnh HEIC của iPhone cũng thành JPEG.
 */
export function uploadPage(token: string, title: string): string {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#111;color:#fff;text-align:center;padding:24px 16px}
h1{font-size:20px;margin:0 0 6px}p{color:#aaa;font-size:15px;margin:0 0 20px}
label.btn{display:inline-block;background:#fff;color:#111;padding:14px 26px;border-radius:999px;font-weight:700;font-size:17px}
input{display:none}#st{margin-top:20px;font-size:16px;color:#fff}.thumbs{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:16px}
.thumbs img{width:90px;height:90px;object-fit:cover;border-radius:8px}
</style></head><body><h1>${esc(title)}</h1><p>Chọn ảnh trong điện thoại để in tại quầy chụp ảnh</p>
<label class="btn">Chọn ảnh<input id="f" type="file" accept="image/*" multiple></label>
<div id="st"></div><div class="thumbs" id="th"></div>
<script>
const st=document.getElementById('st'),th=document.getElementById('th');let sent=0;
function shrink(file){return new Promise((ok,bad)=>{const u=URL.createObjectURL(file),i=new Image();
i.onload=()=>{const k=Math.min(1,2400/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');
c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);
URL.revokeObjectURL(u);c.toBlob(b=>b?ok(b):bad(new Error('blob')),'image/jpeg',0.9)};i.onerror=()=>bad(new Error('Không đọc được ảnh'));i.src=u})}
document.getElementById('f').onchange=async e=>{const files=[...e.target.files];e.target.value='';
for(const f of files){st.textContent='Đang gửi ảnh…';try{const b=await shrink(f);
const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'image/jpeg'},body:b});
if(!r.ok)throw new Error(await r.text());sent++;const t=document.createElement('img');t.src=URL.createObjectURL(b);th.appendChild(t);
st.textContent='Đã gửi '+sent+' ảnh. Xem tiếp trên màn hình quầy chụp.'}catch(x){st.textContent='Gửi không được: '+x.message;break}}};
</script></body></html>`
}

const MAX_UPLOAD = 25 * 1024 * 1024
/** Hộp nhận ảnh tự đóng sau 15 phút nếu app quên đóng. */
const INBOX_TTL = 15 * 60 * 1000

export class ShareServer {
  private server: http.Server | null = null
  private port = 0
  private inbox: { token: string; title: string; expires: number; onPhoto: (jpeg: Buffer) => void } | null = null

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

  /**
   * Mở hộp nhận ảnh mới (đóng hộp cũ). Mỗi hộp có mã ngẫu nhiên riêng, nên mã QR của khách
   * trước không gửi nhầm ảnh vào lượt của khách sau.
   */
  openInbox(title: string, onPhoto: (jpeg: Buffer) => void): string | null {
    const i = this.info()
    if (!i.url) return null
    const token = crypto.randomBytes(9).toString('base64url')
    this.inbox = { token, title, expires: Date.now() + INBOX_TTL, onPhoto }
    return `${i.url}/u/${token}`
  }

  closeInbox(): void {
    this.inbox = null
  }

  private liveInbox(token: string): ShareServer['inbox'] {
    const b = this.inbox
    if (!b || b.token !== token) return null
    if (Date.now() > b.expires) {
      this.inbox = null
      return null
    }
    return b
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://x')
    const parts = url.pathname.split('/').filter(Boolean)

    if (parts[0] === 'u' && parts.length === 2 && ID_RE.test(parts[1])) return this.handleUpload(req, res, parts[1])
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
      const file = rec ? [rec.compositeFile, ...(rec.gifFile ? [rec.gifFile] : []), ...rec.photoFiles].find((f) => path.basename(f) === name) : undefined
      if (!file || !fs.existsSync(file)) return this.send(res, 404, 'Không tìm thấy ảnh')
      const type = name.endsWith('.gif') ? 'image/gif' : 'image/jpeg'
      const headers: Record<string, string> = { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' }
      if (url.searchParams.has('dl')) headers['Content-Disposition'] = `attachment; filename="${rec!.id}-${name}"`
      res.writeHead(200, headers)
      return void fs.createReadStream(file).pipe(res)
    }

    if (parts.length === 0) return this.send(res, 200, 'RonBooth')
    return this.send(res, 404, 'Not found')
  }

  private handleUpload(req: http.IncomingMessage, res: http.ServerResponse, token: string): void {
    const box = this.liveInbox(token)
    if (!box) return this.send(res, 410, 'Mã này đã hết hạn. Hãy quét lại mã trên màn hình quầy chụp.')
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      return void res.end(uploadPage(token, box.title))
    }
    if (req.method !== 'POST') return this.send(res, 405, 'Method not allowed')
    const chunks: Buffer[] = []
    let size = 0
    let tooBig = false
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_UPLOAD) {
        tooBig = true
        chunks.length = 0
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (tooBig) return this.send(res, 413, 'Ảnh quá lớn')
      const buf = Buffer.concat(chunks)
      // Chỉ nhận JPEG (trang gửi ảnh đã đổi mọi ảnh sang JPEG).
      if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return this.send(res, 415, 'Ảnh không hợp lệ')
      // Hộp có thể đã đóng trong lúc đang tải lên.
      if (this.inbox?.token !== token) return this.send(res, 410, 'Mã này đã hết hạn. Hãy quét lại mã trên màn hình quầy chụp.')
      box.onPhoto(buf)
      this.send(res, 200, 'OK')
    })
  }

  private send(res: http.ServerResponse, code: number, text: string): void {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(text)
  }
}
