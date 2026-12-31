// Trang tải ảnh cho khách: booth đưa ảnh của từng lượt chụp lên đây, khách quét mã QR là mở được bằng 4G.
// Mỗi lượt có một mã ngẫu nhiên 128 bit do booth tạo, không có trang nào liệt kê các mã. Ảnh không tự hết hạn,
// trừ khi booth có đặt số ngày giữ ảnh.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline as pipe, Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { albumPage, customerPage, eventPage, messagePage, waitScript } from './album-page.mjs'
import { folderName, vnTime } from './guest-files.mjs'
import { jpegSize } from './inbox.mjs'
import { zipSize, zipStream } from './zip.mjs'

const DAY = 86400000
const ID_RE = /^[A-Za-z0-9_-]{22}$/
const NAME_RE = /^(ronbooth\.jpg|ronbooth-(gif|boomerang)\.gif|thumb\.jpg|anh-\d{1,2}\.jpg)$/
export const FILE_MAX = 30e6
const FILES_MAX = 25
/** Ảnh nhỏ do booth gửi kèm, chỉ dùng trong album cả sự kiện. */
const THUMB = 'thumb.jpg'
/** Ảnh tải lên ở trang /anh: ảnh vừa để xem trên màn hình, file gốc giữ nguyên để tải về. */
const VIEW = 'xem.jpg'
/** Dữ liệu khuôn mặt của lượt (faces.mjs). Không nằm trong danh sách ảnh nên không đường nào tải về được. */
const FACES = 'faces.bin'
const aside = (f) => f === THUMB || f === VIEW
export const ORIGINAL_MAX = 150e6
const SMALL_MAX = 6e6
/** Tải ảnh lên không được dùng tới phần này của ổ đĩa, để booth còn chỗ. */
const UPLOAD_FREE = 50e9
/** Ảnh tải dở quá chừng này thì bỏ. */
const UPLOAD_LIFE = 2 * DAY
/** File gốc lớn nên mỗi phần zip lớn hơn, để khách không phải tải quá nhiều phần. */
const ORIGINAL_PART = 2e9
/** Mật khẩu có sẵn của album tự tạo, để khách tải tất cả và xoá ảnh; đổi được ở trang /anh. */
export const DEFAULT_PASSWORD = '123456'
/** Số lượt chụp trên mỗi trang của album cả sự kiện. */
const PER_PAGE = 60
/** Chừa lại chừng này chỗ trống cho NAS. */
const FREE_MIN = 5e9
/** Còn ít hơn chừng này thì trang quản lý nhắc dọn ổ đĩa. */
const FREE_LOW = 100e9
/** Tải tất cả ảnh: chia thành nhiều file zip, để rớt mạng chỉ phải tải lại một phần. */
const PART_MAX = 500e6
const ZIPS_MAX = 4
const KEY_LIFE = 12 * 3600000
/** Khách chọn vài ảnh: tối đa mỗi lần, và số lựa chọn máy chủ nhớ cùng lúc. */
const PICK_MAX = 2000
const PICKS_MAX = 500
/** Chọn không quá chừng này thì gửi kèm tên từng ảnh, để điện thoại lưu thẳng từng ảnh. */
const PICK_ITEMS = 60
/** Nhập sai mật khẩu album: tính chung cho cả sự kiện, vì sau Cloudflare không phân biệt chắc chắn được từng người. */
const WRONG_MAX = 20
const WRONG_LOCK = 15 * 60000
/** Giữ lại dấu "đã hết hạn" (không còn ảnh) để khách quét lại mã cũ vẫn được báo đúng. */
const TOMBSTONE = 180 * DAY
/** Ảnh xoá ở trang quản lý ảnh nằm trong Thùng rác chừng này rồi mới mất hẳn. */
export const TRASH_KEEP = 30 * DAY
/** Số lượt mỗi lần tải của trang quản lý ảnh. */
const MANAGE_PAGE = 120
const SWEEP_EVERY = 3600000
/** Sau chừng này mà vẫn thiếu ảnh (vd. booth không tạo được GIF) thì trang thôi báo đang chờ. */
const WAIT_MAX = 30 * 60000

export const cleanTitle = (v) => String(v ?? '').trim().slice(0, 150)
export const cleanAccent = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#e8505b')

const head = { 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
/** Tên file có dấu; `plain` cho trình duyệt cũ. */
const attach = (plain, name) => `attachment; filename="${plain}"` + (name === plain ? '' : `; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`)
/** Gửi file rồi luôn đóng file, kể cả khi khách tắt trang giữa chừng (`.pipe` thì để file mở mãi, dồn lại tới lúc máy chủ không mở thêm được file nào). */
export const sendFile = (file, res) => void pipe(fs.createReadStream(file), res, () => undefined)
export function sendHtml(res, status, page) {
  const nonce = crypto.randomBytes(12).toString('base64')
  res.writeHead(status, {
    ...head,
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': `default-src 'none'; img-src 'self' blob:; connect-src 'self'; manifest-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  })
  res.end(page(nonce))
}

const isPng = (b) => b.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n'
const isImage = (name, b) => (name.endsWith('.png') ? isPng(b) : name.endsWith('.gif') ? b.subarray(0, 4).toString('latin1') === 'GIF8' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)

/**
 * opts: dir, eventsDir, now(), hashPw(), pwOk(), freeBytes() và partMax (đổi khi kiểm thử),
 * limited(email): tài khoản có mức dung lượng riêng (công ty mua) nên cần đếm, over(email): đã dùng hết mức đó.
 */
export function createAlbums({ dir, eventsDir, now, hashPw, pwOk, freeBytes, partMax = PART_MAX, limited = () => false, over = () => false }) {
  const free =
    freeBytes ??
    (() => {
      const s = fs.statfsSync(dir)
      return s.bavail * s.bsize
    })
  const room = () => {
    fs.mkdirSync(dir, { recursive: true })
    return free() >= FREE_MIN
  }
  const FULL = [507, { error: 'Ổ đĩa máy chủ sắp đầy, chưa nhận thêm ảnh.' }]
  const OVER = [507, { error: 'Công ty đã dùng hết dung lượng ảnh trên web. Liên hệ RonBooth để tăng thêm.' }]
  /** Số byte ảnh của từng tài khoản có mức dung lượng: đếm lại mỗi giờ, giữa hai lần thì cộng trừ theo từng ảnh. */
  let usage = new Map()
  const grow = (email, n) => {
    if (limited(email)) usage.set(email, Math.max(0, (usage.get(email) ?? 0) + n))
  }
  const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0
  const metaFile = (id) => path.join(dir, id, 'meta.json')
  const read = (id) => {
    try {
      return JSON.parse(fs.readFileSync(metaFile(id), 'utf8'))
    } catch {
      return null
    }
  }
  const write = (id, meta) => {
    fs.mkdirSync(path.join(dir, id), { recursive: true })
    fs.writeFileSync(metaFile(id) + '.tmp', JSON.stringify(meta))
    fs.renameSync(metaFile(id) + '.tmp', metaFile(id))
  }
  const has = (id, name) => fs.existsSync(path.join(dir, id, name))
  const dropFaces = (id) => fs.rmSync(path.join(dir, id, FACES), { force: true })
  const mine = (m, who) => m.email === who.email && m.machine === who.machine

  // ---- Album cả sự kiện: mỗi sự kiện một file, ghi các lượt chụp đã có ảnh trên web ----
  const eventFile = (id) => path.join(eventsDir, `${id}.json`)
  const readEvent = (id) => {
    try {
      return JSON.parse(fs.readFileSync(eventFile(id), 'utf8'))
    } catch {
      return null
    }
  }
  /**
   * Đọc album để khách dùng. Album tự tạo luôn có mật khẩu: chưa ai đặt thì là mật khẩu mặc định, trừ khi đã tắt (`off`).
   * Ghi lại ngay, vì chìa khoá tạm được ký bằng mật khẩu đã băm.
   */
  function guarded(id) {
    const e = ID_RE.test(id) ? readEvent(id) : null
    if (!e?.up || e.gone || e.dl || e.off) return e
    const next = { ...e, dl: hashPw(DEFAULT_PASSWORD), dflt: true }
    writeEvent(id, next)
    return next
  }
  const writeEvent = (id, e) => {
    fs.mkdirSync(eventsDir, { recursive: true })
    fs.writeFileSync(eventFile(id) + '.tmp', JSON.stringify(e))
    fs.renameSync(eventFile(id) + '.tmp', eventFile(id))
  }
  /** Tạo hoặc cập nhật tên, màu của album sự kiện. Trả về false nếu mã không dùng được cho booth này. */
  function keepEvent(who, b) {
    const id = String(b?.id ?? '')
    if (!ID_RE.test(id)) return false
    const old = readEvent(id)
    if (old && (old.gone || !mine(old, who))) return false
    const next = { items: [], createdAt: now(), ...old, email: who.email, machine: who.machine, title: cleanTitle(b.title), accent: cleanAccent(b.accent) }
    if (!old || old.title !== next.title || old.accent !== next.accent) writeEvent(id, next)
    return true
  }
  function dropItem(eventId, id) {
    const e = eventId && readEvent(eventId)
    if (e?.items?.some((x) => x.id === id)) writeEvent(eventId, { ...e, items: e.items.filter((x) => x.id !== id) })
  }
  /** Lượt chụp hiện trong album khi đã có ảnh nhỏ; lượt GIF không có ảnh nhỏ thì dùng chính ảnh GIF. */
  function addItem(id, m) {
    const e = m.event && readEvent(m.event)
    if (!e || e.gone || e.items.some((x) => x.id === id)) return
    const pic = m.files.includes(THUMB) ? THUMB : m.files[0]
    if (!has(id, pic)) return
    e.items.push({ id, pic, at: m.shotAt, ...(m.name ? { name: m.name } : {}), ...(m.endsAt ? { end: m.endsAt } : {}) })
    writeEvent(m.event, e)
  }

  /** Tỉ lệ rộng trên cao của ảnh nhỏ, để lưới album xếp sát nhau. Chỉ đọc file một lần rồi ghi vào album. */
  function shape(eventId, list) {
    const found = new Map()
    for (const x of list) if (x.r === undefined) {
      let size = null
      try {
        const fd = fs.openSync(path.join(dir, x.id, x.pic))
        try {
          const b = Buffer.alloc(65536)
          size = jpegSize(b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)))
        } finally {
          fs.closeSync(fd)
        }
      } catch {
        /* ảnh vừa bị xoá, hoặc file hỏng: dùng ô mặc định */
      }
      found.set(x.id, size?.width && size.height ? Math.round(Math.min(2, Math.max(0.5, size.width / size.height)) * 100) / 100 : 0.75)
    }
    if (found.size) {
      const e = readEvent(eventId)
      if (e?.items) writeEvent(eventId, { ...e, items: e.items.map((x) => (found.has(x.id) ? { ...x, r: found.get(x.id) } : x)) })
    }
    return list.map(({ id, pic, at, r }) => ({ id, pic, at, r: r ?? found.get(id) }))
  }

  // ---- Thùng rác: ảnh vẫn nằm trong thư mục của lượt, nhưng có dấu `gone` nên không đường nào mở được ----
  const trashFile = path.join(eventsDir, 'thung-rac.json')
  const readTrash = () => {
    try {
      return JSON.parse(fs.readFileSync(trashFile, 'utf8'))
    } catch {
      return []
    }
  }
  const writeTrash = (list) => {
    fs.mkdirSync(eventsDir, { recursive: true })
    fs.writeFileSync(trashFile + '.tmp', JSON.stringify(list))
    fs.renameSync(trashFile + '.tmp', trashFile)
  }
  const untrash = (ids) => {
    const [old, out] = [readTrash(), new Set(ids)]
    if (old.some((x) => out.has(x.id))) writeTrash(old.filter((x) => !out.has(x.id)))
  }
  /** Mã album hiện tại, kể cả khi booth đã đổi link; null nếu không còn. */
  function current(id) {
    for (let i = 0; i < 20 && ID_RE.test(String(id)); i++) {
      const e = readEvent(id)
      if (!e?.gone) return e ? id : null
      id = e.to
    }
    return null
  }
  const markOf = (items) => crypto.createHash('sha256').update(items.map((x) => x.id).join()).digest('base64url').slice(0, 12)
  /** Ảnh tải lên xếp theo giờ chụp, cũ trước, như khi xem album ảnh; lượt chụp của booth thì mới nhất trước. */
  const sorted = (e) => showing(e).sort(e.up ? (a, b) => a.at - b.at || String(a.name).localeCompare(String(b.name), 'vi', { numeric: true }) || (a.id < b.id ? -1 : 1) : (a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))
  const showing = (e) => e.items.filter((x) => !x.end || x.end > now())

  /** Xoá hết ảnh, chỉ để lại dấu đã xoá. */
  function bury(id, meta, why) {
    if (meta.keep) untrash([id])
    dropItem(meta.event, id)
    if (limited(meta.email)) grow(meta.email, -(meta.files ?? []).reduce((s, f) => s + sizeOf(path.join(dir, id, f)), 0))
    fs.rmSync(path.join(dir, id), { recursive: true, force: true })
    write(id, { email: meta.email, machine: meta.machine, gone: why, goneAt: now() })
  }

  /**
   * Đọc album, tự xoá ảnh ngay nếu vừa hết hạn. Hạn nằm trong endsAt, chỉ có khi booth đặt số ngày giữ ảnh;
   * expiresAt của máy chủ trước 0.1.21 (luôn có, mặc định 30 ngày) bị bỏ qua, nên ảnh cũ cũng được giữ lại.
   */
  function live(id) {
    const m = read(id)
    if (m && !m.gone && m.endsAt <= now()) {
      bury(id, m, 'expired')
      return read(id)
    }
    return m
  }

  let sweptAt = 0
  /** Ảnh giữ lâu dài nên có thể có hàng chục nghìn lượt: đọc lần lượt ở nền, không làm máy chủ đứng. */
  async function sweep() {
    sweptAt = now()
    for (const x of readTrash()) {
      const m = now() - x.goneAt >= TRASH_KEEP ? read(x.id) : null
      if (m?.keep) bury(x.id, m, 'removed')
    }
    const ids = await fs.promises.readdir(dir).catch(() => [])
    /** Ảnh có mặt trong từng sự kiện tự tạo. */
    const listed = new Map()
    for (const id of ids) {
      if (!ID_RE.test(id)) continue
      try {
        const seen = JSON.parse(await fs.promises.readFile(metaFile(id), 'utf8').catch(() => 'null'))
        // Bộ cập nhật khôi phục danh sách sự kiện cũ khi cài lỗi: ảnh tải lên trong lúc đó còn trên ổ đĩa mà mất khỏi album, đưa lại vào.
        if (seen?.event && !seen.gone && !seen.pending) {
          if (!listed.has(seen.event)) {
            const e = readEvent(seen.event)
            listed.set(seen.event, e?.up && !e.gone ? new Set(e.items.map((x) => x.id)) : null)
          }
          const has = listed.get(seen.event)
          const m = has && !has.has(id) ? read(id) : null
          if (m && !m.gone && !m.pending) addItem(id, m)
        }
        if (seen?.pending && now() - seen.createdAt > UPLOAD_LIFE) {
          dropItem(seen.event, id)
          fs.rmSync(path.join(dir, id), { recursive: true, force: true })
        }
        if (!seen?.gone && !seen?.endsAt) continue
        const m = live(id)
        if (m?.gone && now() - m.goneAt > TOMBSTONE) fs.rmSync(path.join(dir, id), { recursive: true, force: true })
      } catch (e) {
        console.error('[album]', id.slice(0, 4), e?.message ?? e)
      }
    }
  }

  let measuring = null
  /** Đếm lại dung lượng của các tài khoản có mức riêng. Gọi chồng lên nhau thì đếm thêm một lượt sau lượt đang chạy. */
  function measure() {
    const run = async () => {
      const next = new Map()
      for (const id of await fs.promises.readdir(dir).catch(() => [])) {
        if (!ID_RE.test(id)) continue
        const m = JSON.parse(await fs.promises.readFile(metaFile(id), 'utf8').catch(() => 'null'))
        if (!m || m.gone || !limited(m.email)) continue
        for (const f of m.files) next.set(m.email, (next.get(m.email) ?? 0) + ((await fs.promises.stat(path.join(dir, id, f)).catch(() => null))?.size ?? 0))
      }
      usage = next
    }
    measuring = (measuring ?? Promise.resolve()).then(run).catch((e) => console.error('[dung lượng]', e?.message ?? e))
    return measuring
  }

  function sweepEvents() {
    let names = []
    try {
      names = fs.readdirSync(eventsDir)
    } catch {
      return
    }
    // Còn ảnh trong Thùng rác thì giữ album, để lấy lại ảnh vẫn có chỗ về.
    const waiting = new Set(readTrash().map((x) => current(x.event)))
    for (const n of names) {
      const id = n.slice(0, -5)
      const e = n.endsWith('.json') && ID_RE.test(id) ? readEvent(id) : null
      if (e && !waiting.has(id) && !e.items?.length && now() - (e.goneAt ?? e.createdAt) > TOMBSTONE) fs.rmSync(eventFile(id), { force: true })
    }
  }

  /** Gửi một phần của file zip. `say` báo lỗi cho người tải. */
  async function sendPart(e, n, title, res, say, max) {
    if (zips >= ZIPS_MAX) return say(503, 'Đang có nhiều người tải', 'Hãy quay lại trang album và thử lại sau ít phút.')
    zips++
    try {
      const all = await parts(e, max)
      const part = all[n - 1]
      if (!part) return say(404, 'Không có phần này', 'Hãy mở lại trang album để lấy danh sách mới.')
      const name = `${folderName(title || 'Album')}${all.length > 1 ? ` - phần ${n}` : ''}.zip`
      res.writeHead(200, {
        ...head,
        'content-type': 'application/zip',
        'content-length': zipSize(part.files),
        'content-disposition': attach(`album-${n}.zip`, name),
        'cache-control': 'private, no-store',
        // Reverse proxy của Synology (nginx) không được chép tạm cả file zip xuống ổ đĩa.
        'x-accel-buffering': 'no'
      })
      await pipeline(Readable.from(zipStream(part.files), { objectMode: false }), res).catch((err) => {
        if (err?.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[zip]', err?.message ?? err)
      })
    } finally {
      zips--
    }
  }
  const pick = (id, ids) => {
    const e = readEvent(id)
    return ids ? { ...e, items: e.items.filter((x) => ids.has(x.id)) } : e
  }
  const sizes = async (e, max) => (await parts(e, max)).map((p) => ({ size: zipSize(p.files), shots: p.shots, files: p.files.length }))

  // ---- Tải tất cả ảnh của sự kiện ----
  /** Chìa khoá tạm sau khi nhập đúng mật khẩu, ký bằng chính mật khẩu đã băm: đổi mật khẩu là chìa khoá cũ hết dùng. */
  const keyFor = (id, e, exp) => `${exp}.${crypto.createHmac('sha256', e.dl).update(`${id}.${exp}`).digest('base64url')}`
  function keyOk(id, e, key) {
    const exp = Number(String(key).split('.')[0])
    if (!e.dl || !(exp > now())) return false
    const [a, b] = [Buffer.from(String(key)), Buffer.from(keyFor(id, e, exp))]
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }
  const wrong = new Map()
  /** Mã lựa chọn trong link tải zip -> các lượt đã chọn, vì link không chứa được danh sách dài. */
  const picks = new Map()
  const chosen = (v) => new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, PICK_MAX))
  let zips = 0

  /** Hai máy ảnh có thể trùng tên file: thêm (2), (3)... để giải nén không đè lên nhau. */
  function only(names, name) {
    const dot = name.lastIndexOf('.')
    let out = name
    for (let i = 2; names.has(out.toLowerCase()); i++) out = `${name.slice(0, dot)} (${i})${name.slice(dot)}`
    names.add(out.toLowerCase())
    return out
  }

  /** Chia ảnh của sự kiện thành từng phần, cũ trước, nên có ảnh mới thì chỉ phần cuối thay đổi. */
  async function parts(e, max = e.up ? Math.max(partMax, ORIGINAL_PART) : partMax) {
    const out = []
    const names = new Set()
    for (const x of e.items.filter((i) => !i.end || i.end > now()).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
      const m = JSON.parse(await fs.promises.readFile(metaFile(x.id), 'utf8').catch(() => 'null'))
      if (!m || m.gone) continue
      const stem = `${vnTime(x.at).replace(' ', '_')}_${crypto.createHash('sha256').update(x.id).digest('hex').slice(0, 6)}`
      const files = []
      for (const f of m.files) {
        if (aside(f)) continue
        const file = path.join(dir, x.id, f)
        const st = await fs.promises.stat(file).catch(() => null)
        if (!st) continue
        const name = m.name ? only(names, m.name) : f.endsWith('.gif') ? `anh-dong/${stem}.gif` : f === 'ronbooth.jpg' ? `anh-in/${stem}.jpg` : `anh-le/${stem}_${/\d+/.exec(f)[0]}.jpg`
        files.push({ name, file, size: st.size, at: x.at })
      }
      if (!files.length) continue
      const size = files.reduce((s, f) => s + f.size, 0)
      const last = out.at(-1)
      if (last && last.size + size <= max) {
        last.size += size
        last.shots++
        last.files.push(...files)
      } else out.push({ size, shots: 1, files })
    }
    return out
  }

  function setPassword(id, password) {
    const e = ID_RE.test(id) ? readEvent(id) : null
    if (!e || e.gone) return [404, { error: 'Không có album này trên web.' }]
    const { dl: _old, dflt: _dflt, off: _off, ...rest } = e
    if (password && (password.length < 6 || password.length > 100)) return [400, { error: 'Mật khẩu cần ít nhất 6 ký tự.' }]
    writeEvent(id, password ? { ...rest, dl: hashPw(password), ...(e.up && password === DEFAULT_PASSWORD ? { dflt: true } : {}) } : e.up ? { ...rest, off: true } : rest)
    wrong.delete(id)
    return [200, { ok: true, download: Boolean(password) }]
  }

  /** Cùng file thì ra cùng mã. */
  const uploadId = (salt, name, size, modified) => crypto.createHmac('sha256', salt).update(JSON.stringify([name, size, modified])).digest('base64url').slice(0, 22)

  /** Đã nhận đủ file gốc: ảnh thôi ở trạng thái chờ. */
  function finishUpload(eventId, id, m) {
    const { pending: _pending, ...done } = m
    // Booth không có ở đây nên không có gì đổi mã sự kiện giữa chừng; sự kiện vừa bị xoá thì bỏ ảnh.
    if (!readEvent(eventId)?.up) {
      fs.rmSync(path.join(dir, id), { recursive: true, force: true })
      return [410, { error: 'Sự kiện này đã xoá.' }]
    }
    write(id, done)
    addItem(id, done)
    return [200, { have: m.size, done: true }]
  }

  return {
    async sweep() {
      await sweep()
      sweepEvents()
    },
    room,
    measure,
    used: (email) => usage.get(email) ?? 0,
    /** Tài khoản của một album sự kiện, null nếu không có. */
    eventOwner: (id) => (ID_RE.test(id) ? readEvent(id)?.email ?? null : null),
    disk() {
      fs.mkdirSync(dir, { recursive: true })
      const f = free()
      return { free: f, low: f < FREE_LOW, full: f < FREE_MIN }
    },

    // ---- Sự kiện không có booth: chủ phần mềm tự tạo và tải ảnh lên ở trang /anh ----
    /** Chỗ còn dùng được để tải ảnh lên. */
    uploadRoom() {
      fs.mkdirSync(dir, { recursive: true })
      return Math.max(0, free() - UPLOAD_FREE)
    },
    createEvent(title, customer) {
      const id = crypto.randomBytes(16).toString('base64url')
      // Email trống: không booth nào nhận là album của mình được. `salt` để mã ảnh không đoán được từ tên file.
      writeEvent(id, { items: [], createdAt: now(), email: '', machine: '', up: true, salt: crypto.randomBytes(16).toString('base64url'), title, accent: cleanAccent(''), ...(customer ? { customer } : {}) })
      return id
    },
    /** `customer` là mã khách hàng, chuỗi trống là bỏ khỏi nhóm, không gửi thì giữ như cũ. */
    renameEvent(id, title, customer) {
      const e = readEvent(id)
      if (!e?.up) return false
      writeEvent(id, { ...e, title, ...(customer === undefined ? {} : { customer: customer || undefined }) })
      return true
    },
    /** Hiện hoặc ẩn giờ chụp dưới mỗi ảnh trong link album. */
    showTime(id, on) {
      const e = readEvent(id)
      if (!e || e.gone) return false
      writeEvent(id, { ...e, noTime: on ? undefined : true })
      return true
    },
    /** Chỉ xoá được sự kiện tự tạo và đã hết ảnh. */
    removeEvent(id) {
      const e = readEvent(id)
      if (!e?.up) return [409, { error: 'Sự kiện này do booth tạo, không xoá ở đây được.' }]
      if (e.items.length) return [409, { error: 'Sự kiện còn ảnh. Hãy xoá hết ảnh trước.' }]
      if (readTrash().some((x) => current(x.event) === id)) return [409, { error: 'Ảnh của sự kiện còn trong Thùng rác. Hãy xoá hẳn hoặc lấy lại trước.' }]
      writeEvent(id, { email: '', machine: '', gone: 'removed', goneAt: now() })
      return [200, { ok: true }]
    },
    /** Bắt đầu tải một ảnh lên. Cùng file thì ra cùng mã, nên mở lại trang rồi chọn lại vẫn tiếp tục được và không bị trùng. */
    uploadStart(eventId, b) {
      const e = readEvent(eventId)
      if (!e?.up) return [409, { error: 'Chỉ tải ảnh lên được sự kiện bạn tự tạo.' }]
      const name = folderName(String(b.name ?? '').slice(0, 200))
      const ext = /\.(jpe?g|png)$/i.exec(name)?.[1].toLowerCase()
      const size = Number(b.size)
      if (!ext) return [400, { error: 'Chỉ nhận ảnh JPG hoặc PNG.' }]
      if (!Number.isInteger(size) || size < 1 || size > ORIGINAL_MAX) return [413, { error: `Ảnh quá lớn, tối đa ${ORIGINAL_MAX / 1e6} MB.` }]
      const id = uploadId(e.salt, name, size, Number(b.modified) || 0)
      const old = read(id)
      if (old?.keep) return [200, { id, state: 'trash' }]
      if (old && !old.gone && !old.pending) return [200, { id, state: 'done' }]
      if (size > this.uploadRoom()) return [507, { error: 'Ổ đĩa NAS sắp đầy, không nhận thêm ảnh. Hãy dọn bớt rồi tải tiếp.' }]
      const file = ext === 'png' ? 'goc.png' : 'goc.jpg'
      const at = Number(b.at)
      if (!old || old.gone) write(id, { email: '', machine: '', title: e.title, accent: e.accent, event: eventId, shotAt: at > 0 && at < 4e12 ? Math.round(at) : now(), name, size, files: [VIEW, THUMB, file], createdAt: now(), pending: true })
      // Máy chủ tắt đúng lúc vừa nhận đủ: gửi lại từ đầu.
      const part = path.join(dir, id, `${file}.part`)
      if (sizeOf(part) >= size) fs.rmSync(part, { force: true })
      // early: ảnh hiện trong album ngay khi có hai ảnh nhỏ, nên bên gửi có thể gửi ảnh nhỏ của mọi ảnh trước.
      return [200, { id, state: 'new', file, have: sizeOf(part), small: has(id, VIEW) && has(id, THUMB), early: true }]
    },
    /**
     * Nhận một đoạn của file, nối tiếp từ `at`. Sai chỗ thì trả về chỗ đúng để trình duyệt gửi tiếp.
     * Đủ hai ảnh nhỏ là ảnh hiện trong album để khách xem ngay; file gốc gửi sau cùng, xong thì khách tải được.
     */
    uploadChunk(eventId, id, name, at, body) {
      const m = ID_RE.test(id) ? read(id) : null
      if (!m?.pending || m.event !== eventId || !m.files.includes(name)) return [410, { error: 'Máy chủ không chờ ảnh này, hãy tải lại.' }]
      if (free() - body.length < UPLOAD_FREE) return [507, { error: 'Ổ đĩa NAS sắp đầy, không nhận thêm ảnh. Hãy dọn bớt rồi tải tiếp.' }]
      const file = path.join(dir, id, name)
      try {
        if (aside(name)) {
          if (body.length > SMALL_MAX || !isImage(name, body)) return [400, { error: 'Ảnh xem trước bị lỗi.' }]
          fs.writeFileSync(file, body)
          if (readEvent(eventId)?.up && has(id, VIEW) && has(id, THUMB)) addItem(id, m)
          return [200, { ok: true }]
        }
        const part = `${file}.part`
        const have = sizeOf(part)
        if (at !== have || have + body.length > m.size) return [200, { have }]
        if (!have && !isImage(name, body)) return [400, { error: 'File này không phải ảnh JPG hoặc PNG.' }]
        const last = have + body.length === m.size
        if (last && !m.files.every((f) => f === name || has(id, f))) return [409, { error: 'Thiếu ảnh xem trước, hãy tải lại.' }]
        fs.appendFileSync(part, body)
        if (!last) return [200, { have: have + body.length }]
        fs.renameSync(part, file)
      } catch (e) {
        if (e?.code === 'ENOSPC' || e?.code === 'EDQUOT') return FULL
        throw e
      }
      return finishUpload(eventId, id, m)
    },
    // ---- Lấy ảnh từ Google Drive (drive.mjs) ----
    /** Nơi tải tạm một ảnh, cùng ổ đĩa để xong thì chỉ việc đổi tên. */
    importFile: (id) => path.join(dir, id, 'drive.part'),
    /** File gốc đã tải xong ở importFile, kèm hai ảnh nhỏ: đưa vào album. */
    importDone(eventId, id, name, small) {
      const m = read(id)
      const [tmp, file] = [this.importFile(id), path.join(dir, id, name)]
      if (!m?.pending || m.event !== eventId || !m.files.includes(name)) return [410, { error: 'Máy chủ không chờ ảnh này.' }]
      for (const [n, body] of Object.entries(small)) {
        const [status, out] = this.uploadChunk(eventId, id, n, 0, body)
        if (status !== 200) return [status, out]
      }
      fs.renameSync(tmp, file)
      fs.rmSync(`${file}.part`, { force: true })
      return finishUpload(eventId, id, m)
    },
    /** Ảnh này đã có trong album hoặc Thùng rác, không cần tải nữa. */
    uploadKnown(eventId, f) {
      const e = readEvent(eventId)
      const old = e?.up ? read(uploadId(e.salt, folderName(f.name.slice(0, 200)), f.size, f.modified)) : null
      return Boolean(old && !old.gone && !old.pending)
    },
    /** Lần lấy ảnh từ Drive gần nhất, để máy chủ khởi động lại vẫn làm tiếp. */
    drive: (id) => readEvent(id)?.drive ?? null,
    setDrive(id, drive) {
      const e = readEvent(id)
      if (e?.up) writeEvent(id, { ...e, drive })
    },

    /** Trang quản lý: mọi album sự kiện, mới nhất trước. */
    events() {
      let names = []
      try {
        names = fs.readdirSync(eventsDir)
      } catch {
        return []
      }
      return names
        .map((n) => [n.slice(0, -5), n.endsWith('.json') && ID_RE.test(n.slice(0, -5)) ? readEvent(n.slice(0, -5)) : null])
        .filter(([, e]) => e && !e.gone)
        .map(([id, e]) => ({ id, up: e.up === true, title: e.title, email: e.email, machine: e.machine, count: e.items.length, last: Math.max(0, ...e.items.map((x) => x.at)), locked: Boolean(e.dl) || (e.up === true && !e.off), createdAt: e.createdAt }))
        .sort((a, b) => (b.last || b.createdAt) - (a.last || a.createdAt))
    },

    /** Link chung /k/<mã khách hàng>. */
    customerEvents(customer) {
      return this.events().filter((x) => x.up && readEvent(x.id)?.customer === customer).map((x) => ({ ...this.summary(x.id), faces: this.faceInfo(x.id).on === true && x.count > 0 })).sort((a, b) => (a.first || a.createdAt) - (b.first || b.createdAt))
    },
    serveCustomer(id, name, res) {
      const events = name ? this.customerEvents(id) : []
      if (!events.length) return sendHtml(res, 404, () => messagePage('Không tìm thấy trang này', 'Hãy hỏi lại người gửi link để lấy link mới.'))
      return sendHtml(res, 200, (nonce) => customerPage({ id, name, events, faces: events.filter((e) => e.faces).length, accent: cleanAccent('') }, nonce))
    },

    // ---- Trang quản lý ảnh (photos.mjs). Quyền xem sự kiện do bên gọi kiểm tra. ----
    current,
    /** Tóm tắt một sự kiện: số lượt còn hiện, lượt đầu, lượt cuối, ảnh bìa. */
    summary(id) {
      const e = readEvent(id)
      if (!e || e.gone) return null
      const items = sorted(e)
      const at = items.map((x) => x.at)
      return { id, up: e.up === true, title: e.title, customer: e.customer, email: e.email, machine: e.machine, time: !e.noTime, count: items.length, first: at.length ? at.reduce((a, b) => Math.min(a, b)) : 0, last: at.reduce((a, b) => Math.max(a, b), 0), ...(e.up ? { lock: e.off ? 'off' : !e.dl || e.dflt ? 'default' : 'own' } : {}), createdAt: e.createdAt, cover: items[0] ? { id: items[0].id, pic: items[0].pic } : null }
    },
    /** Các lượt chụp, mới nhất trước; `day` dạng 2026-12-26 (giờ Việt Nam) để lọc theo ngày. */
    async shots(id, { day = '', skip = 0 } = {}) {
      const all = sorted(readEvent(id))
      const dayOf = (x) => vnTime(x.at).slice(0, 10)
      const days = new Map()
      for (const x of all) days.set(dayOf(x), (days.get(dayOf(x)) ?? 0) + 1)
      const list = day ? all.filter((x) => dayOf(x) === day) : all
      const items = await Promise.all(list.slice(skip, skip + MANAGE_PAGE).map(async (x) => {
        const m = JSON.parse(await fs.promises.readFile(metaFile(x.id), 'utf8').catch(() => 'null'))
        return { id: x.id, pic: x.pic, at: x.at, ...(m?.name ? { name: m.name, size: m.size, view: VIEW } : {}), files: (m?.files ?? []).filter((f) => !aside(f) && has(x.id, f)) }
      }))
      return { items, total: list.length, ids: list.map((x) => x.id), days: [...days].map(([d, count]) => ({ day: d, count })) }
    },
    /** Chuyển các lượt của một sự kiện vào Thùng rác. Trả về số lượt đã chuyển. */
    trash(eventId, ids, by) {
      const e = readEvent(eventId)
      const want = new Set(ids)
      const moved = []
      for (const x of e.items.filter((i) => want.has(i.id))) {
        const m = live(x.id)
        if (!m || m.gone) continue
        write(x.id, { email: m.email, machine: m.machine, gone: 'removed', goneAt: now(), keep: m })
        // Lấy lại từ Thùng rác thì ảnh được quét lại.
        dropFaces(x.id)
        moved.push({ id: x.id, pic: x.pic, at: x.at, event: eventId, title: e.title, goneAt: now(), ...(by ? { by } : {}) })
      }
      const out = new Set(moved.map((x) => x.id))
      // Đọc lại: live() có thể vừa bỏ lượt hết hạn khỏi album.
      const next = readEvent(eventId)
      writeEvent(eventId, { ...next, items: next.items.filter((x) => !out.has(x.id)) })
      writeTrash([...moved, ...readTrash()])
      return moved.length
    },
    trashed: () => readTrash().map((x) => ({ ...x, until: x.goneAt + TRASH_KEEP })),
    /** Ảnh nhỏ của lượt trong Thùng rác, null nếu không còn. */
    trashPic(id) {
      const x = readTrash().find((i) => i.id === id)
      return x && has(id, x.pic) ? { file: path.join(dir, id, x.pic), type: x.pic.endsWith('.gif') ? 'image/gif' : 'image/jpeg' } : null
    },
    restore(ids) {
      let n = 0
      for (const id of ids) {
        const m = ID_RE.test(id) ? read(id) : null
        if (!m?.keep) continue
        write(id, { ...m.keep, event: current(m.keep.event) ?? m.keep.event })
        const back = live(id)
        if (back.gone) continue
        addItem(id, back)
        n++
      }
      untrash(ids)
      return n
    },
    purge(ids) {
      let n = 0
      for (const id of ids) {
        const m = ID_RE.test(id) ? read(id) : null
        if (!m?.keep) continue
        bury(id, m, 'removed')
        n++
      }
      return n
    },
    /** Tải các lượt đã chọn (hoặc cả sự kiện nếu `ids` null). */
    pack: (id, ids) => sizes(pick(id, ids)),
    sendPack: (id, ids, n, res, say) => sendPart(pick(id, ids), n, readEvent(id).title, res, say),

    // ---- Tìm theo khuôn mặt (faces.mjs) ----
    faceEvents() {
      return this.events().filter((x) => readEvent(x.id)?.faces).map((x) => x.id)
    },
    /** Đang bật hay không, ngày tự tắt, số lượt đã quét trên tổng số. */
    faceInfo(id) {
      const e = readEvent(id)
      if (!e?.faces) return { on: false }
      const items = showing(e)
      return { on: e.faces.until > now(), until: e.faces.until, total: items.length, done: items.filter((x) => has(x.id, FACES)).length }
    },
    /** Lưu lại ai bật, lúc nào: người bật đã xác nhận khách được báo và đồng ý. */
    facesOn(id, { at, until, by }) {
      writeEvent(id, { ...readEvent(id), faces: { at, until, by } })
    },
    /** Tắt là xoá hết dữ liệu khuôn mặt của sự kiện. */
    facesOff(id) {
      const { faces: _faces, ...e } = readEvent(id)
      for (const x of e.items) dropFaces(x.id)
      writeEvent(id, e)
    },
    faceTodo: (id) => showing(readEvent(id)).filter((x) => !has(x.id, FACES)).map((x) => x.id),
    /** Các ảnh cần quét của một lượt; null nếu lượt không còn, sự kiện đã tắt, hoặc booth còn đang gửi ảnh lên. */
    faceFiles(eventId, id) {
      const m = readEvent(eventId)?.faces && live(id)
      if (!m || m.gone || m.event !== eventId) return null
      const here = m.files.filter((f) => has(id, f))
      if (here.length < m.files.length && now() - m.createdAt < WAIT_MAX) return null
      const [views, singles] = [here.filter((f) => f === VIEW), here.filter((f) => f.startsWith('anh-'))]
      const list = views.length ? views : singles.length ? singles : here.filter((f) => f !== THUMB).slice(0, 1)
      return list.map((f) => path.join(dir, id, f))
    },
    /** Bỏ kết quả nếu trong lúc quét sự kiện vừa tắt hoặc ảnh vừa bị xoá. */
    putFaces(eventId, id, data) {
      if (!this.faceFiles(eventId, id)) return
      fs.writeFileSync(path.join(dir, id, `${FACES}.tmp`), data)
      fs.renameSync(path.join(dir, id, `${FACES}.tmp`), path.join(dir, id, FACES))
    },
    faceShots: (id) => showing(readEvent(id)).map((x) => [x.id, path.join(dir, x.id), FACES]),
    /** `view`: cỡ của bản nhẹ 2048px (xem.jpg), có sẵn từ lúc tải ảnh lên. `files`: các ảnh để khách lưu về máy, không gồm ảnh động (lẫn GIF thì iPhone không lưu cả loạt được). */
    faceItems: (id, want) => sorted(readEvent(id)).filter((x) => want.has(x.id)).map((x) => ({ id: x.id, pic: x.pic, at: x.at, files: (read(x.id)?.files ?? []).filter((f) => !aside(f) && !f.endsWith('.gif') && has(x.id, f)).map((f) => ({ name: f, size: sizeOf(path.join(dir, x.id, f)) })), ...(has(x.id, VIEW) ? { view: sizeOf(path.join(dir, x.id, VIEW)) } : {}) })),

    /** Đặt, đổi hoặc bỏ (chuỗi trống) mật khẩu tải tất cả. `who` null: từ trang quản lý. */
    password(who, id, password) {
      const e = ID_RE.test(id) ? readEvent(id) : null
      if (who && e && !mine(e, who)) return [409, { error: 'Album này thuộc booth khác.' }]
      return setPassword(id, password)
    },

    /**
     * POST /e/<mã>/key { password } hoặc { key }: nhập đúng mật khẩu thì trả về chìa khoá và danh sách các phần để tải.
     * `small`: điện thoại, chia phần nhỏ hơn để dễ tải và giải nén. `ids`: chỉ tải các lượt này.
     * `items`: điện thoại lưu thẳng từng ảnh gốc, nên cần tên và cỡ của mọi ảnh.
     */
    async unlock(id, b) {
      const e = guarded(id)
      const password = String(b.password ?? '')
      if (!e || e.gone || !e.dl) return [404, { error: 'Album này không cho tải tất cả.' }]
      const max = b.small === true ? partMax : undefined
      if (b.key !== undefined) {
        if (!keyOk(id, e, b.key)) return [403, { error: 'Hãy nhập lại mật khẩu.', again: true }]
        if (b.ids === undefined) return [200, { key: b.key, parts: await sizes(e, max), ...(b.items === true ? { items: this.faceItems(id, new Set(e.items.map((x) => x.id))) } : {}) }]
        const ids = chosen(b.ids)
        for (const [k, x] of picks) if (x.exp <= now() || picks.size >= PICKS_MAX) picks.delete(k)
        const token = crypto.randomBytes(16).toString('base64url')
        picks.set(token, { id, ids, exp: now() + KEY_LIFE })
        return [200, { key: b.key, pick: token, parts: await sizes(pick(id, ids), max), items: b.items === true || ids.size <= PICK_ITEMS ? this.faceItems(id, ids) : [] }]
      }
      const w = wrong.get(id)
      if (w && now() - w.at >= WRONG_LOCK) wrong.delete(id)
      else if (w?.n >= WRONG_MAX) return [429, { error: 'Nhập sai mật khẩu quá nhiều lần. Đợi 15 phút rồi thử lại.' }]
      if (!password || password.length > 100 || !pwOk(password, e.dl)) {
        wrong.set(id, { n: (wrong.get(id)?.n ?? 0) + 1, at: now() })
        return [403, { error: 'Sai mật khẩu.' }]
      }
      return [200, { key: keyFor(id, e, now() + KEY_LIFE), parts: await sizes(e, max) }]
    },

    /** POST /e/<mã>/trash { key, ids }: khách xoá ảnh trong album tự tạo. Ảnh vào Thùng rác nên lấy lại được. */
    erase(id, b) {
      const e = ID_RE.test(id) ? readEvent(id) : null
      if (!e?.up || e.gone) return [404, { error: 'Album này không cho khách xoá ảnh.' }]
      if (!keyOk(id, e, b.key ?? '')) return [403, { error: 'Hãy nhập lại mật khẩu.', again: true }]
      return [200, { count: this.trash(id, chosen(b.ids), 'khach') }]
    },

    /** GET /e/<mã>/zip?p=1&k=<chìa khoá>, thêm m=1 cho điện thoại, c=<mã lựa chọn> khi chỉ tải vài ảnh. */
    async zip(id, url, res) {
      const e = ID_RE.test(id) ? readEvent(id) : null
      const say = (status, title, text) => sendHtml(res, status, () => messagePage(title, text))
      if (!e || e.gone || !keyOk(id, e, url.searchParams.get('k') ?? '')) return say(403, 'Cần nhập lại mật khẩu', 'Hãy mở lại trang album rồi nhập mật khẩu để tải ảnh.')
      const c = url.searchParams.get('c')
      const some = c === null ? null : picks.get(c)
      if (some !== null && !(some?.id === id && some.exp > now())) return say(403, 'Link tải đã hết hạn', 'Hãy mở lại trang album rồi chọn ảnh lại.')
      return sendPart(some ? pick(id, some.ids) : e, Number(url.searchParams.get('p')), e.title, res, say, url.searchParams.get('m') === '1' ? partMax : undefined)
    },

    /** Booth xin link album cả sự kiện. Có `old` là đổi link: chuyển hết lượt chụp sang mã mới, link cũ thôi dùng được. */
    event(who, b) {
      const id = String(b.id ?? '')
      if (!keepEvent(who, b)) return [409, { error: 'Mã album không dùng được.' }]
      const oldId = String(b.old ?? '')
      const old = ID_RE.test(oldId) && oldId !== id ? readEvent(oldId) : null
      if (old && !old.gone && mine(old, who)) {
        const e = readEvent(id)
        // Giữ ngày tạo của album cũ: đổi link không làm album cũ thành album mới.
        writeEvent(id, { ...e, createdAt: Math.min(e.createdAt, old.createdAt ?? 0), ...(old.dl && !e.dl ? { dl: old.dl } : {}), ...(old.faces ? { faces: old.faces } : {}), items: [...old.items, ...e.items.filter((x) => !old.items.some((y) => y.id === x.id))] })
        writeEvent(oldId, { email: old.email, machine: old.machine, gone: 'replaced', goneAt: now(), to: id })
        for (const { id: s } of old.items) {
          const m = read(s)
          if (m && !m.gone) write(s, { ...m, event: id })
        }
      }
      return [200, { ok: true, download: Boolean(readEvent(id)?.dl) }]
    },

    /** Booth báo có lượt chụp mới hoặc danh sách ảnh thay đổi (vd. có thêm GIF). Trả về những ảnh đã có. */
    open(who, b) {
      if (now() - sweptAt > SWEEP_EVERY) void this.sweep()
      const id = String(b.id ?? '')
      const files = Array.isArray(b.files) ? [...new Set(b.files.map(String))] : []
      if (!ID_RE.test(id) || !files.length || files.length > FILES_MAX || !files.every((f) => NAME_RE.test(f))) return [400, { error: 'Danh sách ảnh không hợp lệ.' }]
      const old = live(id)
      if (old && !mine(old, who)) return [409, { error: 'Mã này thuộc booth khác.' }]
      if (old?.gone) return [410, { error: 'Ảnh đã hết hạn hoặc đã xoá trên web.' }]
      if (!room()) return FULL
      // Lượt đã mở từ trước thì vẫn trả lời, để mã QR cũ hiện lại được.
      if (!old && over(who.email)) return OVER
      const createdAt = old?.createdAt ?? now()
      // Booth trước 0.1.21 gửi `days` (mặc định 30, không ai chọn): bỏ qua, coi như không tự xoá.
      const keep = Math.min(3650, Math.max(0, Math.round(Number(b.keepDays)) || 0))
      const endsAt = old ? old.endsAt : keep ? createdAt + keep * DAY : undefined
      const event = b.event && keepEvent(who, b.event) ? String(b.event.id) : old?.event
      if (old?.event && old.event !== event) {
        dropItem(old.event, id)
        dropFaces(id)
      }
      write(id, {
        email: who.email,
        machine: who.machine,
        title: cleanTitle(b.title),
        accent: cleanAccent(b.accent),
        event,
        shotAt: Number.isFinite(b.shotAt) ? b.shotAt : createdAt,
        files,
        createdAt,
        endsAt
      })
      addItem(id, read(id))
      return [200, { have: files.filter((f) => has(id, f)) }]
    },

    /** Kiểm tra trước khi đọc thân, để không nhận 30 MB rồi mới từ chối. */
    accepts(who, id, name) {
      const m = ID_RE.test(id) ? live(id) : null
      return Boolean(m && !m.gone && mine(m, who) && m.files.includes(name))
    },

    put(id, name, body) {
      if (!isImage(name, body)) return [400, { error: 'Không phải ảnh JPEG hoặc GIF.' }]
      const m = live(id)
      // Có thể vừa bị xoá trong lúc đang tải lên.
      if (!m || m.gone) return [410, { error: 'Ảnh đã xoá trên web.' }]
      if (!room()) return FULL
      if (over(m.email)) return OVER
      const tmp = path.join(dir, id, `${name}.${crypto.randomBytes(4).toString('hex')}.part`)
      try {
        fs.writeFileSync(tmp, body)
        const before = sizeOf(path.join(dir, id, name))
        fs.renameSync(tmp, path.join(dir, id, name))
        dropFaces(id)
        grow(m.email, body.length - before)
      } catch (e) {
        fs.rmSync(tmp, { force: true })
        if (e?.code === 'ENOSPC' || e?.code === 'EDQUOT') return FULL
        throw e
      }
      addItem(id, m)
      return [200, { ok: true }]
    },

    remove(who, id, trusted) {
      if (!ID_RE.test(id)) return [400, { error: 'Sai mã.' }]
      const m = read(id)
      if (m && !mine(m, who)) return [409, { error: 'Mã này thuộc booth khác.' }]
      // Booth xoá là xoá hẳn, kể cả khi lượt đang nằm trong Thùng rác.
      // Chưa có gì trên máy chủ thì vẫn ghi dấu, để lần tải lên còn dở không đưa ảnh trở lại.
      if (m ? !m.gone || m.keep : trusted) bury(id, m ?? who, 'removed')
      return [200, { ok: true }]
    },

    /** Trang trống cho tên miền của khách. */
    nothing(res) {
      return sendHtml(res, 404, () => messagePage('Không có gì ở đây', 'Hãy quét mã QR trên màn hình quầy chụp ảnh.'))
    },

    /** GET /e/<mã>?p=2 : album cả sự kiện. */
    serveEvent(url, res) {
      const [, , id = '', extra, more] = url.pathname.split('/')
      if (extra === 'moi' && more === undefined) return this.eventNews(id, url, res)
      const e = extra === undefined ? guarded(id) : null
      if (e?.gone) return sendHtml(res, 410, () => messagePage('Link album đã đổi', 'Hãy hỏi lại người tổ chức để lấy link mới.'))
      if (!e) return sendHtml(res, 404, (nonce) => messagePage('Album chưa có ảnh', 'Ảnh sẽ có ở đây sau khi booth đưa lên. Hãy mở lại sau ít phút, hoặc quét lại mã QR nếu link bị sai.', ID_RE.test(id) && extra === undefined ? waitScript(id, nonce) : ''))
      const items = sorted(e)
      // Link cũ có ?p=2: hiện từ đầu tới hết trang đó.
      const q = (k) => Math.floor(Number(url.searchParams.get(k))) || 0
      const some = items.slice(0, Math.max(PER_PAGE, q('n'), q('p') * PER_PAGE))
      return sendHtml(res, 200, (nonce) => eventPage({ id, up: e.up === true, title: e.title, accent: e.accent, download: Boolean(e.dl) && items.length > 0, faces: e.faces?.until > now() && items.length > 0, items: shape(id, some), time: !e.noTime, total: items.length, step: PER_PAGE, shown: markOf(some), mark: markOf(items) }, nonce))
    },

    /**
     * GET /e/<mã>/moi: trang album đang mở hỏi có ảnh mới không, hoặc xin phần tiếp theo khi khách cuộn xuống.
     * `v` là dấu của cả album lần trước, không đổi thì trả lời trống. `n` là số ảnh đang hiện, `s` là dấu của phần đó: còn khớp
     * thì chỉ gửi phần thêm (`from` > 0). `t` là tổng lần trước, `more` là số ảnh xin thêm ở cuối.
     */
    eventNews(id, url, res) {
      const e = guarded(id)
      const items = e && !e.gone ? sorted(e) : []
      const v = markOf(items)
      const q = (k) => Math.max(0, Math.floor(Number(url.searchParams.get(k))) || 0)
      const same = e && !e.gone && !q('more') && url.searchParams.get('v') === v
      // `p` là trang mở từ bản còn chia trang: có ảnh mới thì cho tải lại.
      const gone = e?.gone || (q('p') > 1 && !same)
      res.writeHead(gone ? 410 : !e ? 404 : same ? 204 : 200, { ...head, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      if (!e || gone || same) return res.end()
      const n = Math.min(items.length, q('n'))
      // Ảnh mới của booth nằm ở đầu nên phần đang hiện dài thêm; album tải lên thì chỉ khi khách đã xem tới cuối.
      const added = !e.up || q('n') >= q('t') ? Math.max(0, items.length - q('t')) : 0
      const some = items.slice(0, n + added + q('more'))
      const from = n && markOf(items.slice(0, n)) === url.searchParams.get('s') ? n : 0
      res.end(JSON.stringify({ v, total: items.length, shown: markOf(some), from, items: shape(id, some.slice(from)) }))
    },

    /** GET /a/<mã> và /a/<mã>/<tên ảnh>. */
    serve(url, res) {
      const [, , id = '', name, extra] = url.pathname.split('/')
      const html = (status, page) => sendHtml(res, status, page)
      const m = ID_RE.test(id) && extra === undefined ? live(id) : null
      if (name) {
        if (!m || m.gone || !m.files.includes(name) || !has(id, name)) {
          res.writeHead(404, { ...head, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          return res.end('Không tìm thấy ảnh')
        }
        const file = path.join(dir, id, name)
        const out = { ...head, 'content-type': name.endsWith('.gif') ? 'image/gif' : name.endsWith('.png') ? 'image/png' : 'image/jpeg', 'content-length': fs.statSync(file).size, 'cache-control': 'private, max-age=3600' }
        if (url.searchParams.has('dl')) out['content-disposition'] = attach(name, m.name && !aside(name) ? m.name : name)
        res.writeHead(200, out)
        return sendFile(file, res)
      }
      if (!ID_RE.test(id) || extra !== undefined) return html(404, () => messagePage('Link không đúng', 'Hãy quét lại mã QR trên màn hình quầy chụp ảnh.'))
      if (m?.gone) return html(410, () => messagePage('Ảnh không còn trên web', m.gone === 'expired' ? 'Ảnh đã quá thời gian lưu nên đã được xoá.' : 'Ảnh này đã được xoá.'))
      // Booth mất mạng thì khách có thể quét mã trước khi ảnh lên tới: trang tự kiểm tra lại.
      if (!m) return html(404, (n) => albumPage({ id, title: '', accent: '#e8505b', ready: [], total: 0 }, n))
      return html(200, (n) => albumPage({ id, title: m.title, accent: m.accent, ready: m.files.filter((f) => !aside(f) && has(id, f)), view: m.name ? VIEW : '', preview: Boolean(m.name) && has(id, VIEW), total: m.files.filter((f) => !aside(f)).length, fresh: now() - m.createdAt < WAIT_MAX, endsAt: m.endsAt }, n))
    }
  }
}
