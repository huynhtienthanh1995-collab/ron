// Máy chủ tài khoản RonBooth: đăng ký bằng email (mã 6 số), dùng thử, cấp key ký số, trang quản lý.
// Không cần cơ sở dữ liệu: mọi thứ lưu trong một file JSON trong thư mục dữ liệu.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { adminPage } from './admin-page.mjs'

const DAY = 86400000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

class Db {
  constructor(file) {
    this.file = file
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      this.data = { customers: {}, codes: {} }
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 2))
    fs.renameSync(this.file + '.tmp', this.file)
  }
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const norm = (e) => String(e ?? '').trim().toLowerCase()

/**
 * opts: dataDir, privateKeyPem, adminPassword, trialDays, sendMail(to, subject, text), now()
 */
export function createApp(opts) {
  const now = opts.now ?? (() => Date.now())
  const trialDays = opts.trialDays ?? 7
  const db = new Db(path.join(opts.dataDir, 'db.json'))

  function signKey(payload) {
    const body = Buffer.from(JSON.stringify(payload))
    return `RB1.${body.toString('base64url')}.${crypto.sign(null, body, opts.privateKeyPem).toString('base64url')}`
  }

  /** Key cho một máy của khách: theo hạn bản quyền nếu đã mua, không thì theo hạn dùng thử. */
  function keyFor(c, machine) {
    const licensed = c.licenseEnd !== undefined && c.licenseEnd !== null
    const payload = { n: c.name || c.email, m: machine, e: licensed ? c.licenseEnd : c.trialEnd, i: now(), a: c.email }
    if (!licensed) payload.t = 1
    return signKey(payload)
  }

  function account(c) {
    return { email: c.email, name: c.name, trialEnd: c.trialEnd, licenseEnd: c.licenseEnd ?? null }
  }

  const api = {
    async 'POST /api/auth/request'(b) {
      const email = norm(b.email)
      if (!EMAIL_RE.test(email)) return [400, { error: 'Email không hợp lệ.' }]
      const old = db.data.codes[email]
      if (old && now() - old.sentAt < 60000) return [429, { error: 'Vừa gửi mã, đợi 1 phút rồi thử lại.' }]
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
      db.data.codes[email] = { hash: sha(code), sentAt: now(), exp: now() + 15 * 60000, tries: 0 }
      db.save()
      await opts.sendMail(email, `Mã đăng nhập RonBooth: ${code}`, `Mã đăng nhập RonBooth của bạn là: ${code}\n\nMã có hiệu lực trong 15 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`)
      return [200, { ok: true }]
    },

    async 'POST /api/auth/verify'(b) {
      const email = norm(b.email)
      const machine = String(b.machineCode ?? '').trim().toUpperCase()
      if (!machine) return [400, { error: 'Thiếu mã máy.' }]
      const rec = db.data.codes[email]
      if (!rec || rec.exp < now()) return [400, { error: 'Mã đã hết hạn, bấm gửi lại mã.' }]
      if (rec.tries >= 5) return [400, { error: 'Nhập sai quá nhiều lần, bấm gửi lại mã.' }]
      if (rec.hash !== sha(String(b.code ?? '').trim())) {
        rec.tries++
        db.save()
        return [400, { error: 'Mã không đúng.' }]
      }
      delete db.data.codes[email]
      let c = db.data.customers[email]
      if (!c) {
        // Mỗi email chỉ được dùng thử một lần, tính từ lần đăng ký đầu.
        c = db.data.customers[email] = { email, createdAt: now(), trialEnd: now() + trialDays * DAY, maxMachines: 1, machines: {} }
      }
      if (b.name) c.name = String(b.name).trim().slice(0, 100)
      if (b.phone) c.phone = String(b.phone).trim().slice(0, 30)
      if (c.disabled) {
        db.save()
        return [403, { error: 'Tài khoản đã bị khoá. Liên hệ RonBooth.' }]
      }
      if (!c.machines[machine] && Object.keys(c.machines).length >= (c.maxMachines ?? 1)) {
        db.save()
        return [403, { error: 'Tài khoản này đang dùng trên máy khác. Liên hệ RonBooth để thêm máy.' }]
      }
      const token = crypto.randomBytes(24).toString('base64url')
      c.machines[machine] = { tokenHash: sha(token), addedAt: c.machines[machine]?.addedAt ?? now(), lastSeen: now() }
      db.save()
      return [200, { token, key: keyFor(c, machine), account: account(c) }]
    },

    /** App gọi định kỳ để lấy key mới (khi bạn gia hạn hoặc khoá tài khoản). */
    async 'POST /api/license/refresh'(b) {
      const c = db.data.customers[norm(b.email)]
      const machine = String(b.machineCode ?? '').trim().toUpperCase()
      const m = c?.machines[machine]
      if (!m || m.tokenHash !== sha(String(b.token ?? ''))) return [401, { error: 'Phiên đăng nhập không hợp lệ, đăng nhập lại.' }]
      if (c.disabled) return [403, { error: 'Tài khoản đã bị khoá. Liên hệ RonBooth.' }]
      m.lastSeen = now()
      db.save()
      return [200, { key: keyFor(c, machine), account: account(c) }]
    },

    async 'GET /api/admin/customers'() {
      const list = Object.values(db.data.customers).map((c) => ({
        ...c,
        machines: Object.entries(c.machines).map(([code, m]) => ({ code, addedAt: m.addedAt, lastSeen: m.lastSeen }))
      }))
      list.sort((a, b) => b.createdAt - a.createdAt)
      return [200, { customers: list, now: now() }]
    },

    /** b: email, và một trong: licenseDays (số ngày từ hôm nay hoặc từ hạn cũ), permanent, revoke, disabled, maxMachines, removeMachine, note */
    async 'POST /api/admin/update'(b) {
      const c = db.data.customers[norm(b.email)]
      if (!c) return [404, { error: 'Không có khách này.' }]
      if (b.licenseDays) {
        const from = c.licenseEnd && c.licenseEnd > now() ? c.licenseEnd : now()
        c.licenseEnd = from + Number(b.licenseDays) * DAY
      }
      if (b.permanent) c.licenseEnd = 0
      if (b.revoke) delete c.licenseEnd
      if (b.trialDays) c.trialEnd = Math.max(c.trialEnd, now()) + Number(b.trialDays) * DAY
      if (typeof b.disabled === 'boolean') c.disabled = b.disabled
      if (b.maxMachines) c.maxMachines = Math.max(1, Number(b.maxMachines))
      if (b.removeMachine) delete c.machines[b.removeMachine]
      if (typeof b.note === 'string') c.note = b.note.slice(0, 500)
      db.save()
      return [200, { ok: true }]
    }
  }

  const checkAdmin = (req) => {
    const h = req.headers.authorization ?? ''
    const given = Buffer.from(h.replace(/^Bearer /, ''))
    const want = Buffer.from(opts.adminPassword ?? '')
    return want.length > 0 && given.length === want.length && crypto.timingSafeEqual(given, want)
  }

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://x')
    const send = (status, obj) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(obj))
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/admin')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(adminPage())
    }
    if (req.method === 'GET' && url.pathname === '/api/health') return send(200, { ok: true })
    const fn = api[`${req.method} ${url.pathname}`]
    if (!fn) return send(404, { error: 'Không tìm thấy.' })
    if (url.pathname.startsWith('/api/admin/') && !checkAdmin(req)) return send(401, { error: 'Sai mật khẩu quản lý.' })
    let body = {}
    if (req.method === 'POST') {
      let raw = ''
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 10000) return send(413, { error: 'Quá lớn.' })
      }
      try {
        body = JSON.parse(raw || '{}')
      } catch {
        return send(400, { error: 'JSON sai.' })
      }
    }
    try {
      const [status, out] = await fn(body)
      send(status, out)
    } catch (e) {
      console.error(e)
      send(500, { error: 'Lỗi máy chủ: ' + (e?.message ?? e) })
    }
  }
}

export function listen(handler, port) {
  const srv = http.createServer((req, res) => void handler(req, res))
  return new Promise((resolve) => srv.listen(port, () => resolve(srv)))
}
