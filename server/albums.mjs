// Trang tải ảnh cho khách: booth đưa ảnh của từng lượt chụp lên đây, khách quét mã QR là mở được bằng 4G.
// Mỗi lượt có một mã ngẫu nhiên 128 bit do booth tạo, không có trang nào liệt kê các mã. Hết hạn thì ảnh bị xoá hẳn.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { albumPage, eventPage, messagePage } from './album-page.mjs'

const DAY = 86400000
const ID_RE = /^[A-Za-z0-9_-]{22}$/
const NAME_RE = /^(ronbooth\.jpg|ronbooth-(gif|boomerang)\.gif|thumb\.jpg|anh-\d{1,2}\.jpg)$/
export const FILE_MAX = 30e6
const FILES_MAX = 25
/** Ảnh nhỏ do booth gửi kèm, chỉ dùng trong album cả sự kiện. */
const THUMB = 'thumb.jpg'
/** Số lượt chụp trên mỗi trang của album cả sự kiện. */
const PER_PAGE = 60
/** Chừa lại chừng này chỗ trống cho NAS. */
const FREE_MIN = 5e9
/** Giữ lại dấu "đã hết hạn" (không còn ảnh) để khách quét lại mã cũ vẫn được báo đúng. */
const TOMBSTONE = 180 * DAY
const SWEEP_EVERY = 3600000
/** Sau chừng này mà vẫn thiếu ảnh (vd. booth không tạo được GIF) thì trang thôi báo đang chờ. */
const WAIT_MAX = 30 * 60000

export const cleanTitle = (v) => String(v ?? '').trim().slice(0, 150)
export const cleanAccent = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#e8505b')

const head = { 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
export function sendHtml(res, status, page) {
  const nonce = crypto.randomBytes(12).toString('base64')
  res.writeHead(status, {
    ...head,
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': `default-src 'none'; img-src 'self' blob:; connect-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  })
  res.end(page(nonce))
}

const isImage = (name, b) => (name.endsWith('.gif') ? b.subarray(0, 4).toString('latin1') === 'GIF8' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)

/** opts: dir, eventsDir, now(), freeBytes() (đổi khi kiểm thử). */
export function createAlbums({ dir, eventsDir, now, freeBytes }) {
  const free =
    freeBytes ??
    (() => {
      const s = fs.statfsSync(dir)
      return s.bavail * s.bsize
    })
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
    e.items.push({ id, pic, at: m.shotAt, until: m.expiresAt })
    writeEvent(m.event, e)
  }

  /** Xoá hết ảnh, chỉ để lại dấu đã xoá. */
  function bury(id, meta, why) {
    dropItem(meta.event, id)
    fs.rmSync(path.join(dir, id), { recursive: true, force: true })
    write(id, { email: meta.email, machine: meta.machine, gone: why, goneAt: now() })
  }

  /** Đọc album, tự xoá ảnh ngay nếu vừa hết hạn. */
  function live(id) {
    const m = read(id)
    if (m && !m.gone && m.expiresAt <= now()) {
      bury(id, m, 'expired')
      return read(id)
    }
    return m
  }

  let sweptAt = 0
  function sweep() {
    sweptAt = now()
    let ids = []
    try {
      ids = fs.readdirSync(dir)
    } catch {
      return
    }
    for (const id of ids) {
      if (!ID_RE.test(id)) continue
      try {
        const m = live(id)
        if (m?.gone && now() - m.goneAt > TOMBSTONE) fs.rmSync(path.join(dir, id), { recursive: true, force: true })
      } catch (e) {
        console.error('[album]', id.slice(0, 4), e?.message ?? e)
      }
    }
  }

  function sweepEvents() {
    let names = []
    try {
      names = fs.readdirSync(eventsDir)
    } catch {
      return
    }
    for (const n of names) {
      const id = n.slice(0, -5)
      const e = n.endsWith('.json') && ID_RE.test(id) ? readEvent(id) : null
      if (e && !e.items?.length && now() - (e.goneAt ?? e.createdAt) > TOMBSTONE) fs.rmSync(eventFile(id), { force: true })
    }
  }

  return {
    sweep() {
      sweep()
      sweepEvents()
    },

    /** Booth xin link album cả sự kiện. Có `old` là đổi link: chuyển hết lượt chụp sang mã mới, link cũ thôi dùng được. */
    event(who, b) {
      const id = String(b.id ?? '')
      if (!keepEvent(who, b)) return [409, { error: 'Mã album không dùng được.' }]
      const oldId = String(b.old ?? '')
      const old = ID_RE.test(oldId) && oldId !== id ? readEvent(oldId) : null
      if (old && !old.gone && mine(old, who)) {
        const e = readEvent(id)
        writeEvent(id, { ...e, items: [...old.items, ...e.items.filter((x) => !old.items.some((y) => y.id === x.id))] })
        writeEvent(oldId, { email: old.email, machine: old.machine, gone: 'replaced', goneAt: now() })
        for (const { id: s } of old.items) {
          const m = read(s)
          if (m && !m.gone) write(s, { ...m, event: id })
        }
      }
      return [200, { ok: true }]
    },

    /** Booth báo có lượt chụp mới hoặc danh sách ảnh thay đổi (vd. có thêm GIF). Trả về những ảnh đã có. */
    open(who, b) {
      if (now() - sweptAt > SWEEP_EVERY) this.sweep()
      const id = String(b.id ?? '')
      const files = Array.isArray(b.files) ? [...new Set(b.files.map(String))] : []
      if (!ID_RE.test(id) || !files.length || files.length > FILES_MAX || !files.every((f) => NAME_RE.test(f))) return [400, { error: 'Danh sách ảnh không hợp lệ.' }]
      const old = live(id)
      if (old && !mine(old, who)) return [409, { error: 'Mã này thuộc booth khác.' }]
      if (old?.gone) return [410, { error: 'Ảnh đã hết hạn hoặc đã xoá trên web.' }]
      fs.mkdirSync(dir, { recursive: true })
      if (free() < FREE_MIN) return [507, { error: 'Ổ đĩa máy chủ sắp đầy, chưa nhận thêm ảnh.' }]
      const createdAt = old?.createdAt ?? now()
      const days = Math.min(365, Math.max(1, Math.round(Number(b.days)) || 30))
      const event = b.event && keepEvent(who, b.event) ? String(b.event.id) : old?.event
      if (old?.event && old.event !== event) dropItem(old.event, id)
      write(id, {
        email: who.email,
        machine: who.machine,
        title: cleanTitle(b.title),
        accent: cleanAccent(b.accent),
        event,
        shotAt: Number.isFinite(b.shotAt) ? b.shotAt : createdAt,
        files,
        createdAt,
        expiresAt: old?.expiresAt ?? createdAt + days * DAY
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
      const tmp = path.join(dir, id, `${name}.${crypto.randomBytes(4).toString('hex')}.part`)
      fs.writeFileSync(tmp, body)
      fs.renameSync(tmp, path.join(dir, id, name))
      addItem(id, m)
      return [200, { ok: true }]
    },

    remove(who, id, trusted) {
      if (!ID_RE.test(id)) return [400, { error: 'Sai mã.' }]
      const m = read(id)
      if (m && !mine(m, who)) return [409, { error: 'Mã này thuộc booth khác.' }]
      // Chưa có gì trên máy chủ thì vẫn ghi dấu, để lần tải lên còn dở không đưa ảnh trở lại.
      if (m ? !m.gone : trusted) bury(id, m ?? who, 'removed')
      return [200, { ok: true }]
    },

    /** Trang trống cho tên miền của khách. */
    nothing(res) {
      return sendHtml(res, 404, () => messagePage('Không có gì ở đây', 'Hãy quét mã QR trên màn hình quầy chụp ảnh.'))
    },

    /** GET /e/<mã>?p=2 : album cả sự kiện. */
    serveEvent(url, res) {
      const [, , id = '', extra] = url.pathname.split('/')
      const e = ID_RE.test(id) && extra === undefined ? readEvent(id) : null
      if (e?.gone) return sendHtml(res, 410, () => messagePage('Link album đã đổi', 'Hãy hỏi lại người tổ chức để lấy link mới.'))
      if (!e) return sendHtml(res, 404, () => messagePage('Album chưa có ảnh', 'Ảnh sẽ có ở đây sau khi booth đưa lên. Hãy mở lại sau ít phút, hoặc quét lại mã QR nếu link bị sai.'))
      const items = e.items.filter((x) => x.until > now()).sort((a, b) => b.at - a.at)
      const pages = Math.max(1, Math.ceil(items.length / PER_PAGE))
      const page = Math.min(pages, Math.max(1, Math.floor(Number(url.searchParams.get('p'))) || 1))
      return sendHtml(res, 200, () => eventPage({ id, title: e.title, accent: e.accent, items: items.slice((page - 1) * PER_PAGE, page * PER_PAGE), total: items.length, page, pages }))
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
        const out = { ...head, 'content-type': name.endsWith('.gif') ? 'image/gif' : 'image/jpeg', 'content-length': fs.statSync(file).size, 'cache-control': 'private, max-age=3600' }
        if (url.searchParams.has('dl')) out['content-disposition'] = `attachment; filename="${name}"`
        res.writeHead(200, out)
        return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
      }
      if (!ID_RE.test(id) || extra !== undefined) return html(404, () => messagePage('Link không đúng', 'Hãy quét lại mã QR trên màn hình quầy chụp ảnh.'))
      if (m?.gone) return html(410, () => messagePage('Ảnh không còn trên web', m.gone === 'expired' ? 'Ảnh đã quá thời gian lưu nên đã được xoá.' : 'Ảnh này đã được xoá.'))
      // Booth mất mạng thì khách có thể quét mã trước khi ảnh lên tới: trang tự kiểm tra lại.
      if (!m) return html(404, (n) => albumPage({ id, title: '', accent: '#e8505b', ready: [], total: 0 }, n))
      return html(200, (n) => albumPage({ id, title: m.title, accent: m.accent, ready: m.files.filter((f) => f !== THUMB && has(id, f)), total: m.files.filter((f) => f !== THUMB).length, fresh: now() - m.createdAt < WAIT_MAX, expiresAt: m.expiresAt }, n))
    }
  }
}
