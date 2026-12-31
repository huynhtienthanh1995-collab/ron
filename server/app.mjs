// Máy chủ tài khoản RonBooth: đăng ký bằng email (mã 6 số), dùng thử, cấp key ký số, trang quản lý.
// Không cần cơ sở dữ liệu: mọi thứ lưu trong một file JSON trong thư mục dữ liệu.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { adminPage } from './admin-page.mjs'
import { AI_IMAGE_MAX, createAi } from './ai.mjs'
import { messagePage } from './album-page.mjs'
import { cleanAccent, cleanTitle, createAlbums, FILE_MAX, sendHtml } from './albums.mjs'
import { createCompanies } from './companies.mjs'
import { createGuestFiles } from './guest-files.mjs'
import { createInboxes } from './inbox.mjs'
import { createDrive } from './drive.mjs'
import { createFaces, createRunner, SELFIE_MAX } from './faces.mjs'
import { createPhotos } from './photos.mjs'
import { createCalm } from './calm.mjs'
import { createShows } from './shows.mjs'
import { uploadPage } from './upload-page.mjs'
import { createPresets } from './presets.mjs'
import { createLockout, createRemote, isQuiet } from './remote.mjs'

const DAY = 86400000
const EMAIL_RE = /^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/

/** Đọc thân yêu cầu, trả về null nếu dài quá mức. */
async function readBody(req, max) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > max) return null
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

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
 * opts: dataDir, privateKeyPem, trialDays, now(),
 *   adminPassword (tuỳ chọn; không có thì đặt ở trang quản lý lần đầu),
 *   makeMailer(smtp) → sendMail(to, subject, text) (gửi bằng Gmail đặt ở trang quản lý),
 *   sendMail (tuỳ chọn, dùng khi chưa đặt Gmail).
 */
export function createApp(opts) {
  const now = opts.now ?? (() => Date.now())
  const publicKey = crypto.createPublicKey(opts.privateKeyPem)
  const updatesDir = path.join(opts.dataDir, 'updates')
  const PLATFORM_RE = /^[a-z0-9-]{3,30}$/
  const FILE_RE = /^RonBooth-[0-9A-Za-z.-]+\.zip$/
  const trialDays = opts.trialDays ?? 7
  const db = new Db(path.join(opts.dataDir, 'db.json'))
  db.data.config ??= {}
  const cfg = db.data.config
  const remote = createRemote({ db, now, seen: (...a) => presets.seen(...a), off: (...a) => presets.off(...a) })
  const lockout = createLockout({ now })
  const ai = createAi({ cfg, dir: path.join(opts.dataDir, 'ai-nhan-vat'), save: () => db.save(), now, fetch: opts.aiFetch, wait: opts.aiWait })
  /** Khoá riêng cho trang của công ty mua, để họ nhập sai không khoá luôn trang của chủ phần mềm. */
  const companyLockout = createLockout({ now })
  const albums = createAlbums({ dir: path.join(opts.dataDir, 'albums'), eventsDir: path.join(opts.dataDir, 'album-events'), now, hashPw: (p) => hashPw(p), pwOk: (p, h) => pwOk(p, h), freeBytes: opts.freeBytes, partMax: opts.partMax, limited: (email) => Boolean(companies.orgOf(email)), over: (email) => overQuota(email) })
  const presets = createPresets({ db, dir: path.join(opts.dataDir, 'dat-san'), now, room: albums.room, remote: () => remote })
  const guestFiles = createGuestFiles({ dir: path.join(opts.dataDir, 'khach-gui'), now, room: albums.room, company: (email) => {
    const org = companies.orgOf(email)
    return org ? { folder: org.folder, over: overQuota(email) } : null
  } })
  const inboxes = createInboxes({ now, files: guestFiles, hold: opts.inboxHold })
  const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`
  const pwOk = (pw, stored) => {
    const [salt, h] = String(stored).split(':')
    const a = Buffer.from(hashPw(pw, salt).split(':')[1], 'hex')
    const b = Buffer.from(h ?? '', 'hex')
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }
  const companies = createCompanies({
    db, now, hashPw, pwOk, trialDays,
    dir: path.join(opts.dataDir, 'nhat-ky-cong-ty'),
    used: (org) => companies.emails(org).reduce((s, e) => s + albums.used(e), guestFiles.used(org.folder)),
    oldAlbums: (email) => albums.events().filter((e) => e.email === email).length,
    left: (email, machines) => machines.forEach((m) => presets.cancel(email, m))
  })
  const runner = opts.faceRunner ?? createRunner()
  const calm = createCalm({
    temp: opts.cpuTemp,
    held: () => cfg.hold === true,
    hold: (on) => {
      cfg.hold = on
      db.save()
    }
  })
  const faces = createFaces({ now, albums, calm, runner })
  const drive = createDrive({ now, albums, runner, calm, api: opts.driveApi, tokenUrl: opts.driveToken, wait: opts.driveWait, key: () => cfg.driveKey ?? '', setKey: (k) => {
    cfg.driveKey = k
    db.save()
  } })
  /** Trang quản lý ảnh sự kiện /anh: chủ phần mềm vào bằng mật khẩu quản lý, khách vào bằng tài khoản được cấp. */
  const photos = createPhotos({
    db, now, albums, faces, drive, calm, hashPw, pwOk, readBody,
    ownerOk: (pw) => (cfg.adminHash ? pwOk(pw, cfg.adminHash) : Boolean(opts.adminPassword) && sha(pw) === sha(opts.adminPassword)),
    ownerMark: () => sha(`anh:${cfg.adminHash ?? opts.adminPassword ?? ''}`),
    // Ảnh của công ty mua phần mềm không hiện ở đây: chủ phần mềm mở từ trang quản lý, có ghi nhật ký cho công ty đó.
    hidden: (email) => Boolean(companies.orgOf(email)),
    boothName: (email, machine) => remote.nameOf(email, machine) || email || 'Ảnh tải lên',
    guestUrl: () => cfg.guestUrl ?? '',
    appDir: opts.appDir
  })
  /** Lịch show và lợi nhuận /show, dùng chung đăng nhập với /anh nhưng có thêm tài khoản nhân sự riêng. */
  const shows = createShows({ dir: path.join(opts.dataDir, 'so-show'), now, readBody, session: photos.session, login: photos.login, crew: photos.crew })
  const overQuota = (email) => {
    const org = companies.orgOf(email)
    return Boolean(org) && companies.full(org)
  }
  const measure = () => {
    const orgs = Object.values(db.data.orgs)
    return orgs.length ? Promise.all([albums.measure(), guestFiles.measure(orgs.map((o) => o.folder))]) : null
  }
  const sendMail = (to, subject, text) => {
    if (cfg.smtp?.user && opts.makeMailer) return opts.makeMailer(cfg.smtp)(to, subject, text)
    if (opts.sendMail) return opts.sendMail(to, subject, text)
    throw new Error('Máy chủ chưa cài Gmail để gửi mã. Liên hệ RonBooth.')
  }

  function signKey(payload) {
    const body = Buffer.from(JSON.stringify(payload))
    return `RB1.${body.toString('base64url')}.${crypto.sign(null, body, opts.privateKeyPem).toString('base64url')}`
  }

  /** Key cho một máy của khách: theo hạn bản quyền nếu đã mua, không thì theo hạn dùng thử. */
  function keyFor(c, machine) {
    const end = companies.licenseEnd(c)
    const licensed = end !== null
    const payload = { n: c.name || c.email, m: machine, e: licensed ? end : c.trialEnd, i: now(), a: c.email }
    if (!licensed) payload.t = 1
    return signKey(payload)
  }

  function account(c, machine) {
    return { manager: c.machines[machine]?.manager === true, email: c.email, name: c.name, trialEnd: c.trialEnd, licenseEnd: companies.licenseEnd(c) }
  }

  /** Nhận ra booth theo phiên đăng nhập: { email, machine } hoặc { error }. */
  function boothOf(b) {
    const email = norm(b?.email)
    const c = db.data.customers[email]
    const machine = String(b?.machineCode ?? '').trim().toUpperCase()
    const m = c?.machines[machine]
    if (!m || m.tokenHash !== sha(String(b.token ?? ''))) return { error: [401, { error: 'Phiên đăng nhập không hợp lệ, đăng nhập lại.' }] }
    if (companies.locked(c)) return { error: [403, { error: 'Tài khoản đã bị khoá. Liên hệ RonBooth.' }] }
    return { email, machine }
  }

  /**
   * Booth được đưa ảnh lên trang web của khách: chỉ tài khoản của công ty (hoặc có máy chính),
   * vì ai cũng tự đăng ký dùng thử được mà ổ đĩa là của NAS.
   */
  function webBooth(who) {
    if (who.error) return who
    const c = db.data.customers[who.email]
    const org = companies.orgOf(who.email)
    if (org) return org.quotaGb > 0 ? who : { error: [403, { error: 'Công ty chưa được cấp chỗ lưu ảnh trên web. Liên hệ RonBooth.' }] }
    if (c.company === true || Object.values(c.machines).some((m) => m.manager === true)) return who
    return { error: [403, { error: 'Tài khoản này chưa được đánh dấu "Máy của công ty" trên trang quản lý, mục Khách.' }] }
  }

  /** Chụp AI tốn tiền theo từng ảnh nên chỉ mở cho từng máy được chủ phần mềm bật. Công ty mua chưa dùng được. */
  function aiBooth(who) {
    if (who.error) return who
    if (companies.orgOf(who.email)) return { error: [403, { error: 'Chụp AI chưa mở cho tài khoản này.' }] }
    if (db.data.customers[who.email].machines[who.machine].ai === true) return who
    return { error: [403, { error: 'Máy này chưa được bật chụp AI trên trang quản lý, mục Khách.' }] }
  }
  /** Ảnh thử tạo từ trang quản lý, không thuộc booth nào. */
  const AI_TRIER = { email: '', machine: 'trang-quan-ly' }
  /** Các máy bật được chụp AI: đang bật đứng trước, rồi tới máy mới dùng gần đây. */
  const aiMachines = () =>
    Object.values(db.data.customers)
      .filter((c) => !companies.orgOf(c.email))
      .flatMap((c) => Object.entries(c.machines).map(([machine, m]) => ({ email: c.email, machine, name: remote.nameOf(c.email, machine), lastSeen: m.lastSeen, on: m.ai === true })))
      .sort((x, y) => Number(y.on) - Number(x.on) || y.lastSeen - x.lastSeen)

  // ---- Tên miền riêng cho trang của khách (vd. https://anh.tenmien.vn) ----
  const hostOf = (h) => {
    try {
      return new URL(`http://${h}`).hostname.replace(/\.$/, '')
    } catch {
      return ''
    }
  }
  /** Tên miền chỉ dành cho khách: khai báo sẵn (chặn cả khi chưa đặt làm địa chỉ mã QR) hoặc đang dùng cho mã QR. */
  const isGuestHost = (host) => Boolean(host) && (opts.guestHosts?.includes(host) || (Boolean(cfg.guestUrl) && host === new URL(cfg.guestUrl).hostname))
  const guestToken = crypto.randomBytes(16).toString('base64url')
  const checkGuest =
    opts.checkGuest ??
    (async (origin) => {
      const r = await fetch(`${origin}/api/guest-check`, { redirect: 'error', signal: AbortSignal.timeout(8000) })
      return (await r.json()).token
    })
  /** Booth ghi nhớ địa chỉ này để tạo mã QR; không đặt thì booth dùng địa chỉ máy chủ như cũ. */
  const withBase = ([status, out]) => [status, status === 200 ? { ...out, base: cfg.guestUrl ?? '' } : out]
  /** Địa chỉ booth đang gọi vào: không được biến thành địa chỉ chỉ dành cho khách. */
  function noteBoothHost(host) {
    if (!host || cfg.boothHosts?.includes(host)) return
    cfg.boothHosts = [...(cfg.boothHosts ?? []), host].slice(-10)
    db.save()
  }

  const api = {
    /** Trang tải ảnh cho khách: mở lượt chụp mới, xoá lượt đã đưa lên. */
    async 'POST /api/web/album'(b) {
      const who = webBooth(boothOf(b))
      return who.error ?? withBase(albums.open(who, b))
    },
    /** Link album cả sự kiện, hoặc đổi link. */
    async 'POST /api/web/event'(b) {
      const who = webBooth(boothOf(b))
      return who.error ?? withBase(albums.event(who, b))
    },
    /** Booth mở màn hình "Quét mã để gửi ảnh": tạo link cho khách gửi ảnh. */
    async 'POST /api/web/inbox'(b) {
      const who = webBooth(boothOf(b))
      return who.error ?? withBase(inboxes.open(who, b, { title: cleanTitle(b.title), accent: cleanAccent(b.accent) }))
    },
    async 'POST /api/web/inbox/close'(b) {
      const who = boothOf(b)
      return who.error ?? inboxes.close(who, String(b.id ?? ''))
    },
    /** Booth hỏi có được đưa ảnh lên web không, để tự chọn trang web làm mặc định. */
    async 'POST /api/web/status'(b) {
      return webBooth(boothOf(b)).error ?? withBase([200, {}])
    },
    /** Booth đặt mật khẩu tải tất cả ảnh của một sự kiện; chuỗi trống là tắt. */
    async 'POST /api/web/event/password'(b) {
      const who = webBooth(boothOf(b))
      return who.error ?? albums.password(who, String(b.id ?? ''), String(b.password ?? ''))
    },
    async 'POST /api/web/remove'(b) {
      const who = boothOf(b)
      return who.error ?? albums.remove(who, String(b.id ?? ''), !webBooth(who).error)
    },

    /** Chụp AI: có dùng được không, và danh sách nhân vật. */
    async 'POST /api/ai/status'(b) {
      return aiBooth(boothOf(b)).error ?? ai.status(b.own === true)
    },
    /** Booth hiện mã QR để khách nhập mô tả bằng điện thoại. */
    async 'POST /api/ai/ask'(b) {
      const who = aiBooth(boothOf(b))
      return who.error ?? withBase(ai.ask(who, b, { title: cleanTitle(b.title), accent: cleanAccent(b.accent) }))
    },
    async 'POST /api/ai/answer'(b) {
      const who = aiBooth(boothOf(b))
      return who.error ?? ai.answer(who, String(b.id ?? ''))
    },
    async 'GET /api/admin/ai'() {
      return [200, { ...ai.settings(), machines: aiMachines() }]
    },
    async 'POST /api/admin/ai'(b) {
      return ai.set(b)
    },
    /** Danh sách để chọn nhân vật cho sự kiện; máy chính mở trang trong app cũng xem được. */
    async 'GET /api/admin/ai-characters'() {
      return [200, { characters: ai.characters() }]
    },
    async 'GET /api/admin/ai-own'() {
      return [200, { characters: ai.ownList() }]
    },
    async 'POST /api/admin/ai-own'(b) {
      return ai.saveOwn(b)
    },
    async 'POST /api/admin/ai-own-remove'(b) {
      return ai.removeOwn(String(b.id ?? ''))
    },
    async 'POST /api/admin/ai-own-try'(b) {
      return ai.tryOwn(String(b.id ?? ''), AI_TRIER)
    },

    async 'POST /api/auth/request'(b) {
      const email = norm(b.email)
      if (!EMAIL_RE.test(email)) return [400, { error: 'Email không hợp lệ.' }]
      const old = db.data.codes[email]
      if (old && now() - old.sentAt < 60000) return [429, { error: 'Vừa gửi mã, đợi 1 phút rồi thử lại.' }]
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
      db.data.codes[email] = { hash: sha(code), sentAt: now(), exp: now() + 15 * 60000, tries: 0 }
      db.save()
      await sendMail(email, `Mã đăng nhập RonBooth: ${code}`, `Mã đăng nhập RonBooth của bạn là: ${code}\n\nMã có hiệu lực trong 15 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`)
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
      if (companies.locked(c)) {
        db.save()
        return [403, { error: 'Tài khoản đã bị khoá. Liên hệ RonBooth.' }]
      }
      if (!companies.fits(c, machine)) {
        db.save()
        return [403, { error: c.org ? 'Công ty đã dùng hết số máy được cấp. Liên hệ RonBooth để thêm máy.' : 'Tài khoản này đang dùng trên máy khác. Liên hệ RonBooth để thêm máy.' }]
      }
      const token = crypto.randomBytes(24).toString('base64url')
      const { addedAt = now(), label, ai: aiOn } = c.machines[machine] ?? {}
      c.machines[machine] = { tokenHash: sha(token), addedAt, lastSeen: now(), ...(label && { label }), ...(aiOn && { ai: true }) }
      db.save()
      return [200, { token, key: keyFor(c, machine), account: account(c, machine) }]
    },

    /** App gọi định kỳ để lấy key mới (khi bạn gia hạn hoặc khoá tài khoản). */
    async 'POST /api/license/refresh'(b) {
      const c = db.data.customers[norm(b.email)]
      const machine = String(b.machineCode ?? '').trim().toUpperCase()
      const m = c?.machines[machine]
      if (!m || m.tokenHash !== sha(String(b.token ?? ''))) return [401, { error: 'Phiên đăng nhập không hợp lệ, đăng nhập lại.' }]
      if (companies.locked(c)) return [403, { error: 'Tài khoản đã bị khoá. Liên hệ RonBooth.' }]
      m.lastSeen = now()
      db.save()
      return [200, { key: keyFor(c, machine), account: account(c, machine) }]
    },

    /** Hỗ trợ từ xa: booth gửi tình trạng, nhận lệnh đang chờ. */
    async 'POST /api/remote/poll'(b) {
      const who = boothOf(b)
      if (who.error) return who.error
      return [200, remote.poll(who.email, who.machine, b)]
    },
    /** Booth đang tắt hỗ trợ từ xa: hỏi xem máy chính có bật giúp không. */
    async 'POST /api/remote/hello'(b) {
      const who = boothOf(b)
      if (who.error) return who.error
      return [200, remote.hello(who.email, who.machine, b)]
    },
    async 'GET /api/admin/booths'(_b, viaApp, _req, scope) {
      const r = remote.list(viaApp || null)
      const mine = (b) => !scope || scope.sees(b.email, b.machine)
      return [200, { ...r, idle: r.idle.filter(mine), booths: r.booths.filter(mine).map((b) => {
        const preset = presets.view(b)
        const all = { ...b, org: companies.orgOf(b.email)?.name ?? '', preset }
        if (!scope) return all
        // Nhật ký trước khi vào công ty, và mã máy chính của chủ phần mềm, không phải của họ.
        return { ...all, log: b.log.filter((c) => scope.since(b.email, c.at)).map(({ by: _by, ...c }) => c), preset: preset && scope.since(b.email, preset.at) ? preset : null }
      }) }]
    },
    /** Đặt khung, màn hình chờ cho nhiều booth; booth mất mạng thì áp dụng khi có mạng lại. */
    async 'POST /api/admin/presets'(b, _viaApp, _req, scope) {
      return presets.set(b, scope?.org.id)
    },
    async 'POST /api/admin/preset-cancel'(b) {
      return presets.cancel(norm(b.email), String(b.machine ?? ''))
    },
    async 'POST /api/admin/preset-retry'(b) {
      return presets.retry(norm(b.email), String(b.machine ?? ''))
    },
    /** Chỉ nhận từ app trên máy chính (viaApp): vào bằng mật khẩu quản lý thì không bật thay booth được. */
    async 'POST /api/admin/booth-allow'(b, viaApp) {
      return remote.allow(viaApp || null, norm(b.email), String(b.machine ?? ''), b.what, b.on)
    },
    async 'GET /api/admin/disk'(_b, _viaApp, _req, scope) {
      if (!scope) return [200, albums.disk()]
      const [used, quota] = [companies.view(scope.org).used, scope.org.quotaGb * 1e9]
      return [200, { used, quota, low: used >= quota * 0.9, full: used >= quota }]
    },
    /** Album các sự kiện trên web, cho mục "Ảnh trên web". */
    async 'GET /api/admin/web-events'(_b, _viaApp, _req, scope) {
      const name = (e) => remote.nameOf(e.email, e.machine) || e.email || 'Ảnh tải lên'
      const disk = scope ? { used: companies.view(scope.org).used, quota: scope.org.quotaGb * 1e9 } : albums.disk()
      const org = (e) => (scope ? '' : companies.orgOf(e.email)?.name ?? '')
      return [200, { ...disk, guestUrl: cfg.guestUrl ?? '', events: albums.events().filter((e) => !scope || scope.seesAlbum(e)).map((e) => ({ id: e.id, org: org(e), up: e.up, title: e.title, count: e.count, last: e.last, locked: e.locked, booth: name(e) })) }]
    },
    async 'POST /api/admin/web-password'(b) {
      return albums.password(null, String(b.id ?? ''), String(b.password ?? ''))
    },
    /** Chuyển mã QR của mọi booth đang kết nối sang trang web tải ảnh. */
    async 'POST /api/admin/web-all'(_b, _viaApp, _req, scope) {
      // Chủ phần mềm bấm thì chỉ đổi booth của mình, không đụng tới booth của công ty mua.
      return [200, { booths: remote.webAll((email) => !webBooth({ email }).error, (email, machine) => (scope ? scope.sees(email, machine) : !companies.orgOf(email))) }]
    },
    async 'POST /api/admin/booth-name'(b) {
      return remote.rename(norm(b.email), String(b.machine ?? ''), b.name)
    },
    async 'POST /api/admin/booth-command'(b) {
      return remote.command(norm(b.email), String(b.machine ?? ''), b.type, b.args)
    },

    /** Lần đầu chưa có mật khẩu quản lý: cho đặt (không cần đăng nhập). */
    async 'GET /api/setup'(_b, viaApp) {
      return [200, { needsPassword: !cfg.adminHash && !opts.adminPassword, viaApp: Boolean(viaApp) }]
    },
    async 'POST /api/setup'(b) {
      if (cfg.adminHash || opts.adminPassword) return [403, { error: 'Đã có mật khẩu quản lý.' }]
      if (String(b.password ?? '').length < 8) return [400, { error: 'Mật khẩu cần ít nhất 8 ký tự.' }]
      cfg.adminHash = hashPw(b.password)
      db.save()
      return [200, { ok: true }]
    },
    async 'GET /api/admin/settings'() {
      return [200, { smtpUser: cfg.smtp?.user ?? '', smtpSet: Boolean(cfg.smtp?.pass), guestUrl: cfg.guestUrl ?? '' }]
    },
    /** Đặt tên miền cho mã QR của khách. Trống = dùng địa chỉ máy chủ. Thử mở được rồi mới lưu, trừ khi `force`. */
    async 'POST /api/admin/guest-url'(b, _viaApp, req) {
      const text = String(b.url ?? '').trim()
      if (!text) {
        delete cfg.guestUrl
        db.save()
        return [200, { ok: true, guestUrl: '' }]
      }
      let u
      try {
        u = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
      } catch {
        return [400, { error: 'Tên miền không hợp lệ.' }]
      }
      if (u.protocol !== 'https:' || u.username || !u.hostname.includes('.') || u.pathname !== '/' || u.search || u.hash) return [400, { error: 'Chỉ nhập tên miền, vd. anh.tenmien.vn' }]
      if (u.hostname === hostOf(req.headers.host) || cfg.boothHosts?.includes(u.hostname)) return [400, { error: 'Địa chỉ này đang dùng cho booth hoặc trang quản lý. Hãy dùng một tên miền phụ riêng.' }]
      if (b.force !== true && (await checkGuest(u.origin).catch(() => null)) !== guestToken) return [200, { ok: false }]
      cfg.guestUrl = u.origin
      db.save()
      return [200, { ok: true, guestUrl: cfg.guestUrl }]
    },
    /** Gmail gửi mã: địa chỉ + mật khẩu ứng dụng 16 ký tự. Gửi thử trước khi lưu. */
    async 'POST /api/admin/smtp'(b) {
      const smtp = { user: String(b.user ?? '').trim(), pass: String(b.pass ?? '').replace(/\s+/g, '') }
      if (!EMAIL_RE.test(smtp.user) || smtp.pass.length < 8) return [400, { error: 'Nhập địa chỉ Gmail và mật khẩu ứng dụng.' }]
      try {
        await opts.makeMailer(smtp)(smtp.user, 'RonBooth: đã cài Gmail gửi mã', 'Máy chủ RonBooth đã gửi được email bằng tài khoản này.')
      } catch (e) {
        return [400, { error: 'Không gửi được thư thử: ' + (e?.message ?? e) }]
      }
      cfg.smtp = smtp
      db.save()
      return [200, { ok: true }]
    },
    async 'POST /api/admin/password'(b) {
      if (String(b.password ?? '').length < 8) return [400, { error: 'Mật khẩu cần ít nhất 8 ký tự.' }]
      cfg.adminHash = hashPw(b.password)
      db.save()
      return [200, { ok: true }]
    },

    async 'GET /api/admin/customers'() {
      const list = Object.values(db.data.customers).map((c) => ({
        ...c,
        orgName: companies.orgOf(c.email)?.name ?? '',
        machines: Object.entries(c.machines).map(([code, m]) => ({ code, name: remote.nameOf(c.email, code), addedAt: m.addedAt, lastSeen: m.lastSeen, manager: m.manager === true }))
      }))
      list.sort((a, b) => b.createdAt - a.createdAt)
      return [200, { customers: list, now: now() }]
    },

    /** b: email, và một trong: licenseDays (số ngày từ hôm nay hoặc từ hạn cũ), permanent, revoke, disabled, maxMachines, removeMachine, note */
    async 'POST /api/admin/update'(b) {
      const c = db.data.customers[norm(b.email)]
      if (!c) return [404, { error: 'Không có khách này.' }]
      if (c.org && (b.company === true || b.manager === true)) return [409, { error: 'Tài khoản này thuộc công ty mua, không đặt làm máy của công ty bạn hay máy chính được.' }]
      if (c.org && ['licenseDays', 'permanent', 'revoke', 'trialDays', 'maxMachines'].some((k) => b[k])) return [409, { error: 'Tài khoản này thuộc công ty mua: đặt hạn và số máy ở mục Công ty mua.' }]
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
      // Máy của công ty: máy chính bật thay được các mục hỗ trợ từ xa. Tài khoản mới luôn chưa có dấu này.
      if (typeof b.company === 'boolean') c.company = b.company
      if (typeof b.manager === 'boolean') {
        const m = Object.hasOwn(c.machines, String(b.machine)) ? c.machines[b.machine] : null
        if (!m) return [404, { error: 'Không có máy này.' }]
        if (b.manager) m.manager = true
        else delete m.manager
      }
      // Bật chụp AI cho đúng một máy. Mặc định mọi máy đều tắt.
      if (typeof b.ai === 'boolean') {
        const m = Object.hasOwn(c.machines, String(b.machine)) ? c.machines[b.machine] : null
        if (!m) return [404, { error: 'Không có máy này.' }]
        if (b.ai && companies.orgOf(c.email)) return [400, { error: 'Máy của công ty mua chưa dùng được chụp AI.' }]
        if (b.ai) m.ai = true
        else delete m.ai
      }
      if (typeof b.note === 'string') c.note = b.note.slice(0, 500)
      db.save()
      return [200, { ok: true }]
    },

    // ---- Công ty mua phần mềm: chủ phần mềm quản lý ----
    async 'GET /api/admin/companies'() {
      return [200, { companies: companies.list(), now: now() }]
    },
    async 'POST /api/admin/company-create'(b) {
      return companies.create(b)
    },
    async 'POST /api/admin/company-update'(b) {
      const r = companies.update(b)
      if (r[0] === 200 && b.addAccount !== undefined) void measure()
      return r
    },
    async 'POST /api/admin/company-admin'(b) {
      return companies.admin(b)
    },
    async 'POST /api/admin/company-log'(b) {
      const org = companies.byId(b.id)
      return org ? [200, { log: companies.readLog(org) }] : [404, { error: 'Không có công ty này.' }]
    },
    /** Chủ phần mềm mở album của công ty mua: lấy link ở đây để lần xem có trong nhật ký của công ty. */
    async 'POST /api/admin/web-open'(b) {
      const e = albums.events().find((x) => x.id === b.id)
      return e ? [200, { ok: true }] : [404, { error: 'Không có album này trên web.' }]
    },

    // ---- Người quản trị của công ty mua ----
    async 'POST /api/company/login'(b, _viaApp, req) {
      if (companyLockout.locked(req)) return [429, { error: 'Nhập sai mật khẩu quá nhiều lần. Đợi 15 phút rồi thử lại.' }]
      const r = companies.login(b.email, b.password)
      if (r[0] === 401) companyLockout.fail(req)
      if (r[0] === 200) companyLockout.ok(req)
      return r
    },
    async 'POST /api/company/logout'(_b, _viaApp, req, scope) {
      return companies.logout(scope, companyToken(req))
    },
    async 'POST /api/company/password'(b, _viaApp, req, scope) {
      if (companyLockout.locked(req)) return [429, { error: 'Nhập sai mật khẩu quá nhiều lần. Đợi 15 phút rồi thử lại.' }]
      const r = companies.password(scope, b.old, b.password)
      if (r[0] === 403) companyLockout.fail(req)
      return r
    },
    async 'GET /api/company/me'(_b, _viaApp, _req, scope) {
      return [200, { company: companies.view(scope.org), log: companies.readLog(scope.org), email: scope.email, now: now() }]
    }
  }

  /** Đường chuyển ảnh, file của hỗ trợ từ xa: chỉ nằm trong bộ nhớ, không ghi ra ổ đĩa. */
  const boothHeader = (req) => {
    try {
      return boothOf(JSON.parse(Buffer.from(String(req.headers['x-booth'] ?? ''), 'base64url').toString('utf8')))
    } catch {
      return boothOf({})
    }
  }
  /** Trang của khách để gửi ảnh lên booth: GET /u/<mã> và POST /u/<mã>. */
  async function guestUpload(req, res, url, send) {
    const [, , id = '', extra] = url.pathname.split('/')
    if (extra !== undefined) return albums.nothing(res)
    if (req.method === 'POST') return send(...(await inboxes.put(id, (url.searchParams.get('k') ?? '').slice(0, 40), Number(req.headers['content-length']) || 0, (max) => readBody(req, max))))
    const v = inboxes.view(id)
    if (!v) return sendHtml(res, 410, () => messagePage('Mã này đã hết hạn', 'Hãy quét lại mã trên màn hình quầy chụp ảnh.'))
    return sendHtml(res, 200, (nonce) => uploadPage({ id, ...v }, nonce))
  }

  /** Trang để khách nhập mô tả nhân vật AI: GET và POST /m/<mã>. */
  async function guestWish(req, res, url, send) {
    const id = url.pathname.slice(3)
    if (req.method === 'GET') {
      if (!ai.page(id, '')) return sendHtml(res, 410, () => messagePage('Mã này đã hết hạn', 'Hãy quét lại mã trên màn hình quầy chụp ảnh.'))
      return sendHtml(res, 200, (nonce) => ai.page(id, nonce))
    }
    let b = {}
    try {
      b = Object(JSON.parse((await readBody(req, 5000)).toString('utf8')))
    } catch {
      /* nội dung sai: coi như chưa nhập gì */
    }
    return send(...ai.tell(id, b))
  }

  /** Trả ảnh AI cho người đã đặt vẽ: 204 là chưa xong, hỏi lại. */
  async function sendAiImage(who, res, url, send) {
    const r = await ai.result(who, url.searchParams.get('id') ?? '')
    if (!r) return send(410, { error: 'Ảnh AI này đã hết hạn.' })
    if (r.error) return send(422, { error: r.error })
    if (r.wait) {
      res.writeHead(204, { 'cache-control': 'no-store' })
      return res.end()
    }
    res.writeHead(200, { 'content-type': r.image.type, 'content-length': r.image.data.length, 'cache-control': 'no-store' })
    res.end(r.image.data)
  }

  const raw = {
    async 'POST /api/ai/image'(req, _res, url, send) {
      const who = aiBooth(boothHeader(req))
      if (who.error) return send(...who.error)
      const body = await readBody(req, AI_IMAGE_MAX)
      return body ? send(...ai.start(who, url.searchParams, body)) : send(413, { error: 'Ảnh quá lớn.' })
    },
    async 'GET /api/ai/image'(req, res, url, send) {
      const who = aiBooth(boothHeader(req))
      return who.error ? send(...who.error) : sendAiImage(who, res, url, send)
    },
    async 'GET /api/admin/ai-own-try'(_req, res, url, send) {
      return sendAiImage(AI_TRIER, res, url, send)
    },
    async 'POST /api/admin/ai-own-file'(req, _res, url, send) {
      const kind = url.searchParams.get('loai') ?? ''
      const max = ai.fileMax(kind)
      if (!max) return send(400, { error: 'Yêu cầu không hợp lệ.' })
      const body = await readBody(req, max)
      return body ? send(...ai.putOwnFile(url.searchParams.get('id') ?? '', kind, body)) : send(413, { error: 'Ảnh quá lớn.' })
    },
    async 'GET /api/web/inbox'(req, res, url, send) {
      const who = webBooth(boothHeader(req))
      if (who.error) return send(...who.error)
      const r = await inboxes.next(who, url.searchParams.get('id') ?? '', Number(url.searchParams.get('ack')) || 0, url.searchParams.has('bad'))
      if (!r) return send(410, { error: 'Màn hình nhận ảnh đã đóng.' })
      if (!r.photo) {
        res.writeHead(204, { 'cache-control': 'no-store', ...(r.active ? { 'x-active': '1' } : {}) })
        return res.end()
      }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': r.photo.data.length, 'cache-control': 'no-store', 'x-n': String(r.photo.n) })
      res.end(r.photo.data)
    },
    async 'POST /api/web/file'(req, _res, url, send) {
      const who = webBooth(boothHeader(req))
      if (who.error) return send(...who.error)
      const [id, name] = ['id', 'name'].map((k) => url.searchParams.get(k) ?? '')
      if (!albums.accepts(who, id, name)) return send(410, { error: 'Máy chủ không chờ ảnh này.' })
      const body = await readBody(req, FILE_MAX)
      if (!body) return send(413, { error: 'Ảnh quá lớn.' })
      return send(...albums.put(id, name, body))
    },
    async 'POST /api/remote/data'(req, _res, url, send) {
      const who = boothHeader(req)
      if (who.error) return send(...who.error)
      const id = url.searchParams.get('id') ?? ''
      if (!remote.wants(who.email, who.machine, id)) return send(404, { error: 'Không có ai chờ nội dung này.' })
      const body = await readBody(req, 20e6)
      if (!body) return send(413, { error: 'Quá lớn.' })
      remote.data(id, body)
      return send(200, { ok: true })
    },
    async 'GET /api/remote/file'(req, res, url, send) {
      const who = boothHeader(req)
      if (who.error) return send(...who.error)
      const f = remote.file(who.email, who.machine, url.searchParams.get('id') ?? '')
      if (!f) return send(404, { error: 'File đã hết hạn.' })
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': f.length, 'cache-control': 'no-store' })
      res.end(f)
    },
    /** Hình trực tiếp từ booth: chỉ giữ khung mới nhất trong bộ nhớ, không ghi lại. */
    async 'POST /api/remote/live'(req, _res, _url, send) {
      const who = boothHeader(req)
      if (who.error) return send(...who.error)
      const body = await readBody(req, 500000)
      if (!body) return send(413, { error: 'Quá lớn.' })
      if (body.length && (body[0] !== 0xff || body[1] !== 0xd8)) return send(400, { error: 'Không phải ảnh JPEG.' })
      const rotate = Number(req.headers['x-rotate'])
      return send(200, { watch: remote.putLive(who.email, who.machine, body, [90, 180, 270].includes(rotate) ? rotate : 0) })
    },
    async 'GET /api/admin/booth-live'(_req, res, url, send) {
      const l = await remote.watchLive(norm(url.searchParams.get('email')), url.searchParams.get('machine') ?? '', Number(url.searchParams.get('after')))
      if (!l) return send(404, { error: 'Booth không cho xem hình trực tiếp.' })
      if (!l.jpeg) {
        res.writeHead(204, { 'cache-control': 'no-store' })
        return res.end()
      }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': l.jpeg.length, 'cache-control': 'no-store', 'x-seq': String(l.seq), 'x-rotate': String(l.rotate) })
      res.end(l.jpeg)
    },
    async 'GET /api/admin/booth-result'(_req, res, url, send) {
      const r = remote.result(url.searchParams.get('id') ?? '')
      if (!r) return send(404, { error: 'Kết quả đã hết hạn, làm lại.' })
      let data = null
      try {
        if (r.data) data = JSON.parse(r.data.toString('utf8'))
      } catch {
        /* booth gửi nội dung hỏng: coi như không có */
      }
      res.setHeader('cache-control', 'no-store')
      return send(200, { state: r.state, message: r.message, data })
    },
    async 'POST /api/admin/preset-file'(req, _res, _url, send, scope) {
      const body = await readBody(req, 20e6)
      return body ? send(...(await presets.upload(body, scope?.org.id))) : send(413, { error: 'File quá lớn (tối đa 20 MB).' })
    },
    async 'POST /api/admin/booth-file'(req, _res, url, send) {
      const body = await readBody(req, 20e6)
      if (!body) return send(413, { error: 'File quá lớn (tối đa 20 MB).' })
      const id = remote.putFile(norm(url.searchParams.get('email')), url.searchParams.get('machine') ?? '', body)
      return id ? send(200, { id }) : send(404, { error: 'Booth này không bật hỗ trợ từ xa.' })
    }
  }

  /** Yêu cầu từ trang quản lý mở trong app của máy chính: xem lại quyền mỗi lần, nên bỏ quyền là chặn ngay. */
  const managerOf = (req) => {
    if (!req.headers['x-booth']) return null
    const who = boothHeader(req)
    return !who.error && db.data.customers[who.email].machines[who.machine].manager === true ? who : null
  }
  /** Việc chỉ làm được khi vào bằng mật khẩu, để máy chính bị mất cũng không chiếm được máy chủ. */
  const needsPassword = (path, body) => ['/api/admin/password', '/api/admin/smtp', '/api/admin/settings', '/api/admin/guest-url', '/api/admin/ai', '/api/admin/ai-own', '/api/admin/ai-own-file', '/api/admin/ai-own-remove', '/api/admin/ai-own-try', '/api/admin/company-create', '/api/admin/company-admin'].includes(path) || (path === '/api/admin/update' && ('manager' in body || 'company' in body || 'ai' in body))

  const companyToken = (req) => /^Company ([\w-]{20,100})$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
  const one = (scope, b) => scope.sees(norm(b.email), String(b.machine ?? ''))
  /**
   * Những việc người quản trị công ty mua được làm, kèm kiểm tra nội dung yêu cầu có đúng booth, album của công ty họ không.
   * Đường nào không có ở đây thì họ không gọi được, nên thêm đường mới cho trang quản lý thì mặc định chỉ chủ phần mềm dùng.
   * `true`: phần xử lý tự lọc theo scope.
   */
  const COMPANY_MAY = {
    'GET /api/admin/booths': () => true,
    'GET /api/admin/disk': () => true,
    'GET /api/admin/web-events': () => true,
    'POST /api/admin/web-all': () => true,
    'POST /api/admin/preset-file': () => true,
    'POST /api/admin/presets': (s, b) => Array.isArray(b.booths) && b.booths.every((x) => s.sees(x?.email, x?.machine)),
    'POST /api/admin/preset-cancel': one,
    'POST /api/admin/preset-retry': one,
    'POST /api/admin/booth-command': one,
    'POST /api/admin/booth-name': one,
    'POST /api/admin/web-password': (s, b) => {
      const e = albums.events().find((x) => x.id === b.id)
      return Boolean(e) && s.seesAlbum(e)
    },
    'GET /api/admin/booth-live': (s, _b, url) => s.sees(norm(url.searchParams.get('email')), url.searchParams.get('machine') ?? ''),
    'POST /api/admin/booth-file': (s, _b, url) => s.sees(norm(url.searchParams.get('email')), url.searchParams.get('machine') ?? ''),
    'GET /api/admin/booth-result': (s, _b, url) => {
      const t = remote.target(url.searchParams.get('id') ?? '')
      return Boolean(t) && s.sees(t.email, t.machine)
    }
  }
  const NOT_YOURS = [404, { error: 'Không tìm thấy trong công ty của bạn.' }]

  /** Ghi việc vừa làm trên booth, album của công ty mua vào nhật ký công ty đó, dù người làm là chủ phần mềm hay công ty. */
  function audit(route, b, scope) {
    const booth = (e, m) => remote.nameOf(e, m) || m
    const write = (email, what) => {
      const org = companies.orgOf(email)
      if (org) companies.log(org, scope?.email ?? 'owner', what)
    }
    const [email, machine] = [norm(b.email), String(b.machine ?? '')]
    if (route === 'POST /api/admin/booth-command' && !isQuiet(b.type, b.args ?? {})) write(email, `${booth(email, machine)}: ${b.type}`)
    if (route === 'POST /api/admin/booth-name') write(email, `Đổi tên booth thành ${booth(email, machine)}`)
    if (route === 'POST /api/admin/presets') for (const x of b.booths) write(x.email, `${booth(x.email, x.machine)}: đặt sẵn khung, màn hình chờ`)
    if (route === 'POST /api/admin/preset-cancel') write(email, `${booth(email, machine)}: huỷ cài đặt đang chờ`)
    if (route === 'POST /api/admin/web-password' || route === 'POST /api/admin/web-open') {
      const e = albums.events().find((x) => x.id === b.id)
      if (e) write(e.email, `Album "${e.title}": ${route.endsWith('web-open') ? 'mở xem' : b.password ? 'đặt mật khẩu tải tất cả' : 'tắt tải tất cả'}`)
    }
    if (route === 'POST /api/admin/update') write(email, `Tài khoản ${email}: ${b.removeMachine ? `gỡ máy ${String(b.removeMachine).slice(0, 60)}` : typeof b.disabled === 'boolean' ? (b.disabled ? 'khoá' : 'mở khoá') : 'sửa'}`)
  }

  let lastGood = ''
  const checkAdmin = (req) => {
    const h = req.headers.authorization ?? ''
    const pw = h.replace(/^Bearer /, '')
    if (cfg.adminHash) {
      // Dò mật khẩu cố ý chậm (scrypt); trang quản lý hỏi nhiều lần mỗi giây nên nhớ lại lần đúng gần nhất.
      const seen = sha(cfg.adminHash + pw)
      if (seen === lastGood) return true
      const ok = pw.length > 0 && pwOk(pw, cfg.adminHash)
      if (ok) lastGood = seen
      return ok
    }
    const given = Buffer.from(pw)
    const want = Buffer.from(opts.adminPassword ?? '')
    return want.length > 0 && given.length === want.length && crypto.timingSafeEqual(given, want)
  }

  /** Trang quản lý hiện nội dung do booth của người khác gửi lên: chỉ chạy đúng đoạn mã của trang, chữ lạ có lọt vào cũng không chạy được. */
  function adminHtml(res, company) {
    const nonce = crypto.randomBytes(12).toString('base64')
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy': `default-src 'none'; img-src 'self' data: blob:; connect-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
    })
    res.end(adminPage(company, nonce))
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x')
    const send = (status, obj) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(obj))
    }
    const host = hostOf(req.headers.host)
    if (req.method === 'GET' && url.pathname === '/api/guest-check') return send(200, { token: guestToken })
    const toUpload = ['GET', 'POST'].includes(req.method) && url.pathname.startsWith('/u/')
    const wish = ['GET', 'POST'].includes(req.method) && /^\/m\/[\w-]{22}$/.test(url.pathname)
    const unlock = req.method === 'POST' ? /^\/e\/([^/]+)\/(key|trash)$/.exec(url.pathname) : null
    const selfie = req.method === 'POST' ? /^\/e\/([\w-]{22})\/faces$/.exec(url.pathname) : null
    const customer = ['GET', 'POST'].includes(req.method) ? /^\/k\/([\w-]{22})(\/faces)?$/.exec(url.pathname) : null
    const allFaces = req.method === 'POST' && customer?.[2] ? customer[1] : null
    if (photos.owns(url.pathname)) return photos.handle(req, res, url, send)
    if (shows.owns(url.pathname)) return shows.handle(req, res, url, send)
    // Tên miền của khách chỉ mở trang ảnh và trang gửi ảnh, không mở trang quản lý hay đường của booth.
    if (isGuestHost(host) && !(req.method === 'GET' && /^\/[ae]\//.test(url.pathname)) && !toUpload && !wish && !unlock && !selfie && !customer) return albums.nothing(res)
    if (toUpload) return guestUpload(req, res, url, send)
    if (wish) return guestWish(req, res, url, send)
    if (customer && !customer[2] && req.method === 'GET') return albums.serveCustomer(customer[1], photos.customerName(customer[1]), res)
    if (selfie || allFaces) {
      res.setHeader('cache-control', 'no-store')
      const events = selfie ? [selfie[1]].filter(faces.ready) : photos.customerName(allFaces) ? albums.customerEvents(allFaces).filter((e) => e.faces).map((e) => e.id) : []
      if (!events.length) return send(404, { error: 'Album này không bật tìm theo khuôn mặt.' })
      if (url.searchParams.get('dong-y') !== '1') return send(400, { error: 'Cần đồng ý trước khi gửi ảnh khuôn mặt.' })
      const image = await readBody(req, SELFIE_MAX)
      return image?.length ? send(...(await faces.searchAll(events, image))) : send(413, { error: 'Ảnh quá lớn.' })
    }
    if (unlock) {
      const text = await readBody(req, 80000)
      let b = {}
      try {
        b = Object(JSON.parse(text.toString('utf8')))
      } catch {
        /* nội dung sai: coi như chưa nhập mật khẩu */
      }
      return send(...(unlock[2] === 'key' ? await albums.unlock(unlock[1], b) : albums.erase(unlock[1], b)))
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/admin')) {
      return adminHtml(res, false)
    }
    if (req.method === 'GET' && url.pathname === '/cong-ty') {
      return adminHtml(res, true)
    }
    if (req.method === 'GET' && /^\/e\/[^/]+\/zip$/.test(url.pathname)) return albums.zip(url.pathname.split('/')[2], url, res)
    if (req.method === 'GET' && url.pathname.startsWith('/e/')) return albums.serveEvent(url, res)
    if (req.method === 'GET' && url.pathname.startsWith('/a/')) return albums.serve(url, res)
    if (req.method === 'GET' && url.pathname === '/api/health') return send(200, { ok: true })

    // Bản cập nhật mới nhất cho một nền tảng (manifest kèm chữ ký; app tự kiểm chữ ký).
    if (req.method === 'GET' && url.pathname === '/api/update') {
      const platform = url.searchParams.get('platform') ?? ''
      if (!PLATFORM_RE.test(platform)) return send(400, { error: 'Sai nền tảng.' })
      try {
        return send(200, JSON.parse(fs.readFileSync(path.join(updatesDir, `latest-${platform}.json`), 'utf8')))
      } catch {
        return send(404, { error: 'Chưa có bản cập nhật.' })
      }
    }
    if (req.method === 'GET' && url.pathname.startsWith('/updates/')) {
      const name = decodeURIComponent(url.pathname.slice('/updates/'.length))
      const file = path.join(updatesDir, name)
      if (!FILE_RE.test(name) || !fs.existsSync(file)) return send(404, { error: 'Không tìm thấy.' })
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': fs.statSync(file).size })
      return fs.createReadStream(file).pipe(res)
    }
    // Phát hành bản mới: thân là file zip, header x-manifest (base64 JSON) + x-signature ký bằng khoá bí mật.
    if (req.method === 'POST' && url.pathname === '/api/release') {
      try {
        const manifestB64 = String(req.headers['x-manifest'] ?? '')
        const sig = Buffer.from(String(req.headers['x-signature'] ?? ''), 'base64url')
        const body = Buffer.from(manifestB64, 'base64url')
        if (!crypto.verify(null, body, publicKey, sig)) return send(401, { error: 'Sai chữ ký phát hành.' })
        const m = JSON.parse(body.toString('utf8'))
        if (!PLATFORM_RE.test(m.platform) || !FILE_RE.test(m.file) || Math.abs(now() - m.date) > 3600000) return send(400, { error: 'Manifest không hợp lệ.' })
        fs.mkdirSync(updatesDir, { recursive: true })
        const tmp = path.join(updatesDir, m.file + '.part')
        const hash = crypto.createHash('sha256')
        let size = 0
        await new Promise((resolve, reject) => {
          const out = fs.createWriteStream(tmp)
          req.on('data', (c) => {
            hash.update(c)
            size += c.length
          })
          req.pipe(out)
          out.on('finish', resolve)
          out.on('error', reject)
          req.on('error', reject)
        })
        if (hash.digest('hex') !== m.sha256 || size !== m.size) {
          fs.rmSync(tmp, { force: true })
          return send(400, { error: 'File tải lên bị lỗi (sai mã kiểm tra).' })
        }
        fs.renameSync(tmp, path.join(updatesDir, m.file))
        fs.writeFileSync(path.join(updatesDir, `latest-${m.platform}.json`), JSON.stringify({ manifest: manifestB64, signature: sig.toString('base64url') }))
        // Giữ 3 bản gần nhất cho mỗi nền tảng.
        const old = fs.readdirSync(updatesDir).filter((f) => FILE_RE.test(f) && f.includes(m.platform)).map((f) => [f, fs.statSync(path.join(updatesDir, f)).mtimeMs]).sort((a, b) => b[1] - a[1]).slice(3)
        for (const [f] of old) fs.rmSync(path.join(updatesDir, f), { force: true })
        return send(200, { ok: true, version: m.version })
      } catch (e) {
        return send(500, { error: 'Lỗi phát hành: ' + (e?.message ?? e) })
      }
    }
    const route = `${req.method} ${url.pathname}`
    const fn = Object.hasOwn(api, route) ? api[route] : Object.hasOwn(raw, route) ? raw[route] : null
    if (!fn) return send(404, { error: 'Không tìm thấy.' })
    // Yêu cầu từ trang của công ty mua: chỉ dùng quyền của phiên đó, kể cả khi máy đang gọi là máy chính.
    let scope = null
    if (/^Company /.test(req.headers.authorization ?? '') && url.pathname.startsWith('/api/admin/') || (url.pathname.startsWith('/api/company/') && url.pathname !== '/api/company/login')) {
      scope = companies.session(companyToken(req))
      if (!scope) return send(401, { error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại.' })
      if (url.pathname.startsWith('/api/admin/') && !Object.hasOwn(COMPANY_MAY, route)) return send(403, { error: 'Việc này chỉ chủ phần mềm làm được.' })
      if (scope.must && !['/api/company/password', '/api/company/logout'].includes(url.pathname)) return send(403, { error: 'Hãy đổi mật khẩu tạm trước.', must: true })
    }
    const allowed = (b) => !scope || !Object.hasOwn(COMPANY_MAY, route) || COMPANY_MAY[route](scope, b, url)
    const viaApp = !scope && (url.pathname.startsWith('/api/admin/') || url.pathname === '/api/setup') ? managerOf(req) : null
    if (url.pathname.startsWith('/api/admin/') && !viaApp && !scope) {
      if (lockout.locked(req)) return send(429, { error: 'Nhập sai mật khẩu quá nhiều lần. Đợi 15 phút rồi thử lại.' })
      if (!checkAdmin(req)) {
        lockout.fail(req)
        return send(401, { error: 'Sai mật khẩu quản lý.' })
      }
      lockout.ok(req)
    }
    if (viaApp && Object.hasOwn(raw, route) && needsPassword(url.pathname, {})) return send(403, { error: 'Việc này cần mật khẩu: mở trang quản lý bằng trình duyệt.' })
    if (Object.hasOwn(raw, route)) return allowed({}) ? fn(req, res, url, send, scope) : send(...NOT_YOURS)
    let body = {}
    if (req.method === 'POST') {
      // Tình trạng booth và nội dung sự kiện, khung dài hơn các lệnh khác.
      const text = await readBody(req, ['/api/remote/poll', '/api/admin/booth-command', '/api/admin/presets'].includes(url.pathname) ? 100000 : 10000)
      if (!text) return send(413, { error: 'Quá lớn.' })
      try {
        body = JSON.parse(text.toString('utf8') || '{}')
      } catch {
        return send(400, { error: 'JSON sai.' })
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'JSON sai.' })
    // Đọc thân có thể lâu: trong lúc đó công ty có thể vừa bị khoá hoặc mật khẩu vừa được cấp lại.
    if (scope && !companies.session(companyToken(req))) return send(401, { error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại.' })
    if (!allowed(body)) return send(...NOT_YOURS)
    if (viaApp && needsPassword(url.pathname, body)) return send(403, { error: 'Việc này cần mật khẩu: mở trang quản lý bằng trình duyệt.' })
    try {
      const [status, out] = await fn(body, viaApp, req, scope)
      if (status === 200) audit(route, body, scope)
      if (status === 200 && /^\/api\/(remote|web|ai|license)\//.test(url.pathname)) noteBoothHost(host)
      send(status, out)
    } catch (e) {
      console.error(e)
      send(500, { error: 'Lỗi máy chủ: ' + (e?.message ?? e) })
    }
  }
  /** Xoá ảnh của booth có đặt số ngày giữ ảnh, khi hết hạn. */
  handle.sweep = () => {
    inboxes.sweep()
    ai.sweep()
    return Promise.all([presets.sweep(), albums.sweep(), measure()])
  }
  /** Quét ảnh mới của các sự kiện đang bật tìm theo khuôn mặt. */
  handle.faces = faces.kick
  /** Làm tiếp các lần lấy ảnh từ Drive còn dở khi máy chủ khởi động lại. */
  handle.drive = drive.resume
  /** Lần đầu chạy bản có phần giữ mát thì tạm dừng sẵn việc chạy nền. */
  handle.firstHold = () => cfg.hold === undefined && calm.hold(true)
  handle.stop = faces.stop
  return handle
}

export function listen(handler, port) {
  // Booth rớt mạng giữa lúc gửi ảnh, ổ đĩa lỗi...: chỉ hỏng yêu cầu đó, không được làm tắt cả máy chủ.
  const srv = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((e) => {
      if (!res.destroyed) console.error(e)
      if (res.headersSent) return res.destroy()
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: 'Lỗi máy chủ.' }))
    })
  })
  return new Promise((resolve) => srv.listen(port, () => resolve(srv)))
}
