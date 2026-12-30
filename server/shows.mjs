// RonManager (/show): lịch show, phân công nhân sự, doanh thu và lợi nhuận. Tài khoản chính (admin) thấy hết; tài khoản nhân sự chỉ nhận lịch của mình, máy chủ không gửi số tiền.
// Dữ liệu nằm riêng trong so-show/so-show.json trên NAS, mỗi ngày có sửa thì giữ thêm một bản cũ.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { sendHtml } from './albums.mjs'
import { createLockout } from './remote.mjs'
import { showBook } from './show-book.mjs'
import { showsPage } from './shows-page.mjs'

const BACKUPS = 60
const DAY = 86400000
const SESSIONS_MAX = 20
/** Sai mật khẩu tính theo từng tên, thêm vào phần khoá theo địa chỉ mạng. */
const WRONG_MAX = 30
const WRONG_LOCK = 15 * 60000
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const random = () => crypto.randomBytes(24).toString('base64url')
/** Để điện thoại thêm trang vào màn hình chính như một app. */
const MANIFEST = { name: 'RonManager', short_name: 'RonManager', id: '/show', start_url: '/show', scope: '/show', display: 'standalone', lang: 'vi', background_color: '#131211', theme_color: '#131211', icons: [{ src: '/show/icon.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }] }
const ICON = Buffer.from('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', 'base64')

/** opts: dir, now(), readBody(), hashPw(), pwOk(), session(req) và ownerLogin(b, req) của trang ảnh. */
export function createShows({ dir, now, readBody, hashPw, pwOk, session, ownerLogin }) {
  const lockout = createLockout({ now })
  const wrong = new Map()
  // Tên không có thật cũng băm một lần, để thời gian trả lời không cho biết tên nào có.
  const nobody = hashPw(random())
  const crewOf = (data, name) => (Object.hasOwn(data.crew, name) ? data.crew[name] : null)
  function login(b, req) {
    const name = String(b.name ?? '').trim().toLowerCase().slice(0, 60)
    if (name === 'admin') {
      const [status, j] = ownerLogin(b, req)
      return [status, status === 200 ? { ...j, owner: true } : j]
    }
    const password = String(b.password ?? '').slice(0, 200)
    const w = wrong.get(name)
    if (w && now() - w.at >= WRONG_LOCK) wrong.delete(name)
    if (lockout.locked(req) || (wrong.get(name)?.n ?? 0) >= WRONG_MAX) return [429, { error: 'Nhập sai quá nhiều lần. Đợi 15 phút rồi thử lại.' }]
    const { data, save } = open()
    const a = crewOf(data, name)
    if (!pwOk(password, a?.pw ?? nobody) || !a) {
      lockout.fail(req)
      if (wrong.size > 1000) for (const [k, x] of wrong) if (now() - x.at >= WRONG_LOCK) wrong.delete(k)
      wrong.set(name, { n: (wrong.get(name)?.n ?? 0) + 1, at: now() })
      return [401, { error: 'Sai tên đăng nhập hoặc mật khẩu.' }]
    }
    lockout.ok(req)
    wrong.delete(name)
    const token = random()
    a.sessions = [...a.sessions.filter((s) => s.exp > now()), { h: sha(token), exp: now() + (b.keep === true ? 30 : 1) * DAY }].slice(-SESSIONS_MAX)
    a.lastLogin = now()
    save()
    return [200, { token, owner: false }]
  }
  function crewSession(req, data) {
    const token = /^Crew ([\w-]{20,100})$/.exec(req.headers.authorization ?? '')?.[1]
    const h = token && sha(token)
    return (h && Object.values(data.crew).find((a) => a.sessions.some((s) => s.h === h && s.exp > now()))) || null
  }
  const file = path.join(dir, 'so-show.json')
  let api = null
  function open() {
    if (api) return api
    // File hỏng thì báo lỗi, không mở sổ trống rồi ghi đè lên dữ liệu cũ.
    const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
    const save = () => {
      try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
        const day = new Date(now() + 7 * 3600000).toISOString().slice(0, 10)
        const copy = path.join(dir, `cu-${day}.json`)
        if (fs.existsSync(file) && !fs.existsSync(copy)) {
          fs.copyFileSync(file, copy)
          for (const f of fs.readdirSync(dir).filter((f) => /^cu-[\d-]+\.json$/.test(f)).sort().slice(0, -BACKUPS)) fs.rmSync(path.join(dir, f))
        }
        fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 })
        fs.renameSync(file + '.tmp', file)
      } catch (e) {
        api = null // Ghi không được: lần sau đọc lại từ ổ đĩa, để trang không hiện thứ chưa lưu.
        throw e
      }
    }
    return (api = { data, save, book: showBook({ data, now, newId: () => crypto.randomBytes(12).toString('base64url'), save, hashPw }) })
  }
  return {
    owns: (p) => ['/show', '/show/app.json', '/show/icon.png'].includes(p) || p.startsWith('/api/show/'),
    async handle(req, res, url, send) {
      res.setHeader('cache-control', 'no-store')
      if (url.pathname === '/show') return req.method === 'GET' ? sendHtml(res, 200, showsPage) : send(405, { error: 'Không dùng được.' })
      if (url.pathname === '/show/app.json' || url.pathname === '/show/icon.png') {
        const icon = url.pathname.endsWith('.png')
        res.writeHead(200, { 'content-type': icon ? 'image/png' : 'application/manifest+json', 'x-content-type-options': 'nosniff' })
        return res.end(icon ? ICON : JSON.stringify(MANIFEST))
      }
      const name = `${req.method} ${url.pathname.slice('/api/show/'.length)}`
      const crew = /^Crew /.test(req.headers.authorization ?? '')
      const who = crew ? null : session(req)
      if (name !== 'POST login' && !crew) {
        if (!who) return send(401, { error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại.' })
        if (!who.owner) return send(403, { error: 'Tài khoản này không mở được RonManager.' })
      }
      let body = {}
      if (req.method === 'POST') {
        const text = await readBody(req, who ? 4e6 : 2000)
        if (!text) return send(413, { error: 'Quá lớn.' })
        try {
          body = JSON.parse(text.toString('utf8') || '{}')
        } catch {
          body = null
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'JSON sai.' })
      }
      try {
        if (name === 'POST login') return send(...login(body, req))
        const { book, data, save } = open()
        if (crew) {
          // Nhân sự chỉ có hai việc: xem lịch của mình và đăng xuất. Mọi đường khác đều bị chặn.
          const a = crewSession(req, data)
          if (!a) return send(401, { error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại.' })
          if (name === 'GET all') return send(...book['POST mine']({ name: a.name }))
          if (name !== 'POST logout') return send(403, { error: 'Việc này chỉ tài khoản chính làm được.' })
          const h = sha(req.headers.authorization.slice(5))
          a.sessions = a.sessions.filter((s) => s.h !== h)
          save()
          return send(200, { ok: true })
        }
        return Object.hasOwn(book, name) ? send(...book[name](body)) : send(404, { error: 'Không tìm thấy.' })
      } catch (e) {
        console.error('[sổ show]', e?.message ?? e)
        return send(500, { error: 'NAS không đọc hoặc ghi được sổ show. Dữ liệu cũ vẫn còn trong thư mục data/so-show.' })
      }
    }
  }
}
