// Trang quản lý ảnh sự kiện (/anh): chủ phần mềm xem, tải, xoá ảnh của mọi sự kiện; khách chỉ xem và tải ảnh của sự kiện mình.
// Nhân viên tạo sự kiện không có booth và tải ảnh chụp thường lên để gửi khách, không thấy ảnh của booth.
// Freelancer là nhân viên có `limited`: chỉ thấy và tải ảnh lên các sự kiện được giao, không tạo hay sửa sự kiện.
// Đăng nhập ở đây chỉ có quyền với ảnh, không vào được trang quản lý /admin hay các booth.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { messagePage } from './album-page.mjs'
import { sendHtml } from './albums.mjs'
import { photosPage } from './photos-page.mjs'
import { createLockout } from './remote.mjs'

const DAY = 86400000
/** Tên đăng nhập của chủ phần mềm; mật khẩu là mật khẩu quản lý. */
const OWNER = 'admin'
const NAME_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/
const PASSWORD_MIN = 8
const SESSIONS_MAX = 20
const EVENTS_MAX = 50
/** Sai mật khẩu tính theo từng tên, thêm vào phần khoá theo địa chỉ mạng. */
const WRONG_MAX = 30
const WRONG_LOCK = 15 * 60000
/** Ảnh gửi lên theo từng đoạn, để mạng yếu không phải gửi lại từ đầu và không vướng giới hạn của Cloudflare. */
const CHUNK_MAX = 9e6
const ZIP_LIFE = 2 * 3600000

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const random = () => crypto.randomBytes(24).toString('base64url')
const cleanName = (v) => String(v ?? '').trim().toLowerCase().slice(0, 60)

/**
 * opts: db, now(), albums, hashPw(), pwOk(), readBody(), ownerOk(mật khẩu), ownerMark() đổi khi mật khẩu quản lý đổi,
 * hidden(email) tài khoản booth không hiện ở đây, boothName(email, machine), guestUrl().
 */
export function createPhotos({ db, now, albums, faces, drive, calm, hashPw, pwOk, readBody, ownerOk, ownerMark, hidden, boothName, guestUrl, appDir = import.meta.dirname }) {
  const data = (db.data.photos ??= { accounts: {}, owner: [] })
  /** Khách hàng có nhiều sự kiện: { mã: { name, createdAt } }. Mã khó đoán vì là link chung /k/<mã>. */
  const customers = (data.customers ??= {})
  const { accounts } = data
  const account = (name) => (Object.hasOwn(accounts, name) ? accounts[name] : null)
  const lockout = createLockout({ now })
  const wrong = new Map()
  const zips = new Map()
  // Tên không có thật cũng băm một lần, để thời gian trả lời không cho biết tên nào có.
  const nobody = hashPw(random())

  // ---- Quyền ----
  /** Mã album hiện tại nếu người này được xem, null nếu không. */
  const isUp = (id) => albums.summary(id)?.up === true
  function open(who, id) {
    const cur = albums.current(String(id ?? ''))
    if (!cur || hidden(albums.eventOwner(cur))) return null
    if (who.owner) return cur
    // Đọc quyền từ tài khoản mỗi lần, nên đổi sự kiện được giao là có hiệu lực ngay với người đang đăng nhập.
    const a = account(who.name)
    if (!a || (a.role === 'staff' && !isUp(cur))) return null
    return (a.role === 'staff' && !a.limited) || a.events.some((x) => albums.current(x) === cur) ? cur : null
  }
  function session(req) {
    const token = /^Photos ([\w-]{20,100})$/.exec(req.headers.authorization ?? '')?.[1]
    if (!token) return null
    const h = sha(token)
    const live = (s) => s.h === h && s.exp > now()
    if (data.owner.some((s) => live(s) && s.mark === ownerMark())) return { owner: true, name: OWNER, h }
    for (const [name, a] of Object.entries(accounts)) if (a.sessions.some(live)) return { owner: false, staff: a.role === 'staff', limited: a.limited === true, name, h }
    return null
  }
  /** Quá số lần cho phép thì trả về true. */
  function blocked(name) {
    const w = wrong.get(name)
    if (w && now() - w.at >= WRONG_LOCK) wrong.delete(name)
    return (wrong.get(name)?.n ?? 0) >= WRONG_MAX
  }
  function login(b, req) {
    const name = cleanName(b.name)
    const password = String(b.password ?? '').slice(0, 200)
    if (lockout.locked(req) || blocked(name)) return [429, { error: 'Nhập sai quá nhiều lần. Đợi 15 phút rồi thử lại.' }]
    const a = account(name)
    const ok = name === OWNER ? password.length > 0 && ownerOk(password) : pwOk(password, a?.pw ?? nobody) && Boolean(a)
    if (!ok) {
      lockout.fail(req)
      if (wrong.size > 1000) for (const [k, x] of wrong) if (now() - x.at >= WRONG_LOCK) wrong.delete(k)
      wrong.set(name, { n: (wrong.get(name)?.n ?? 0) + 1, at: now() })
      return [401, { error: 'Sai tên đăng nhập hoặc mật khẩu.' }]
    }
    lockout.ok(req)
    wrong.delete(name)
    const token = random()
    const s = { h: sha(token), exp: now() + (b.keep === true ? 30 : 1) * DAY }
    const add = (list, x) => [...list.filter((y) => y.exp > now()), x].slice(-SESSIONS_MAX)
    if (a) Object.assign(a, { sessions: add(a.sessions, s), lastLogin: now() })
    else data.owner = add(data.owner, { ...s, mark: ownerMark() })
    db.save()
    return [200, { token }]
  }

  const info = (id, who) => {
    const s = albums.summary(id)
    const { email, machine, customer, ...rest } = s
    // Link chung mở được mọi sự kiện của khách hàng, nên chỉ người quản lý mọi sự kiện tự tạo mới thấy.
    const e = { ...rest, ...(who.owner || (who.staff && !who.limited) ? { customer: customerView(customer) } : {}), link: `${guestUrl()}/e/${id}` }
    return who.owner ? { ...e, booth: boothName(email, machine) } : e
  }
  const accountView = ([name, a]) => ({ name, staff: a.role === 'staff', limited: a.limited === true, person: a.person ?? '', createdAt: a.createdAt, lastLogin: a.lastLogin ?? 0, events: [...new Set(a.events.map((x) => albums.current(x)).filter(Boolean))].map((id) => ({ id, title: albums.summary(id).title })) })
  const idList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])
  const NO_EVENT = [404, { error: 'Không tìm thấy sự kiện này.' }]

  /** Tạo tài khoản khách, freelancer hoặc nhân viên, đổi mật khẩu, đổi sự kiện được xem, hoặc xoá. */
  function saveAccount(b) {
    const name = cleanName(b.name)
    const a = account(name)
    if (b.action === 'remove') {
      if (!a) return [404, { error: 'Không có tài khoản này.' }]
      delete accounts[name]
      db.save()
      return [200, { ok: true }]
    }
    if (b.action === 'create') {
      if (!NAME_RE.test(name)) return [400, { error: 'Tên đăng nhập cần 3 đến 40 ký tự: chữ không dấu, số, dấu chấm hoặc gạch nối.' }]
      if (name === OWNER || a) return [409, { error: 'Tên đăng nhập này đã có, hãy chọn tên khác.' }]
    } else if (!a) return [404, { error: 'Không có tài khoản này.' }]
    const next = { ...(a ?? { createdAt: now(), sessions: [] }) }
    if (b.action === 'create' || b.password) {
      const password = String(b.password ?? '')
      if (password.length < PASSWORD_MIN || password.length > 100) return [400, { error: `Mật khẩu cần ít nhất ${PASSWORD_MIN} ký tự.` }]
      Object.assign(next, { pw: hashPw(password), sessions: [] })
    }
    if (b.action === 'create' && b.staff === true) Object.assign(next, { role: 'staff', events: [] })
    const staff = next.role === 'staff'
    // `limited` không gửi lên thì giữ như cũ, để đổi mật khẩu không vô tình mở thêm quyền.
    if (staff && b.limited !== undefined) next.limited = b.limited === true
    if (staff ? next.limited && (b.limited !== undefined || b.events) : b.action === 'create' || b.events) {
      const events = [...new Set(idList(b.events).map((id) => open({ owner: true }, id)).filter((id) => id && (!staff || isUp(id))))]
      // Người có lịch trong RonManager được để trống: tài khoản đó vào xem lịch, chưa được giao sự kiện nào.
      if ((!events.length && !(staff && next.person)) || events.length > EVENTS_MAX) return [400, { error: staff ? `Chọn từ 1 đến ${EVENTS_MAX} sự kiện chụp thường để giao cho freelancer.` : 'Chọn ít nhất một sự kiện cho khách xem.' }]
      next.events = events
    } else if (staff && !next.limited) next.events = []
    accounts[name] = next
    db.save()
    return [200, { ok: true }]
  }

  /** Nhân viên và freelancer dùng chung tài khoản này để xem lịch của mình trong RonManager (/show). `person` là tên trong lịch, chủ phần mềm gắn. */
  const crew = {
    list: () => Object.entries(accounts).filter(([, a]) => a.role === 'staff').map(([login, a]) => ({ login, name: a.person ?? '', limited: a.limited === true, lastLogin: a.lastLogin ?? 0 })).sort((a, b) => !a.name - !b.name || (a.name || a.login).localeCompare(b.name || b.login, 'vi')),
    person: (login) => (account(login)?.role === 'staff' && account(login).person) || '',
    save(b) {
      const login = cleanName(b.login)
      const a = account(login)
      if (b.action !== 'create' && a?.role !== 'staff') return [404, { error: 'Không có tài khoản này.' }]
      if (b.action === 'remove') {
        delete a.person
        db.save()
        return [200, { ok: true }]
      }
      const person = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
      if (!person) return [400, { error: 'Hãy chọn nhân sự.' }]
      if (b.action === 'create') {
        if (!NAME_RE.test(login)) return [400, { error: 'Tên đăng nhập cần 3 đến 40 ký tự: chữ không dấu, số, dấu chấm hoặc gạch nối.' }]
        if (login === OWNER || a) return [409, { error: a?.role === 'staff' ? 'Trang ảnh đã có tài khoản này. Hãy bấm Cho xem lịch ở tài khoản đó.' : 'Tên đăng nhập này đã có, hãy chọn tên khác.' }]
      }
      const password = String(b.password ?? '')
      if ((!a || password) && (password.length < PASSWORD_MIN || password.length > 100)) return [400, { error: `Mật khẩu cần ít nhất ${PASSWORD_MIN} ký tự.` }]
      accounts[login] = { ...(a ?? { createdAt: now(), role: 'staff', limited: true, events: [] }), person, ...(password ? { pw: hashPw(password), sessions: [] } : {}) }
      db.save()
      return [200, { ok: true }]
    },
    /** Tài khoản từng tạo riêng trong RonManager chuyển sang đây, giữ nguyên mật khẩu. Trùng tên với tài khoản khách thì thêm đuôi. */
    adopt(old) {
      for (const [name, x] of Object.entries(old)) {
        const a = account(name)
        if (a?.role === 'staff') a.person ??= x.name
        else {
          let login = name
          for (let i = 1; login === OWNER || account(login); i++) login = `${name.slice(0, 34)}-lich${i > 1 ? i : ''}`
          accounts[login] = { createdAt: x.createdAt ?? now(), role: 'staff', limited: true, events: [], person: x.name, pw: x.pw, sessions: [] }
        }
      }
      db.save()
    }
  }

  const customerName = (id) => (Object.hasOwn(customers, id) ? customers[id].name : '')
  const customerView = (id) => (customerName(id) ? { id, name: customerName(id), link: `${guestUrl()}/k/${id}` } : undefined)
  const sameName = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
  /** Mã của khách hàng tên này, chưa có thì tạo. Tên trống thì trả về chuỗi trống. */
  function customerId(v) {
    const name = cleanTitle(v)
    if (!name) return ''
    const old = Object.keys(customers).find((id) => sameName(customers[id].name, name))
    if (old) return old
    const id = crypto.randomBytes(16).toString('base64url')
    customers[id] = { name, createdAt: now() }
    db.save()
    return id
  }
  const cleanTitle = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 150)
  const api = {
    async 'POST logout'(_b, who) {
      if (who.owner) data.owner = data.owner.filter((s) => s.h !== who.h)
      else accounts[who.name].sessions = accounts[who.name].sessions.filter((s) => s.h !== who.h)
      db.save()
      return [200, { ok: true }]
    },
    async 'GET events'(_b, who) {
      const ids = who.owner || (who.staff && !who.limited) ? albums.events().filter((e) => (who.staff ? e.up : !hidden(e.email))).map((e) => e.id) : [...new Set(account(who.name).events.map((x) => open(who, x)).filter(Boolean))]
      const canDrive = who.owner || (who.staff && !who.limited)
      const events = ids.map((id) => ({ ...info(id, who), ...(canDrive ? { drive: drive.brief(id), faces: faces.ready(id) } : {}) })).sort((a, b) => (b.last || b.createdAt) - (a.last || a.createdAt))
      return [200, { owner: who.owner, staff: who.staff === true, limited: who.limited === true, name: who.name, person: who.owner ? '' : crew.person(who.name), events, ...(who.owner || who.staff ? { room: albums.uploadRoom() } : {}), ...(canDrive ? { driveReady: drive.ready(), driveKind: drive.kind() } : {}), ...(who.owner ? { calm: { ...calm.look(), scan: faces.busy() } } : {}) }]
    },
    async 'POST shots'(b, who) {
      const id = open(who, b.event)
      if (!id) return NO_EVENT
      const day = /^\d{4}-\d\d-\d\d$/.test(b.day) ? b.day : ''
      return [200, { event: info(id, who), faces: faces.info(id), ...(who.owner || (who.staff && !who.limited) ? { drive: drive.info(id) } : {}), ...(await albums.shots(id, { day, skip: Math.max(0, Math.floor(Number(b.skip)) || 0) })) }]
    },
    /** Tạo link tải tạm: trình duyệt tải file lớn bằng link thường nên không gửi kèm được phiên đăng nhập. */
    async 'POST zip'(b, who) {
      const id = open(who, b.event)
      if (!id) return NO_EVENT
      const ids = b.ids === undefined ? null : new Set(idList(b.ids))
      const parts = await albums.pack(id, ids)
      if (!parts.length) return [404, { error: 'Không có ảnh nào để tải.' }]
      for (const [k, z] of zips) if (z.exp <= now()) zips.delete(k)
      const key = random()
      zips.set(key, { who, event: id, ids, exp: now() + ZIP_LIFE })
      return [200, { key, parts }]
    }
  }
  /** Chủ phần mềm và nhân viên. open() chỉ cho nhân viên các sự kiện tự tạo. */
  const LIMITED = [403, { error: 'Tài khoản này chỉ tải ảnh lên sự kiện được giao. Hãy nhờ người quản lý làm việc này.' }]
  const staffApi = {
    /** Sự kiện không có booth: tạo, đổi tên, xoá khi đã hết ảnh. */
    async 'POST event'(b, who) {
      if (who.limited) return LIMITED
      if (b.action === 'time') {
        const id = open(who, b.event)
        return id && albums.showTime(id, b.on === true) ? [200, { ok: true }] : NO_EVENT
      }
      const title = cleanTitle(b.title)
      if (b.action !== 'remove' && !title) return [400, { error: 'Hãy đặt tên sự kiện.' }]
      if (b.action === 'create') return [200, { id: albums.createEvent(title, customerId(b.customer)) }]
      const id = open(who, b.event)
      if (!id) return NO_EVENT
      if (b.action === 'remove') return albums.removeEvent(id)
      return albums.renameEvent(id, title, b.customer === undefined ? undefined : customerId(b.customer)) ? [200, { ok: true }] : [409, { error: 'Tên sự kiện này do booth đặt, hãy đổi trên booth.' }]
    },
    /** Mật khẩu để khách tải tất cả và xoá ảnh trong link album. */
    async 'POST password'(b, who) {
      if (who.limited) return LIMITED
      const id = open(who, b.event)
      if (!id) return NO_EVENT
      if (!isUp(id)) return [409, { error: 'Mật khẩu của album này đặt trên booth hoặc ở trang quản lý.' }]
      const password = String(b.password ?? '').trim()
      return password ? albums.password(null, id, password) : [400, { error: 'Hãy nhập mật khẩu.' }]
    },
    async 'POST upload-start'(b, who) {
      const id = open(who, b.event)
      return id ? albums.uploadStart(id, b) : NO_EVENT
    },
    /** Lấy ảnh từ link thư mục Google Drive, chạy ở nền trên máy chủ. */
    async 'POST drive'(b, who) {
      if (who.limited) return LIMITED
      const id = open(who, b.event)
      if (!id) return NO_EVENT
      if (!isUp(id)) return [409, { error: 'Chỉ lấy ảnh vào được sự kiện bạn tự tạo.' }]
      return b.action === 'stop' ? drive.stop(id) : drive.start(id, b.links ?? b.link)
    },
    /** Dán nhiều link: mỗi link một sự kiện, hoặc gộp vào một sự kiện có tên `title`. */
    async 'POST drive-many'(b, who) {
      return who.limited ? LIMITED : drive.many(b.links, cleanTitle(b.title), customerId(b.customer))
    },
    async 'POST customer'(b, who) {
      if (who.limited) return LIMITED
      const [id, name] = [String(b.id ?? ''), cleanTitle(b.name)]
      if (!customerName(id)) return [404, { error: 'Không tìm thấy khách hàng này.' }]
      if (!name) return [400, { error: 'Hãy nhập tên khách hàng.' }]
      if (Object.keys(customers).some((x) => x !== id && sameName(customers[x].name, name))) return [409, { error: 'Đã có khách hàng tên này.' }]
      customers[id].name = name
      db.save()
      return [200, { ok: true }]
    },
    async 'POST trash'(b, who) {
      const id = open(who, b.event)
      return id ? [200, { count: albums.trash(id, idList(b.ids)) }] : NO_EVENT
    }
  }
  const ownerApi = {
    /** Tạm dừng hoặc chạy tiếp mọi việc chạy nền: tải Google Drive và quét khuôn mặt. */
    async 'POST calm'(b) {
      calm.hold(b.hold === true)
      if (b.hold !== true) faces.kick()
      return [200, { ok: true }]
    },
    async 'POST drive-key'(b) {
      return drive.saveKey(b.key)
    },
    /** Bật hoặc tắt tìm theo khuôn mặt. Bật cần xác nhận khách trong ảnh đã được báo và đồng ý. */
    async 'POST faces'(b, who) {
      const id = open(who, b.event)
      if (!id) return NO_EVENT
      if (b.on === true && b.agreed !== true) return [400, { error: 'Hãy xác nhận khách đã được báo và đồng ý.' }]
      return faces.turn(id, b.on === true, who.name)
    },
    async 'GET trash'() {
      return [200, { items: albums.trashed() }]
    },
    async 'POST restore'(b) {
      return [200, { count: albums.restore(idList(b.ids)) }]
    },
    async 'POST purge'(b) {
      return [200, { count: albums.purge(idList(b.ids)) }]
    },
    async 'GET accounts'() {
      return [200, { accounts: Object.entries(accounts).map(accountView).sort((a, b) => b.createdAt - a.createdAt) }]
    },
    async 'POST accounts'(b) {
      return saveAccount(b)
    }
  }

  return {
    customerName,
    session,
    login,
    crew,
    owns: (p) => p === '/anh' || p === '/anh/zip' || p === '/anh/app.json' || p === '/anh/app.apk' || p.startsWith('/api/photos/'),
    async handle(req, res, url, send) {
      res.setHeader('cache-control', 'no-store')
      if (url.pathname === '/anh') return req.method === 'GET' ? sendHtml(res, 200, photosPage) : send(405, { error: 'Không dùng được.' })
      // App Android tự hỏi bản mới và tải ở đây. Điện thoại chỉ nhận bản ký cùng khoá với bản đang cài.
      if (url.pathname.startsWith('/anh/app.')) {
        const json = url.pathname.endsWith('.json')
        const body = await fs.promises.readFile(path.join(appDir, json ? 'app-android.json' : 'app-android.apk')).catch(() => null)
        if (req.method !== 'GET' || !body) return send(404, { error: 'Chưa có bản app nào.' })
        res.writeHead(200, { 'content-type': json ? 'application/json' : 'application/vnd.android.package-archive', 'content-length': body.length, 'x-content-type-options': 'nosniff', ...(!json && { 'content-disposition': 'attachment; filename="RonBooth-May-Anh.apk"' }) })
        return res.end(body)
      }
      if (url.pathname === '/anh/zip') {
        const say = (status, title, text) => sendHtml(res, status, () => messagePage(title, text))
        const z = zips.get(url.searchParams.get('k') ?? '')
        const id = z && z.exp > now() && (z.who.owner || account(z.who.name)) ? open(z.who, z.event) : null
        if (req.method !== 'GET' || !id) return say(403, 'Link tải đã hết hạn', 'Hãy quay lại trang ảnh sự kiện rồi bấm tải lại.')
        return albums.sendPack(id, z.ids, Number(url.searchParams.get('p')), res, say)
      }
      const name = `${req.method} ${url.pathname.slice('/api/photos/'.length)}`
      const who = session(req)
      if (name !== 'POST login' && !who) return send(401, { error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại.' })
      if (name === 'GET trash-pic' && who.owner) {
        const pic = albums.trashPic(url.searchParams.get('id') ?? '')
        if (!pic) return send(404, { error: 'Không tìm thấy ảnh.' })
        res.writeHead(200, { 'content-type': pic.type, 'x-content-type-options': 'nosniff' })
        return fs.createReadStream(pic.file).on('error', () => res.destroy()).pipe(res)
      }
      if (name === 'POST upload') {
        if (!who.owner && !who.staff) return send(403, { error: 'Tài khoản này không được làm việc này.' })
        const q = (k) => url.searchParams.get(k) ?? ''
        const chunk = await readBody(req, CHUNK_MAX)
        if (!chunk?.length) return send(413, { error: 'Đoạn ảnh trống hoặc quá lớn.' })
        // Đọc thân có thể lâu: trong lúc đó tài khoản có thể vừa bị xoá.
        const id = session(req) ? open(who, q('event')) : null
        return send(...(id ? albums.uploadChunk(id, q('id'), q('file'), Number(q('at')) || 0, chunk) : NO_EVENT))
      }
      let body = {}
      if (req.method === 'POST') {
        const text = await readBody(req, who ? 1e6 : 2000)
        if (!text) return send(413, { error: 'Quá lớn.' })
        try {
          body = JSON.parse(text.toString('utf8') || '{}')
        } catch {
          body = null
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'JSON sai.' })
      }
      if (name === 'POST login') return send(...login(body, req))
      if (Object.hasOwn(api, name)) return send(...(await api[name](body, who)))
      if (Object.hasOwn(staffApi, name)) return who.owner || who.staff ? send(...(await staffApi[name](body, who))) : send(403, { error: 'Tài khoản này không được làm việc này.' })
      if (!Object.hasOwn(ownerApi, name)) return send(404, { error: 'Không tìm thấy.' })
      if (!who.owner) return send(403, { error: 'Việc này chỉ tài khoản chính làm được.' })
      return send(...(await ownerApi[name](body, who)))
    }
  }
}
