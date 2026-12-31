// Hỗ trợ từ xa: giữ tình trạng các booth và hàng lệnh chờ booth tới lấy.
import crypto from 'node:crypto'

const PAPERS = ['4x6', '2x6', '5x7', '6x8', 'A4']
const DRIVERS = ['webcam', 'canon', 'sony', 'lumix', 'gphoto2']
/** Lệnh chờ quá lâu thì bỏ, để booth có mạng lại không tự in thử hay cập nhật giữa sự kiện. */
export const COMMAND_TTL = 2 * 60000
/** Đã giao cho booth mà quá lâu không thấy trả lời. */
const ANSWER_TTL = 3 * 60000
export const ONLINE_MS = 50000
const LOG_MAX = 50
const LABEL_MAX = 60
/** Ảnh, danh sách chuyển qua máy chủ chỉ giữ trong bộ nhớ chừng này rồi bỏ. */
const KEEP_MS = 5 * 60000
const MEMORY_MAX = 120e6
/** Người xem thôi hỏi hình chừng này thì coi như đã đóng trang. */
const LIVE_IDLE_MS = 8000
const LIVE_WAIT_MS = 3000
const SAVE_EVERY = 5 * 60000

/** Ba công tắc hỗ trợ từ xa mà máy chính bật thay được. */
const WHAT = ['enabled', 'photos', 'live']

const str = (v, n = 200) => String(v ?? '').slice(0, n)
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : [])
const COUNTS = ['sessions', 'phone', 'gifs', 'photos', 'prints', 'lastAt']
const counts = (o, keys) => Object.fromEntries(keys.map((k) => [k, Math.max(0, num(o?.[k]))]))

/** Chỉ giữ đúng những trường cần, cắt ngắn: booth là máy của khách nên không tin nội dung gửi lên. */
export function cleanStatus(s = {}) {
  s = s && typeof s === 'object' ? s : {}
  const cam = s.camera ?? {}
  const up = s.update ?? {}
  return {
    level: num(s.level),
    photos: s.photos === true,
    live: s.live === true,
    byMain: WHAT.filter((w) => list(s.byMain, 3).includes(w)),
    refused: WHAT.filter((w) => list(s.refused, 3).includes(w)),
    albumUrl: /^https?:\/\/\S+$/.test(str(s.albumUrl, 500)) ? str(s.albumUrl, 500) : '',
    name: str(s.name, 100),
    version: str(s.version, 30),
    platform: str(s.platform, 20),
    event: str(s.event, 150),
    printCount: num(s.printCount),
    printLimit: num(s.printLimit),
    busy: s.busy === true,
    camera: { driver: DRIVERS.includes(cam.driver) ? cam.driver : 'webcam', connected: cam.connected === true, model: str(cam.model, 100), message: str(cam.message, 300) },
    printEnabled: s.printEnabled === true,
    printers: list(s.printers, PAPERS.length)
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
    errors: list(s.errors, 5).map((e) => ({ at: num(e?.at), text: str(e?.text, 300) })),
    // null: booth bản cũ, chưa gửi số liệu.
    stats: Array.isArray(s.stats)
      ? list(s.stats, 40).map((e) => ({
          id: str(e?.id, 100),
          name: str(e?.name, 150),
          date: str(e?.date, 20),
          current: e?.current === true,
          ...counts(e, [...COUNTS, 'printLimit']),
          // null: booth bản cũ, chưa tách số theo ngày.
          days: Array.isArray(e?.days) ? list(e.days, 60).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d?.day)).map((d) => ({ day: d.day, ...counts(d, COUNTS) })) : null
        }))
      : null
  }
}

/** Lệnh có nội dung dài hoặc riêng tư: booth tự kiểm tra kỹ, máy chủ chỉ chuyển tiếp và không ghi nội dung vào nhật ký. */
const FORWARD = new Set([
  'camera.props', 'camera.set', 'printer.sizes', 'printer.size', 'settings.get', 'settings.save', 'app.restart',
  'event.list', 'event.get', 'event.select', 'event.templates', 'event.save', 'event.image', 'event.resetPrint', 'event.remove',
  'template.get', 'template.save', 'template.detect', 'template.overlay', 'template.remove', 'album.list', 'album.image', 'album.remove', 'report.get'
])
/** Lệnh chỉ để đọc: không ghi nhật ký. Mở album (trang đầu) thì có ghi, vì là ảnh của khách. */
export const isQuiet = (type, a) => ['camera.props', 'printer.sizes', 'settings.get', 'event.list', 'event.get', 'template.get', 'template.detect', 'album.image', 'report.get'].includes(type) || (type === 'album.list' && a.page > 0)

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
    case 'live.start':
      return {}
    default:
      return FORWARD.has(type) && a && typeof a === 'object' && !Array.isArray(a) ? a : null
  }
}

/** Bản app đầu tiên có trang web tải ảnh. */
const WEB_VERSION = '0.1.17'
const atLeast = (v, min) => String(v).localeCompare(min, 'en', { numeric: true }) >= 0

/** seen(email, machine, status), off(email, machine): báo khi booth gọi về, khi booth tắt hỗ trợ từ xa. */
export function createRemote({ db, now, seen = () => {}, off = () => {} }) {
  const booths = (db.data.booths ??= {})
  const keyOf = (email, machine) => `${email}|${machine}`
  // Máy chủ vừa khởi động lại: tham số của lệnh đang chờ đã mất, nên huỷ chứ không giao lệnh rỗng.
  for (const b of Object.values(booths)) for (const c of b.log) if (c.state === 'queued') Object.assign(c, { state: 'expired', message: 'Máy chủ khởi động lại, đã huỷ lệnh.' })
  let watchedAt = 0
  let askedAt = 0
  /** Lệnh đang chạy kèm đủ tham số, chỉ trong bộ nhớ: mã lệnh → { key, c, args, data }. */
  const jobs = new Map()
  /** File trang quản lý tải lên cho booth, chỉ trong bộ nhớ. */
  const files = new Map()

  /** Hình trực tiếp: mỗi booth chỉ giữ khung mới nhất, trong bộ nhớ: khoá booth → { jpeg, rotate, seq, at, watchedAt, waiters }. */
  const lives = new Map()
  const watched = (l) => l.waiters.size > 0 || now() - l.watchedAt < LIVE_IDLE_MS
  const liveOf = (key) => {
    if (!lives.has(key)) lives.set(key, { jpeg: null, rotate: 0, seq: 0, at: 0, watchedAt: now(), waiters: new Set() })
    return lives.get(key)
  }

  /** Bỏ nội dung quá hạn hoặc khi bộ nhớ tạm quá đầy (bỏ cái cũ trước). */
  function sweep() {
    for (const [key, l] of lives) if (!watched(l)) lives.delete(key)
    let total = 0
    for (const [map, size] of [[jobs, (j) => j.data?.length ?? 0], [files, (f) => f.data.length]]) {
      for (const [id, x] of [...map].reverse()) {
        total += size(x)
        if (now() - x.at > KEEP_MS || total > MEMORY_MAX) map.delete(id)
      }
    }
  }

  /** Mọi lệnh của booth, mới trước: nhật ký và các lệnh đọc đang chờ. */
  const commands = (b) => {
    const key = keyOf(b.email, b.machine)
    const quiet = [...jobs.values()].filter((j) => j.key === key && j.quiet).map((j) => j.c)
    return [...quiet.reverse(), ...b.log]
  }

  /** Có người đang mở trang quản lý thì booth hỏi dày hơn. */
  const pace = () => (now() - askedAt < 90000 ? 1000 : now() - watchedAt < 60000 ? 3000 : 15000)

  /** Lệnh quá hạn: chưa giao thì huỷ, đã giao mà không thấy trả lời thì ghi rõ là không biết kết quả. */
  function expire(b) {
    for (const c of commands(b)) {
      if (c.state === 'queued' && now() - c.at > COMMAND_TTL) Object.assign(c, { state: 'expired', message: 'Booth không kết nối, đã huỷ lệnh.' })
      if (c.state === 'sent' && now() - c.sentAt > ANSWER_TTL) Object.assign(c, { state: 'unknown', message: 'Booth đã nhận lệnh nhưng chưa trả lời.' })
    }
  }

  /** Tên người quản lý đặt cho máy. Lưu theo máy chứ không theo tình trạng, để booth gọi về hay đăng nhập lại không ghi đè. */
  const labelOf = (email, machine) => db.data.customers[email]?.machines[machine]?.label ?? ''
  /** Tên hiện ở trang quản lý: tên đã đặt, không có thì tên máy tính. Trống nếu chưa biết. */
  const nameOf = (email, machine) => {
    const b = booths[keyOf(email, machine)]
    return labelOf(email, machine) || b?.status?.name || b?.idle?.name || ''
  }

  const ownMain = (email) => Object.values(db.data.customers[email]?.machines ?? {}).some((m) => m.manager === true)
  /** Có máy chính được phép bật thay cho tài khoản này: máy chính cùng tài khoản, hoặc tài khoản có dấu "Máy của công ty". */
  const hasMain = (email) => ownMain(email) || (db.data.customers[email]?.company === true && Object.keys(db.data.customers).some(ownMain))
  const canAllow = (by, email) => Boolean(by) && (by.email === email || db.data.customers[email]?.company === true)

  /** Ghi kết quả booth trả lời; trả về có gì cần lưu không. */
  function take(b, results) {
    let dirty = false
    for (const r of list(results, 20)) {
      const c = commands(b).find((x) => x.id === r?.id && (x.state === 'sent' || x.state === 'unknown'))
      if (!c) continue
      Object.assign(c, { state: r.ok === true ? 'done' : 'failed', message: str(r.message, 400), doneAt: now() })
      if (b.log.includes(c)) dirty = true
    }
    return dirty
  }

  function command(email, machine, type, args) {
    const b = booths[keyOf(email, machine)]
    if (!b?.enabled || !db.data.customers[email]?.machines[machine]) return [404, { error: 'Booth này không bật hỗ trợ từ xa.' }]
    if (now() - b.seen >= ONLINE_MS) return [409, { error: 'Booth đang mất kết nối, chưa gửi được lệnh.' }]
    const clean = cleanCommand(type, args)
    if (!clean) return [400, { error: 'Lệnh không hợp lệ.' }]
    if (type === 'album.remove' && !(b.status?.level >= 5)) return [409, { error: 'Booth cần bản RonBooth mới hơn để xoá ảnh từ xa.' }]
    if (type === 'report.get' && !(b.status?.level >= 6)) return [409, { error: 'Booth cần bản RonBooth 0.1.31 trở lên để xem báo cáo.' }]
    expire(b)
    const key = keyOf(email, machine)
    const quiet = isQuiet(type, clean)
    const same = JSON.stringify(clean)
    const running = commands(b).find((c) => (c.state === 'queued' || c.state === 'sent') && c.type === type && JSON.stringify(jobs.get(c.id)?.args ?? c.args) === same)
    if (running) return quiet ? [200, { id: running.id }] : [409, { error: 'Lệnh này đang chạy, đợi booth trả lời.' }]
    // Nhật ký lưu ra file chỉ ghi tham số của lệnh ngắn, không ghi mật khẩu Wi-Fi, PIN hay nội dung sự kiện.
    const cmd = { id: crypto.randomUUID(), type, args: FORWARD.has(type) ? {} : clean, at: now(), state: 'queued' }
    jobs.set(cmd.id, { key, c: cmd, args: clean, quiet, at: now(), data: null })
    askedAt = now()
    if (!quiet) {
      b.log.unshift(cmd)
      b.log.length = Math.min(b.log.length, LOG_MAX)
      db.save()
    }
    return [200, { id: cmd.id }]
  }

  return {
    /** Booth đang tắt hỗ trợ từ xa hỏi xem máy chính có bật giúp không. Chỉ giao đúng lệnh bật, không nhận tình trạng. */
    hello(email, machine, body) {
      const key = keyOf(email, machine)
      if (booths[key]?.enabled) {
        booths[key].enabled = false
        off(email, machine)
        db.save()
      }
      if (!hasMain(email)) return { main: false, commands: [] }
      const b = (booths[key] ??= { email, machine, log: [], savedAt: 0, enabled: false })
      b.idle = { seen: now(), name: str(body.name, 100), version: str(body.version, 30), refused: WHAT.filter((w) => list(body.refused, 3).includes(w)) }
      let dirty = take(b, body.results)
      expire(b)
      const ready = b.log.filter((c) => c.state === 'queued')
      for (const c of ready) {
        dirty = true
        Object.assign(c, c.type === 'remote.allow' ? { state: 'sent', sentAt: now() } : { state: 'expired', message: 'Booth đã tắt hỗ trợ từ xa.' })
      }
      if (dirty) db.save()
      return { main: true, commands: ready.filter((c) => c.state === 'sent').map(({ id, type, args }) => ({ id, type, args })), next: pace() }
    },

    /** Máy chính (đã kiểm tra quyền) bật / tắt một công tắc trên booth. */
    allow(by, email, machine, what, on) {
      if (!canAllow(by, email) || !hasMain(email)) return [403, { error: 'Chỉ bật thay được từ app trên máy chính, cho tài khoản có dấu "Máy của công ty". Booth khác phải tự bật tại chỗ bằng PIN.' }]
      const b = booths[keyOf(email, machine)]
      if (!b || !db.data.customers[email].machines[machine] || !WHAT.includes(what) || typeof on !== 'boolean') return [400, { error: 'Lệnh không hợp lệ.' }]
      const seen = b.enabled ? b.seen : b.idle?.seen
      if (!(now() - seen < ONLINE_MS)) return [409, { error: 'Booth đang mất kết nối, chưa gửi được lệnh.' }]
      if (b.enabled && !(b.status?.level >= 4)) return [409, { error: 'Booth cần bản RonBooth mới hơn.' }]
      if (!b.enabled && !(what === 'enabled' && on)) return [409, { error: 'Booth đang tắt hỗ trợ từ xa.' }]
      if (on && (b.enabled ? b.status.refused : b.idle.refused).includes(what)) return [409, { error: 'Mục này đã được tắt tại booth, phải bật lại tại booth bằng PIN.' }]
      expire(b)
      if (b.log.some((c) => c.type === 'remote.allow' && c.args.what === what && (c.state === 'queued' || c.state === 'sent'))) return [409, { error: 'Lệnh này đang chạy, đợi booth trả lời.' }]
      const cmd = { id: crypto.randomUUID(), type: 'remote.allow', args: { what, on }, by: by.machine, at: now(), state: 'queued' }
      b.log.unshift(cmd)
      b.log.length = Math.min(b.log.length, LOG_MAX)
      askedAt = now()
      db.save()
      return [200, { id: cmd.id }]
    },

    /** Booth gọi về (đã kiểm tra phiên đăng nhập). */
    poll(email, machine, body) {
      const key = keyOf(email, machine)
      if (body.enabled !== true) {
        if (booths[key]) {
          booths[key].enabled = false
          for (const c of commands(booths[key])) if (c.state === 'queued') Object.assign(c, { state: 'expired', message: 'Booth đã tắt hỗ trợ từ xa.' })
          off(email, machine)
          db.save()
        }
        return { commands: [] }
      }
      sweep()
      const b = (booths[key] ??= { email, machine, log: [], savedAt: 0 })
      let dirty = !b.enabled || now() - b.savedAt > SAVE_EVERY
      b.enabled = true
      b.seen = now()
      b.status = cleanStatus(body.status)
      delete b.idle
      if (take(b, body.results)) dirty = true
      expire(b)
      seen(email, machine, b.status)
      const ready = commands(b).filter((c) => c.state === 'queued').sort((x, y) => x.at - y.at)
      for (const c of ready) Object.assign(c, { state: 'sent', sentAt: now() })
      if (dirty || ready.some((c) => b.log.includes(c))) {
        b.savedAt = now()
        db.save()
      }
      // Có người đang mở trang quản lý thì hỏi dày hơn để lệnh chạy gần như ngay.
      return { commands: ready.map(({ id, type, args }) => ({ id, type, args: jobs.get(id)?.args ?? args })), main: hasMain(email), revoke: db.data.customers[email]?.company === false && !ownMain(email), next: pace() }
    },

    /** `by`: máy chính đang mở trang trong app, null nếu vào bằng mật khẩu. */
    list(by = null) {
      watchedAt = now()
      const out = []
      const idle = []
      for (const [key, b] of Object.entries(booths)) {
        const c = db.data.customers[b.email]
        // Khách bị xoá máy thì bỏ luôn booth.
        if (!c?.machines[b.machine]) {
          delete booths[key]
          continue
        }
        if (!b.enabled) {
          if (!canAllow(by, b.email) || !b.idle || now() - b.idle.seen >= ONLINE_MS) continue
          expire(b)
          const last = b.log.find((c) => c.type === 'remote.allow' && now() - c.at < KEEP_MS)
          idle.push({ email: b.email, owner: c.name ?? '', machine: b.machine, name: nameOf(b.email, b.machine), version: b.idle.version, refused: b.idle.refused.includes('enabled'), last: last ? { state: last.state, message: last.message ?? '' } : null })
          continue
        }
        expire(b)
        out.push({ email: b.email, machine: b.machine, owner: c.name ?? '', seen: b.seen, online: now() - b.seen < ONLINE_MS, canAllow: canAllow(by, b.email), label: labelOf(b.email, b.machine), host: b.status.name, status: { ...b.status, name: nameOf(b.email, b.machine) }, log: b.log.slice(0, 20) })
      }
      out.sort((x, y) => Number(y.online) - Number(x.online) || y.seen - x.seen)
      return { booths: out, idle, now: now() }
    },

    command,
    nameOf,

    /** Đặt tên cho máy; trống thì dùng lại tên máy tính. Không gửi gì tới booth nên máy đang tắt cũng đổi được. */
    rename(email, machine, label) {
      const machines = db.data.customers[email]?.machines ?? {}
      if (!Object.hasOwn(machines, machine)) return [404, { error: 'Không có máy này.' }]
      if (typeof label !== 'string') return [400, { error: 'Tên không hợp lệ.' }]
      const clean = label.normalize('NFC').replace(/\s+/g, ' ').trim()
      if (clean.length > LABEL_MAX) return [400, { error: `Tên dài quá ${LABEL_MAX} ký tự.` }]
      if (clean) machines[machine].label = clean
      else delete machines[machine].label
      db.save()
      return [200, { name: nameOf(email, machine) || machine }]
    },

    /** Lệnh này gửi tới booth nào: { email, machine }, null nếu lệnh đã hết hạn. */
    target(id) {
      const j = jobs.get(id)
      const b = j && booths[j.key]
      return b ? { email: b.email, machine: b.machine } : null
    },

    /** Tình trạng gần nhất của một booth đang bật hỗ trợ từ xa. */
    peek(email, machine) {
      const b = booths[keyOf(email, machine)]
      return b?.enabled ? { online: now() - b.seen < ONLINE_MS, status: b.status } : null
    },

    /** Gửi lệnh dùng trang web tải ảnh tới mọi booth; `allowed`: tài khoản được đưa ảnh lên. `mine`: chỉ xét booth này. Trả về kết quả từng booth, `skip` là lý do bỏ qua. */
    webAll(allowed, mine = () => true) {
      return Object.values(booths)
        .filter((b) => db.data.customers[b.email]?.machines[b.machine] && mine(b.email, b.machine))
        .map((b) => {
          const st = b.enabled ? b.status : b.idle
          const online = now() - ((b.enabled ? b.seen : b.idle?.seen) ?? 0) < ONLINE_MS
          let skip = ''
          if (!allowed(b.email)) skip = 'tài khoản chưa đánh dấu "Máy của công ty"'
          else if (!online) skip = 'đang mất kết nối'
          else if (!b.enabled) skip = 'chưa bật hỗ trợ từ xa'
          else if (!atLeast(st.version, WEB_VERSION)) skip = `bản ${st.version}, cần cập nhật app`
          else {
            const [status, r] = command(b.email, b.machine, 'settings.save', { value: { share: { qrSource: 'web' } } })
            if (status !== 200) skip = r.error
          }
          return { name: nameOf(b.email, b.machine) || b.machine, skip }
        })
    },

    /** Booth gửi nội dung của một lệnh (danh sách, ảnh). Chỉ nhận cho lệnh đã giao đúng booth đó. */
    wants(email, machine, id) {
      const j = jobs.get(id)
      return Boolean(j && j.key === keyOf(email, machine) && j.c.state === 'sent')
    },
    data(id, buf) {
      const j = jobs.get(id)
      if (j) Object.assign(j, { data: buf, at: now() })
      sweep()
    },

    /** Trang quản lý chờ kết quả một lệnh. */
    result(id) {
      const j = jobs.get(id)
      if (!j) return null
      watchedAt = askedAt = now()
      const b = booths[j.key]
      if (b) expire(b)
      return { state: j.c.state, message: j.c.message ?? '', data: ['done', 'failed'].includes(j.c.state) ? j.data : null }
    },

    /** Booth gửi một khung hình (hoặc rỗng để hỏi thăm). Trả về còn ai xem không; không còn thì xoá hình luôn. */
    putLive(email, machine, jpeg, rotate) {
      const key = keyOf(email, machine)
      const l = lives.get(key)
      if (!l) return false
      if (!booths[key]?.enabled || !watched(l)) {
        lives.delete(key)
        return false
      }
      if (jpeg.length) {
        Object.assign(l, { jpeg, rotate, seq: l.seq + 1, at: now() })
        for (const wake of l.waiters) wake()
      }
      return true
    },
    /** Người xem chờ khung hình mới hơn `after`. null: booth không cho xem; jpeg null: chưa có hình mới. */
    async watchLive(email, machine, after) {
      const b = booths[keyOf(email, machine)]
      if (!b?.enabled || !b.status?.live || !db.data.customers[email]?.machines[machine]) return null
      const l = liveOf(keyOf(email, machine))
      if (l.seq === after || !l.jpeg) {
        await new Promise((done) => {
          const wake = () => {
            clearTimeout(t)
            l.waiters.delete(wake)
            done()
          }
          const t = setTimeout(wake, LIVE_WAIT_MS)
          l.waiters.add(wake)
        })
      }
      l.watchedAt = now()
      return l.seq !== after && l.jpeg ? l : { jpeg: null }
    },

    putFile(email, machine, buf) {
      const key = keyOf(email, machine)
      if (!booths[key]?.enabled) return null
      const id = crypto.randomUUID()
      files.set(id, { key, data: buf, at: now() })
      sweep()
      return id
    },
    file(email, machine, id) {
      const f = files.get(id)
      return f && f.key === keyOf(email, machine) ? f.data : null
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
