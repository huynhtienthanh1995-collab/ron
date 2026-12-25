// Công ty mua phần mềm: mỗi công ty có người quản trị đăng nhập riêng, chỉ thấy tài khoản booth của công ty mình.
// Tài khoản booth thuộc công ty nào do chủ phần mềm gắn (customers[email].org). Công ty không tự thêm tài khoản, máy, hạn hay dung lượng.
// Khác với dấu "Máy của công ty" (customers[email].company): dấu đó là máy của chính chủ phần mềm.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { folderName } from './guest-files.mjs'

const DAY = 86400000
const EMAIL_RE = /^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/
/** Phiên đăng nhập sống một ngày, đủ cho một sự kiện dài. */
const SESSION_MS = DAY
const SESSIONS_MAX = 10
/** Sai mật khẩu tính theo từng tài khoản, thêm vào phần khoá theo địa chỉ mạng, để đổi địa chỉ mạng cũng không dò được. */
const WRONG_MAX = 30
const WRONG_LOCK = 15 * 60000
const PASSWORD_MIN = 10
const LOG_FILE_MAX = 2e6
export const QUOTA_DEFAULT = 20

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const norm = (e) => String(e ?? '').trim().toLowerCase()
const str = (v, n) => String(v ?? '').trim().slice(0, n)
/** Mật khẩu tạm: bỏ các chữ dễ đọc nhầm. */
const tempPassword = () => Array.from({ length: 14 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[crypto.randomInt(31)]).join('')

/** opts: db, dir (nhật ký), now(), hashPw(), pwOk(), used(org) số byte ảnh đang lưu, trialDays, left(email, machines) khi tài khoản rời công ty, oldAlbums(email) số album đang có trên web. */
export function createCompanies({ db, dir, now, hashPw, pwOk, used, trialDays, left, oldAlbums }) {
  const orgs = (db.data.orgs ??= {})
  const customers = db.data.customers
  const byId = (id) => (typeof id === 'string' && Object.hasOwn(orgs, id) ? orgs[id] : null)
  const orgOf = (email) => (Object.hasOwn(customers, email) && customers[email].org ? byId(customers[email].org) : null)
  const accounts = (org) => Object.values(customers).filter((c) => c.org === org.id)
  const machineCodes = (org) => new Set(accounts(org).flatMap((c) => Object.keys(c.machines)))
  const findAdmin = (email) => {
    for (const org of Object.values(orgs)) if (Object.hasOwn(org.admins, email)) return { org, admin: org.admins[email] }
    return null
  }

  // ---- Nhật ký: mỗi công ty một file, công ty đó và chủ phần mềm xem được ----
  const logFile = (id) => path.join(dir, `${id}.jsonl`)
  function log(org, by, what) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      const f = logFile(org.id)
      if (fs.existsSync(f) && fs.statSync(f).size > LOG_FILE_MAX) fs.renameSync(f, f + '.1')
      fs.appendFileSync(f, JSON.stringify({ at: now(), by, what }) + '\n')
    } catch (e) {
      console.error('[nhật ký]', e?.message ?? e)
    }
  }
  function readLog(org, n = 200) {
    const lines = [logFile(org.id) + '.1', logFile(org.id)].flatMap((f) => {
      try {
        return fs.readFileSync(f, 'utf8').split('\n')
      } catch {
        return []
      }
    })
    return lines
      .filter(Boolean)
      .slice(-n)
      .reverse()
      .flatMap((l) => {
        try {
          return [JSON.parse(l)]
        } catch {
          return []
        }
      })
  }

  /** Quyền của một người đang đăng nhập. Sau này thêm cấp nhân viên thì lọc theo từng máy trong sees(). */
  function scopeOf(org, email, admin) {
    return {
      org,
      email,
      must: admin.must === true,
      ownsEmail: (e) => admin.role === 'admin' && typeof e === 'string' && Object.hasOwn(customers, e) && customers[e].org === org.id,
      /** Việc cũ của tài khoản, trước khi vào công ty, thì không cho thấy, trừ khi chủ phần mềm đã chọn cho xem. */
      since(e, t) {
        return this.ownsEmail(e) && t >= (customers[e].orgSince ?? 0)
      },
      /** Album sự kiện: tính theo tài khoản, nên máy đã gỡ thì album của máy đó vẫn thấy. */
      seesAlbum(a) {
        return this.since(a.email, a.createdAt)
      },
      sees(e, machine) {
        return this.ownsEmail(e) && typeof machine === 'string' && Object.hasOwn(customers[e].machines, machine)
      }
    }
  }

  const wrong = new Map()
  // Email không có tài khoản cũng băm một lần, để thời gian trả lời không cho biết email nào có.
  const nobody = hashPw(crypto.randomBytes(16).toString('hex'))
  function open(email, admin) {
    const token = crypto.randomBytes(32).toString('base64url')
    admin.sessions = [...(admin.sessions ?? []).filter((s) => s.exp > now()), { h: sha(token), exp: now() + SESSION_MS }].slice(-SESSIONS_MAX)
    return token
  }

  const view = (org) => ({
    id: org.id,
    name: org.name,
    disabled: org.disabled === true,
    licenseEnd: org.licenseEnd ?? null,
    maxMachines: org.maxMachines,
    quotaGb: org.quotaGb,
    used: used(org),
    machines: machineCodes(org).size,
    createdAt: org.createdAt,
    accounts: accounts(org).map((c) => ({ email: c.email, name: c.name ?? '', trialEnd: c.trialEnd, disabled: c.disabled === true, machines: Object.entries(c.machines).map(([code, m]) => ({ code, lastSeen: m.lastSeen })) })),
    admins: Object.entries(org.admins).map(([email, a]) => ({ email, lastLogin: a.lastLogin ?? 0, must: a.must === true }))
  })

  /** Số nguyên trong khoảng, hoặc null. */
  const whole = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null)

  function addAdmin(org, raw) {
    const email = norm(raw)
    if (!EMAIL_RE.test(email) || email.length > 200) return { error: 'Email quản trị không hợp lệ.' }
    if (findAdmin(email)) return { error: 'Email này đã là quản trị của một công ty.' }
    const password = tempPassword()
    org.admins[email] = { role: 'admin', pw: hashPw(password), must: true, createdAt: now(), sessions: [] }
    return { email, password }
  }

  function addAccount(org, raw, withOld) {
    const email = norm(raw)
    if (!EMAIL_RE.test(email) || email.length > 200) return 'Email booth không hợp lệ.'
    const c = Object.hasOwn(customers, email) ? customers[email] : null
    if (c?.org === org.id) return 'Tài khoản này đã thuộc công ty.'
    if (c?.org) return 'Tài khoản này đang thuộc công ty khác.'
    // Ảnh, album cũ đi theo tài khoản, nên chuyển sang công ty khác là lộ ảnh của công ty trước.
    if (c?.lastOrg && c.lastOrg !== org.id) return 'Tài khoản này từng thuộc công ty khác nên còn ảnh của họ. Hãy dùng email mới.'
    if (c?.company || Object.values(c?.machines ?? {}).some((m) => m.manager)) return 'Đây là máy của công ty bạn hoặc máy chính. Bỏ dấu đó ở mục Khách trước.'
    const size = new Set([...machineCodes(org), ...Object.keys(c?.machines ?? {})]).size
    if (size > org.maxMachines) return `Công ty chỉ được ${org.maxMachines} máy, thêm tài khoản này là ${size} máy. Tăng số máy trước.`
    if (c) Object.assign(c, { org: org.id, orgSince: withOld ? 0 : now() })
    else customers[email] = { email, createdAt: now(), trialEnd: now() + trialDays * DAY, maxMachines: 1, machines: {}, org: org.id }
    return ''
  }

  return {
    orgOf,
    byId,
    log,
    readLog,
    view,
    emails: (org) => accounts(org).map((c) => c.email),
    list: () => Object.values(orgs).map(view).sort((a, b) => b.createdAt - a.createdAt),
    full: (org) => used(org) >= org.quotaGb * 1e9,

    /** Hạn bản quyền thực tế: công ty đã đặt hạn thì theo công ty, chưa đặt thì theo tài khoản. */
    licenseEnd(c) {
      const org = c.org ? byId(c.org) : null
      return org?.licenseEnd ?? c.licenseEnd ?? null
    },
    locked: (c) => c.disabled === true || Boolean(c.org && byId(c.org)?.disabled),
    /** Máy mới có còn chỗ không. */
    fits(c, machine) {
      const org = c.org ? byId(c.org) : null
      if (!org) return Boolean(c.machines[machine]) || Object.keys(c.machines).length < (c.maxMachines ?? 1)
      const codes = machineCodes(org)
      return codes.has(machine) || codes.size < org.maxMachines
    },

    // ---- Đăng nhập ----
    /** Mã phiên từ header "Authorization: Company <mã>"; null nếu hết hạn hoặc công ty bị khoá. */
    session(token) {
      const h = sha(String(token))
      for (const org of Object.values(orgs)) {
        if (org.disabled) continue
        for (const [email, a] of Object.entries(org.admins)) if (a.sessions?.some((s) => s.h === h && s.exp > now())) return scopeOf(org, email, a)
      }
      return null
    },
    login(rawEmail, password) {
      const email = norm(rawEmail).slice(0, 200)
      const found = findAdmin(email)
      const w = wrong.get(email)
      if (w && now() - w.at >= WRONG_LOCK) wrong.delete(email)
      else if (w?.n >= WRONG_MAX) return [429, { error: 'Nhập sai mật khẩu quá nhiều lần. Đợi 15 phút rồi thử lại.' }]
      const ok = pwOk(String(password ?? '').slice(0, 200), found?.admin.pw ?? nobody)
      if (!found || !ok) {
        // Đếm cả email không có tài khoản, để lúc bị khoá cũng không lộ email nào có thật.
        if (wrong.size > 1000) for (const [k, x] of wrong) if (now() - x.at >= WRONG_LOCK) wrong.delete(k)
        wrong.set(email, { n: (wrong.get(email)?.n ?? 0) + 1, at: now() })
        if (found) log(found.org, email, 'Đăng nhập sai mật khẩu')
        return [401, { error: 'Sai email hoặc mật khẩu.' }]
      }
      wrong.delete(email)
      if (found.org.disabled) return [403, { error: 'Công ty đang bị khoá. Liên hệ RonBooth.' }]
      const token = open(email, found.admin)
      found.admin.lastLogin = now()
      db.save()
      log(found.org, email, 'Đăng nhập')
      return [200, { token, must: found.admin.must === true }]
    },
    logout(scope, token) {
      const a = scope.org.admins[scope.email]
      a.sessions = a.sessions.filter((s) => s.h !== sha(String(token)))
      db.save()
      return [200, { ok: true }]
    },
    /** Đổi mật khẩu: thoát mọi phiên khác, trả về phiên mới. */
    password(scope, old, next) {
      const a = scope.org.admins[scope.email]
      if (!pwOk(String(old ?? '').slice(0, 200), a.pw)) return [403, { error: 'Mật khẩu hiện tại không đúng.' }]
      const p = String(next ?? '')
      if (p.length < PASSWORD_MIN || p.length > 200) return [400, { error: `Mật khẩu mới cần ít nhất ${PASSWORD_MIN} ký tự.` }]
      if (p === String(old)) return [400, { error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' }]
      a.pw = hashPw(p)
      delete a.must
      a.sessions = []
      const token = open(scope.email, a)
      db.save()
      log(scope.org, scope.email, 'Đổi mật khẩu')
      return [200, { token }]
    },

    // ---- Chủ phần mềm ----
    create(b) {
      const name = str(b.name, 100)
      const maxMachines = whole(b.maxMachines ?? 1, 1, 1000)
      const quotaGb = whole(b.quotaGb ?? QUOTA_DEFAULT, 0, 100000)
      if (!name) return [400, { error: 'Nhập tên công ty.' }]
      if (maxMachines === null || quotaGb === null) return [400, { error: 'Số máy hoặc dung lượng không hợp lệ.' }]
      if (Object.values(orgs).some((o) => o.name.toLowerCase() === name.toLowerCase())) return [409, { error: 'Đã có công ty tên này.' }]
      const id = crypto.randomBytes(6).toString('hex')
      const org = { id, name, folder: `${folderName(name)} ${id.slice(0, 4)}`, createdAt: now(), maxMachines, quotaGb, admins: {} }
      const a = addAdmin(org, b.adminEmail)
      if (a.error) return [400, { error: a.error }]
      orgs[id] = org
      db.save()
      log(org, 'owner', `Tạo công ty, quản trị ${a.email}`)
      return [200, { id, email: a.email, password: a.password }]
    },
    /** b: id, và một trong: name, licenseDays, permanent, revoke, disabled, maxMachines, quotaGb, addAccount (kèm withOld: cho xem cả album cũ), removeAccount */
    update(b) {
      const org = byId(b.id)
      if (!org) return [404, { error: 'Không có công ty này.' }]
      const done = (what) => {
        db.save()
        log(org, 'owner', what)
        return [200, { ok: true }]
      }
      if (b.licenseDays !== undefined) {
        const days = whole(b.licenseDays, 1, 3650)
        if (days === null) return [400, { error: 'Số ngày không hợp lệ.' }]
        org.licenseEnd = (org.licenseEnd > now() ? org.licenseEnd : now()) + days * DAY
        return done(`Gia hạn ${days} ngày`)
      }
      if (b.permanent === true) {
        org.licenseEnd = 0
        return done('Bản quyền vĩnh viễn')
      }
      if (b.revoke === true) {
        delete org.licenseEnd
        return done('Thu hồi bản quyền')
      }
      if (typeof b.disabled === 'boolean') {
        org.disabled = b.disabled
        if (b.disabled) for (const a of Object.values(org.admins)) a.sessions = []
        return done(b.disabled ? 'Khoá công ty' : 'Mở khoá công ty')
      }
      if (b.maxMachines !== undefined) {
        const n = whole(b.maxMachines, 1, 1000)
        if (n === null) return [400, { error: 'Số máy không hợp lệ.' }]
        org.maxMachines = n
        return done(`Đặt tối đa ${n} máy`)
      }
      if (b.quotaGb !== undefined) {
        const n = whole(b.quotaGb, 0, 100000)
        if (n === null) return [400, { error: 'Dung lượng không hợp lệ.' }]
        org.quotaGb = n
        return done(`Đặt dung lượng ảnh ${n} GB`)
      }
      if (b.name !== undefined) {
        const name = str(b.name, 100)
        if (!name || Object.values(orgs).some((o) => o !== org && o.name.toLowerCase() === name.toLowerCase())) return [400, { error: 'Tên trống hoặc đã có công ty khác dùng.' }]
        org.name = name
        return done(`Đổi tên thành ${name}`)
      }
      if (b.addAccount !== undefined) {
        const email = norm(b.addAccount)
        const count = typeof b.withOld !== 'boolean' && Object.hasOwn(customers, email) ? oldAlbums(email) : 0
        // Tài khoản đã có album: chưa thêm vội, hỏi chủ phần mềm có cho công ty xem album cũ không.
        if (count && !customers[email].org) return [200, { ok: false, oldAlbums: count }]
        const error = addAccount(org, email, b.withOld === true)
        return error ? [409, { error }] : done(`Thêm tài khoản booth ${norm(b.addAccount)}`)
      }
      if (b.removeAccount !== undefined) {
        const email = norm(b.removeAccount)
        if (orgOf(email) !== org) return [404, { error: 'Công ty không có tài khoản này.' }]
        const c = customers[email]
        delete c.org
        delete c.orgSince
        c.lastOrg = org.id
        left(email, Object.keys(c.machines))
        return done(`Bỏ tài khoản booth ${email}`)
      }
      return [400, { error: 'Không có gì để đổi.' }]
    },
    /** b: id, email, action: add | reset | remove. Mật khẩu tạm chỉ hiện một lần. */
    admin(b) {
      const org = byId(b.id)
      if (!org) return [404, { error: 'Không có công ty này.' }]
      const email = norm(b.email)
      if (b.action === 'add') {
        const a = addAdmin(org, email)
        if (a.error) return [400, { error: a.error }]
        db.save()
        log(org, 'owner', `Thêm quản trị ${email}`)
        return [200, a]
      }
      if (!Object.hasOwn(org.admins, email)) return [404, { error: 'Không có quản trị này.' }]
      if (b.action === 'reset') {
        const password = tempPassword()
        Object.assign(org.admins[email], { pw: hashPw(password), must: true, sessions: [] })
        wrong.delete(email)
        db.save()
        log(org, 'owner', `Cấp lại mật khẩu cho ${email}`)
        return [200, { email, password }]
      }
      if (b.action === 'remove') {
        delete org.admins[email]
        db.save()
        log(org, 'owner', `Xoá quản trị ${email}`)
        return [200, { ok: true }]
      }
      return [400, { error: 'Lệnh không hợp lệ.' }]
    }
  }
}
