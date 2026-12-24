// Hỗ trợ từ xa: giữ tình trạng các booth và hàng lệnh chờ booth tới lấy.
import crypto from 'node:crypto'

const PAPERS = ['4x6', '2x6', '5x7', '6x8']
const DRIVERS = ['webcam', 'canon', 'sony', 'gphoto2']
/** Lệnh chờ quá lâu thì bỏ, để booth có mạng lại không tự in thử hay cập nhật giữa sự kiện. */
export const COMMAND_TTL = 2 * 60000
/** Đã giao cho booth mà quá lâu không thấy trả lời. */
const ANSWER_TTL = 3 * 60000
export const ONLINE_MS = 50000
const LOG_MAX = 50
const SAVE_EVERY = 5 * 60000

const str = (v, n = 200) => String(v ?? '').slice(0, n)
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : [])

/** Chỉ giữ đúng những trường cần, cắt ngắn: booth là máy của khách nên không tin nội dung gửi lên. */
export function cleanStatus(s = {}) {
  s = s && typeof s === 'object' ? s : {}
  const cam = s.camera ?? {}
  const up = s.update ?? {}
  return {
    name: str(s.name, 100),
    version: str(s.version, 30),
    platform: str(s.platform, 20),
    event: str(s.event, 150),
    printCount: num(s.printCount),
    printLimit: num(s.printLimit),
    busy: s.busy === true,
    camera: { driver: DRIVERS.includes(cam.driver) ? cam.driver : 'webcam', connected: cam.connected === true, model: str(cam.model, 100), message: str(cam.message, 300) },
    printEnabled: s.printEnabled === true,
    printers: list(s.printers, 4)
      .filter((p) => PAPERS.includes(p?.paper))
      .map((p) => ({
        paper: p.paper,
        name: str(p.name),
        size: str(p.size),
        driverSaved: p.driverSaved === true,
        adjust: { scale: num(p.adjust?.scale), x: num(p.adjust?.x), y: num(p.adjust?.y), gap: num(p.adjust?.gap) }
      })),
    printerNames: list(s.printerNames, 40).map((n) => str(n)),
    defaultPrinter: str(s.defaultPrinter),
    update: { state: str(up.state, 20), latest: str(up.latest, 30), progress: num(up.progress), error: str(up.error, 300) },
    errors: list(s.errors, 5).map((e) => ({ at: num(e?.at), text: str(e?.text, 300) }))
  }
}

/** Kiểm tra lệnh từ trang quản lý; trả về tham số sạch hoặc null. */
export function cleanCommand(type, a = {}) {
  const paper = PAPERS.includes(a?.paper) ? a.paper : null
  switch (type) {
    case 'printer.enable':
      return typeof a.enabled === 'boolean' ? { enabled: a.enabled } : null
    case 'printer.select':
      return paper && typeof a.name === 'string' && a.name.length <= 200 ? { paper, name: a.name } : null
    case 'printer.adjust': {
      const v = a.adjust ?? {}
      return paper && ['scale', 'x', 'y', 'gap'].every((k) => Number.isFinite(v[k])) ? { paper, adjust: { scale: v.scale, x: v.x, y: v.y, gap: v.gap } } : null
    }
    case 'printer.test':
      return paper ? { paper } : null
    case 'camera.reconnect':
      return { force: a?.force === true }
    case 'camera.driver':
      return DRIVERS.includes(a?.driver) ? { driver: a.driver, force: a.force === true } : null
    case 'app.update':
      return {}
    default:
      return null
  }
}

export function createRemote({ db, now }) {
  const booths = (db.data.booths ??= {})
  const keyOf = (email, machine) => `${email}|${machine}`
  let watchedAt = 0

  /** Lệnh quá hạn: chưa giao thì huỷ, đã giao mà không thấy trả lời thì ghi rõ là không biết kết quả. */
  function expire(b) {
    for (const c of b.log) {
      if (c.state === 'queued' && now() - c.at > COMMAND_TTL) Object.assign(c, { state: 'expired', message: 'Booth không kết nối, đã huỷ lệnh.' })
      if (c.state === 'sent' && now() - c.sentAt > ANSWER_TTL) Object.assign(c, { state: 'unknown', message: 'Booth đã nhận lệnh nhưng chưa trả lời.' })
    }
  }

  return {
    /** Booth gọi về (đã kiểm tra phiên đăng nhập). */
    poll(email, machine, body) {
      const key = keyOf(email, machine)
      if (body.enabled !== true) {
        if (booths[key]) {
          booths[key].enabled = false
          for (const c of booths[key].log) if (c.state === 'queued') Object.assign(c, { state: 'expired', message: 'Booth đã tắt hỗ trợ từ xa.' })
          db.save()
        }
        return { commands: [] }
      }
      const b = (booths[key] ??= { email, machine, log: [], savedAt: 0 })
      let dirty = !b.enabled || now() - b.savedAt > SAVE_EVERY
      b.enabled = true
      b.seen = now()
      b.status = cleanStatus(body.status)
      for (const r of list(body.results, 20)) {
        const c = b.log.find((x) => x.id === r?.id && (x.state === 'sent' || x.state === 'unknown'))
        if (!c) continue
        Object.assign(c, { state: r.ok === true ? 'done' : 'failed', message: str(r.message, 400), doneAt: now() })
        dirty = true
      }
      expire(b)
      const ready = b.log.filter((c) => c.state === 'queued').reverse()
      for (const c of ready) Object.assign(c, { state: 'sent', sentAt: now() })
      if (dirty || ready.length) {
        b.savedAt = now()
        db.save()
      }
      // Có người đang mở trang quản lý thì hỏi dày hơn để lệnh chạy gần như ngay.
      return { commands: ready.map(({ id, type, args }) => ({ id, type, args })), next: now() - watchedAt < 60000 ? 3000 : 15000 }
    },

    list() {
      watchedAt = now()
      const out = []
      for (const [key, b] of Object.entries(booths)) {
        const c = db.data.customers[b.email]
        // Khách bị xoá máy thì bỏ luôn booth.
        if (!c?.machines[b.machine]) {
          delete booths[key]
          continue
        }
        if (!b.enabled) continue
        expire(b)
        out.push({ email: b.email, machine: b.machine, owner: c.name ?? '', seen: b.seen, online: now() - b.seen < ONLINE_MS, status: b.status, log: b.log.slice(0, 20) })
      }
      out.sort((x, y) => Number(y.online) - Number(x.online) || y.seen - x.seen)
      return { booths: out, now: now() }
    },

    command(email, machine, type, args) {
      const b = booths[keyOf(email, machine)]
      if (!b?.enabled || !db.data.customers[email]?.machines[machine]) return [404, { error: 'Booth này không bật hỗ trợ từ xa.' }]
      if (now() - b.seen >= ONLINE_MS) return [409, { error: 'Booth đang mất kết nối, chưa gửi được lệnh.' }]
      const clean = cleanCommand(type, args)
      if (!clean) return [400, { error: 'Lệnh không hợp lệ.' }]
      expire(b)
      const same = JSON.stringify(clean)
      if (b.log.some((c) => (c.state === 'queued' || c.state === 'sent') && c.type === type && JSON.stringify(c.args) === same)) {
        return [409, { error: 'Lệnh này đang chạy, đợi booth trả lời.' }]
      }
      const cmd = { id: crypto.randomUUID(), type, args: clean, at: now(), state: 'queued' }
      b.log.unshift(cmd)
      b.log.length = Math.min(b.log.length, LOG_MAX)
      db.save()
      return [200, { id: cmd.id }]
    }
  }
}

const FAIL_MAX = 8
const LOCK_MS = 15 * 60000

/** Khoá tạm một địa chỉ mạng khi nhập sai mật khẩu quản lý nhiều lần. */
export function createLockout({ now }) {
  const fails = new Map()
  /** Sau reverse proxy của NAS thì địa chỉ thật là mục cuối của X-Forwarded-For (do proxy ghi thêm). */
  const who = (req) => {
    const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim()
    const ip = (xff || req.socket?.remoteAddress || '?').replace(/^::ffff:/, '')
    // IPv6: một nhà có cả dải /64, tính chung.
    return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip
  }
  return {
    locked(req) {
      const f = fails.get(who(req))
      return Boolean(f && f.n >= FAIL_MAX && now() - f.at < LOCK_MS)
    },
    fail(req) {
      for (const [k, f] of fails) if (now() - f.at >= LOCK_MS) fails.delete(k)
      const f = fails.get(who(req)) ?? { n: 0 }
      fails.set(who(req), { n: f.n + 1, at: now() })
    },
    ok(req) {
      fails.delete(who(req))
    }
  }
}
