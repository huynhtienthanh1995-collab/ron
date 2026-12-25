// "Đặt nhiều booth": giữ khung và màn hình chờ đã đặt cho từng booth, tự gửi khi booth có mạng.
// Danh sách nằm trong db.json, ảnh nằm trong data/dat-san, nên đóng trang hay khởi động lại máy chủ vẫn còn.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { deepen, INK_VERSION } from './accent.mjs'

/** Bản app đầu tiên có hình nền màn hình chờ. */
export const WELCOME_VERSION = '0.1.22'
/** Số booth làm cùng lúc của mỗi công ty: mỗi booth đang giữ một file trong bộ nhớ máy chủ. */
const AT_ONCE = 3
/** Đứt mạng quá nhiều lần khi đang gửi thì thôi, chờ người xem lại. */
const TRIES = 10
const DAY = 86400000
const WAIT_MAX = 60 * DAY
/** Ảnh vừa tải lên mà chưa ai dùng thì giữ thêm chừng này. */
const ORPHAN_MS = 3600000
const DIR_MAX = 1e9
/** Ảnh đang chờ của mỗi công ty mua, và của mọi công ty mua cộng lại: chừa chỗ cho chủ phần mềm. */
const ORG_MAX = 150e6
const ORGS_MAX = 700e6
/** Tổng số booth làm cùng lúc, tính cả các công ty mua. */
const ALL_AT_ONCE = 9

const atLeast = (v, min) => String(v ?? '').localeCompare(min, 'en', { numeric: true }) >= 0
/** Hết ngày đó theo giờ Việt Nam; NaN nếu ngày sai. */
const endOfDay = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00+07:00`) + DAY - 1 : NaN)
const dayText = (t) => new Date(t + 7 * 3600000).toISOString().slice(0, 10).split('-').reverse().join('/')

/** Lỗi vì mạng, sẽ tự thử lại. Lỗi khác là booth đã từ chối, phải có người xem. */
class Later extends Error {}
/** Bị huỷ hoặc bị cài đặt mới hơn thay. */
class Dropped extends Error {}
const NETWORK = /Không tải được file|Không gửi được nội dung|fetch failed|aborted|timeout|không phản hồi/i

/** opts: db, dir, now(), room() còn chỗ trên ổ đĩa không, remote() trả về phần hỗ trợ từ xa. */
export function createPresets({ db, dir, now, room, remote }) {
  const orgOf = (email) => db.data.customers[email]?.org ?? ''
  const all = (db.data.presets ??= {})
  const keyOf = (email, machine) => `${email}|${machine}`
  /** Booth đang được gửi: khoá → preset. */
  const running = new Map()
  // Máy chủ vừa khởi động lại giữa lúc đang gửi: làm tiếp khi booth gọi về.
  for (const p of Object.values(all)) if (p.state === 'running') p.state = 'waiting'

  const fileOf = (id) => path.join(dir, id)
  /** Ảnh của công ty mua có mã công ty ở đầu tên: công ty này không dùng được ảnh của công ty khác. */
  const goodFile = (id, org) => typeof id === 'string' && /^([0-9a-f]{12}\.)?[0-9a-f]{64}$/.test(id) && (id.includes('.') ? id.split('.')[0] : '') === org && fs.existsSync(fileOf(id))
  const waiting = (p) => p.state === 'waiting' || p.state === 'running'

  const end = (p, state, message) => {
    Object.assign(p, { state, message, step: '', doneAt: now() })
    db.save()
  }
  /** Bỏ cái đã quá hạn, hoặc booth không còn / đã tắt hỗ trợ từ xa. */
  function check(p) {
    if (!waiting(p)) return
    if (now() > p.until) end(p, 'expired', `Quá hạn ${dayText(p.until)} mà chưa áp dụng được nên đã bỏ.`)
    else if (!db.data.booths[keyOf(p.email, p.machine)]?.enabled) end(p, 'cancelled', 'Booth đã tắt hỗ trợ từ xa nên đã bỏ.')
  }

  const needsApp = (p, st) => !(st?.level >= 2) || (p.mainDone && !atLeast(st.version, WELCOME_VERSION)) || (onlyWelcome(p.job) && !atLeast(st.version, WELCOME_VERSION))
  const onlyWelcome = (j) => j.welcome !== 'keep' && !j.event && !j.frames.length && !j.text && !j.accent

  /** Gửi một lệnh rồi chờ booth trả lời. Khách đang chụp thì đợi khách xong. */
  async function ask(p, type, args = {}) {
    const key = keyOf(p.email, p.machine)
    const alive = () => {
      if (all[key] !== p || p.state !== 'running') throw new Dropped()
      const b = remote().peek(p.email, p.machine)
      if (!b?.online) throw new Later('Booth mất kết nối giữa chừng.')
      return b
    }
    const nap = () => new Promise((r) => setTimeout(r, 200).unref?.())
    while (alive().status.busy) await nap()
    const [status, r] = remote().command(p.email, p.machine, type, typeof args === 'function' ? args() : args)
    if (status !== 200) throw new Later(r.error)
    for (;;) {
      await nap()
      const got = remote().result(r.id)
      if (!got) throw new Later('Mất kết quả của booth.')
      if (got.state === 'done') {
        try {
          return { message: got.message, data: got.data ? JSON.parse(got.data.toString('utf8')) : null }
        } catch {
          throw new Later('Booth gửi nội dung hỏng.')
        }
      }
      if (got.state === 'failed') throw new (NETWORK.test(got.message) ? Later : Error)(got.message)
      if (got.state !== 'queued' && got.state !== 'sent') throw new Later(got.message)
      alive()
    }
  }

  const step = (p, text) => {
    p.step = text
  }
  const sendFile = async (p, type, args, file) => {
    const buf = await fs.promises.readFile(fileOf(file)).catch(() => null)
    if (!buf) throw new Error('Ảnh trên máy chủ không còn, hãy đặt lại.')
    return ask(p, type, () => ({ ...args, file: remote().putFile(p.email, p.machine, buf) }))
  }

  /** Đưa các khung lên booth, chưa đụng tới sự kiện nào. Trả về mã khung và mô tả. */
  async function sendFrames(p, d) {
    const ids = []
    const notes = []
    for (const [i, f] of p.job.frames.entries()) {
      step(p, `Đang gửi khung ${i + 1}/${p.job.frames.length}…`)
      const mark = `${f.file}|${f.name}`
      let id = p.sent[mark]?.id
      if (!id || !d.templates.some((t) => t.id === id && t.name === f.name)) {
        const old = p.job.replace && d.templates.find((t) => t.name === f.name)
        // Tạo khung trống trước rồi mới thay ảnh: khung không tự chen vào sự kiện khách đang dùng.
        if (!old && !(p.blank && d.templates.some((t) => t.id === p.blank))) {
          p.blank = (await ask(p, 'template.save', { template: '', value: { name: f.name, showCaption: false } })).data.id
          d.templates.push({ id: p.blank, name: f.name })
          db.save()
        } else if (!old) await ask(p, 'template.save', { template: p.blank, value: { name: f.name } })
        id = old ? old.id : p.blank
        let r
        try {
          r = await sendFile(p, 'template.overlay', { template: id, name: f.name }, f.file)
        } catch (e) {
          if (!old && !(e instanceof Later) && !(e instanceof Dropped)) {
            await ask(p, 'template.remove', { template: id }).catch(() => undefined)
            p.blank = ''
          }
          throw e instanceof Later || e instanceof Dropped ? e : new Error(`Khung "${f.name}": ${e.message}`)
        }
        if (!old) p.blank = ''
        p.sent[mark] = { id, note: r.message.slice(r.message.lastIndexOf('": ') + 3).replace(/\.$/, '') }
        db.save()
      }
      ids.push(id)
      notes.push(`${f.name} (${p.sent[mark].note})`)
    }
    return { ids, notes }
  }

  async function sendWelcome(p) {
    const { job } = p
    if (job.welcome === 'set') {
      step(p, 'Đang gửi hình nền…')
      await sendFile(p, 'event.image', { event: p.target, use: 'welcome' }, p.pic)
    }
    await ask(p, 'event.save', { event: p.target, value: job.welcome === 'set' ? { welcomeDim: job.dim, welcomeHideText: job.hide } : { drop: ['welcome'] } })
  }

  /** Làm trọn một booth. Chuẩn bị xong hết mới chuyển sự kiện, nên lỗi giữa chừng thì khách vẫn thấy sự kiện cũ. */
  async function apply(p, version) {
    const { job } = p
    step(p, 'Đang xem khung và sự kiện trên booth…')
    const d = (await ask(p, 'event.list')).data
    const current = d.events.find((e) => e.id === d.current)
    if (p.mainDone) {
      // Phần trước đã xong, chỉ còn hình nền chờ app được cập nhật.
      if (!d.events.some((e) => e.id === p.target)) throw new Error('Booth không còn sự kiện đã đặt nên không đổi hình nền.')
      await sendWelcome(p)
      return `${p.message} Đã đổi hình nền.`
    }
    let target = current
    if (job.event) {
      target = d.events.find((e) => e.name === job.event.name && e.date === job.event.date)
      if (!target) {
        step(p, 'Đang tạo sự kiện…')
        // Bỏ link album của sự kiện cũ, kẻo khách mới mở nhầm album của khách trước.
        const r = await ask(p, 'event.save', { event: '', copyOf: current?.id ?? '', value: { ...job.event, albumUrl: '' } })
        target = { id: r.data.id, name: job.event.name, templateIds: current?.templateIds ?? d.templates.map((t) => t.id) }
      }
    } else if (!current) throw new Error('Booth chưa chọn sự kiện đang chạy.')
    else if (p.eventName && current.name !== p.eventName) throw new Error(`Booth đã chuyển từ sự kiện "${p.eventName}" sang "${current.name}" nên chưa áp dụng. Muốn đặt cho sự kiện này thì áp dụng lại.`)
    p.target = target.id
    const { ids, notes } = await sendFrames(p, d)
    if (ids.length) {
      step(p, 'Đang chọn khung cho sự kiện…')
      await ask(p, 'event.templates', { event: target.id, templates: job.only ? ids : [...new Set([...target.templateIds, ...ids])] })
    }
    const welcome = job.welcome !== 'keep' && atLeast(version, WELCOME_VERSION)
    if (welcome) await sendWelcome(p)
    const value = {
      ...(job.text ? { welcomeText: job.text } : {}),
      ...(job.accent ? { accentColor: atLeast(version, INK_VERSION) ? job.accent : deepen(job.accent) } : {})
    }
    if (Object.keys(value).length) {
      step(p, 'Đang lưu màu và lời chào…')
      await ask(p, 'event.save', { event: target.id, value })
    }
    if (target.id !== d.current) {
      step(p, 'Đang chuyển sự kiện…')
      await ask(p, 'event.select', { event: target.id })
    }
    p.mainDone = true
    return `Xong, sự kiện "${target.name}"${notes.length ? ': ' + notes.join(', ') : ''}.`
  }

  async function run(key, p, version) {
    running.set(key, p)
    Object.assign(p, { state: 'running', step: 'Đang bắt đầu…' })
    try {
      const wasDone = p.mainDone
      const message = await apply(p, version)
      if (all[key] !== p || p.state !== 'running') return
      // Booth bản cũ: phần làm được đã xong, hình nền để chờ tới khi app được cập nhật.
      if (!wasDone && p.job.welcome !== 'keep' && !atLeast(version, WELCOME_VERSION)) {
        Object.assign(p, { state: 'waiting', message, step: '', tries: 0 })
        db.save()
      } else end(p, 'done', message)
    } catch (e) {
      if (e instanceof Dropped || all[key] !== p || p.state !== 'running') return
      p.tries++
      if (e instanceof Later && p.tries < TRIES) {
        Object.assign(p, { state: 'waiting', step: '' })
        db.save()
      } else end(p, 'failed', e.message)
    } finally {
      running.delete(key)
    }
  }

  const str = (v, n) => String(v ?? '').trim().slice(0, n)
  /** Kiểm tra nội dung đặt sẵn từ trang quản lý; ném lỗi bằng chữ cho người dùng. */
  function cleanJob(j = {}, org = '') {
    const job = {
      event: j.event ? { name: str(j.event.name, 150), date: str(j.event.date, 10) } : null,
      frames: (Array.isArray(j.frames) ? j.frames : []).map((f) => ({ file: f?.file, name: str(f?.name, 80) })),
      only: j.only === true,
      replace: j.replace === true,
      welcome: ['set', 'default'].includes(j.welcome) ? j.welcome : 'keep',
      wide: j.wide || '',
      tall: j.tall || '',
      dim: j.dim,
      hide: j.hide === true,
      text: str(j.text, 300),
      accent: str(j.accent, 20).toLowerCase()
    }
    if (job.event && (!job.event.name || Number.isNaN(endOfDay(job.event.date)))) throw new Error('Nhập tên và ngày của sự kiện mới.')
    if (job.accent && !/^#[0-9a-f]{6}$/.test(job.accent)) throw new Error('Màu chủ đạo không hợp lệ.')
    if (job.frames.length > 20) throw new Error('Tối đa 20 khung một lần.')
    if (job.frames.some((f) => !f.name)) throw new Error('Khung cần có tên.')
    if (job.welcome === 'set') {
      if (!job.wide && !job.tall) throw new Error('Chọn hình nền cho màn hình chờ.')
      if (!Number.isInteger(job.dim) || job.dim < 0 || job.dim > 80) throw new Error('Độ tối của hình nền từ 0 đến 80, số nguyên.')
    }
    const files = [...job.frames.map((f) => f.file), ...(job.welcome === 'set' ? [job.wide, job.tall].filter(Boolean) : [])]
    if (!files.every((f) => goodFile(f, org))) throw new Error('Ảnh trên máy chủ không còn, bấm Áp dụng lại.')
    if (!job.event && !job.frames.length && job.welcome === 'keep' && !job.text && !job.accent) throw new Error('Chưa có gì để áp dụng: chọn khung, màu hoặc đổi màn hình chờ.')
    return job
  }

  /** Dòng trạng thái cho trang quản lý. */
  function text(p, b) {
    if (p.state === 'running') return b.online && b.status.busy ? 'Đang đợi khách chụp xong…' : p.step
    if (p.state !== 'waiting') return p.message
    const until = ` Chờ đến hết ngày ${dayText(p.until)}.`
    if (needsApp(p, b.status)) return `${p.mainDone ? p.message + ' Còn hình nền' : 'Đang'} chờ booth cập nhật app lên ${p.mainDone || onlyWelcome(p.job) ? WELCOME_VERSION : '0.1.10'} trở lên.${until}`
    if (!b.online) return `Đang chờ booth có mạng để ${p.mainDone ? 'đổi hình nền' : p.tries ? 'làm tiếp' : 'áp dụng'}.${until}`
    return b.status.busy ? 'Đang đợi khách chụp xong…' : 'Đang chờ tới lượt…'
  }
  const what = ({ event, frames, welcome, text: hello, accent }) =>
    [event ? `sự kiện mới "${event.name}"` : 'sự kiện đang chạy', frames.length && `${frames.length} khung`, welcome === 'set' && 'hình nền', welcome === 'default' && 'nền mặc định', hello && 'lời chào', accent && `màu ${accent}`].filter(Boolean).join(', ')

  const find = (email, machine) => all[keyOf(email, machine)]

  return {
    /** Nhận một ảnh khung hoặc hình nền; tên file là mã băm nên gửi lại không tốn thêm chỗ. */
    async upload(buf, org = '') {
      const png = buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      if (!png && buf.subarray(0, 3).toString('hex') !== 'ffd8ff') return [400, { error: 'Chỉ nhận ảnh PNG hoặc JPG.' }]
      const id = (org && `${org}.`) + crypto.createHash('sha256').update(buf).digest('hex')
      if (goodFile(id, org)) {
        const t = new Date()
        await fs.promises.utimes(fileOf(id), t, t)
        return [200, { id }]
      }
      await fs.promises.mkdir(dir, { recursive: true })
      let [used, orgs, mine] = [0, 0, 0]
      for (const f of await fs.promises.readdir(dir)) {
        const { size } = await fs.promises.stat(fileOf(f)).catch(() => ({ size: 0 }))
        used += size
        if (/^[0-9a-f]{12}\./.test(f)) orgs += size
        if (org && f.startsWith(`${org}.`)) mine += size
      }
      if (!room() || used + buf.length > DIR_MAX || (org && (mine + buf.length > ORG_MAX || orgs + buf.length > ORGS_MAX))) return [507, { error: 'Máy chủ sắp hết chỗ cho ảnh đang chờ. Huỷ bớt các booth đang chờ rồi thử lại.' }]
      const tmp = fileOf(`${id}.${crypto.randomBytes(4).toString('hex')}.part`)
      await fs.promises.writeFile(tmp, buf)
      await fs.promises.rename(tmp, fileOf(id))
      return [200, { id }]
    },

    /** Đặt sẵn cho các booth đã chọn. Cài đặt mới thay cái đang chờ của booth đó. */
    set({ booths, job: raw, until }, org = '') {
      let job
      const end_ = endOfDay(String(until ?? ''))
      try {
        job = cleanJob(raw, org)
        if (!(end_ > now()) || end_ > now() + WAIT_MAX) throw new Error('Ngày hết hạn chờ phải từ hôm nay đến 60 ngày tới.')
        if (!Array.isArray(booths) || !booths.length || booths.length > 200) throw new Error('Đánh dấu ít nhất một booth.')
      } catch (e) {
        return [400, { error: e.message }]
      }
      const list = booths.map((x) => ({ email: String(x?.email ?? ''), machine: String(x?.machine ?? ''), screen: x?.screen }))
      if (list.some((x) => !db.data.booths[keyOf(x.email, x.machine)]?.enabled || !db.data.customers[x.email]?.machines[x.machine])) return [409, { error: 'Có booth vừa tắt hỗ trợ từ xa, xem lại danh sách booth.' }]
      const both = job.welcome === 'set' && job.wide && job.tall
      if (both && list.some((x) => x.screen !== 'wide' && x.screen !== 'tall')) return [400, { error: 'Chọn hướng màn hình cho từng booth đã đánh dấu.' }]
      for (const x of list) {
        const key = keyOf(x.email, x.machine)
        const old = all[key]
        // Nhớ khung đã gửi lần trước, để đặt lại không thêm khung trùng.
        const sent = Object.fromEntries(Object.entries(old?.sent ?? {}).slice(-50))
        all[key] = { email: x.email, machine: x.machine, job, pic: both ? job[x.screen] : job.wide || job.tall, state: 'waiting', step: '', message: '', tries: 0, at: now(), until: end_, eventName: job.event ? '' : db.data.booths[key].status?.event ?? '', target: '', mainDone: false, blank: old?.blank ?? '', sent }
      }
      db.save()
      return [200, { ok: true }]
    },

    cancel(email, machine) {
      const p = find(email, machine)
      if (!p || !waiting(p)) return [409, { error: 'Booth này không còn gì đang chờ.' }]
      end(p, 'cancelled', p.mainDone ? `${p.message} Đã huỷ phần hình nền.` : p.state === 'running' || p.tries ? 'Đã huỷ giữa chừng, có thể một phần đã gửi tới booth.' : 'Đã huỷ.')
      return [200, { ok: true }]
    },

    retry(email, machine) {
      const p = find(email, machine)
      if (p?.state !== 'failed' || now() > p.until) return [409, { error: 'Không thử lại được nữa, hãy đặt lại từ đầu.' }]
      Object.assign(p, { state: 'waiting', tries: 0, message: p.mainDone ? p.message : '' })
      db.save()
      return [200, { ok: true }]
    },

    /** Booth vừa gọi về: có gì đang chờ thì làm. Gọi trước khi giao lệnh, nên lệnh đầu tiên đi ngay trong lượt này. */
    seen(email, machine, status) {
      const key = keyOf(email, machine)
      const p = all[key]
      if (!p || running.has(key)) return
      check(p)
      if (p.state !== 'waiting' || status.busy || running.size >= ALL_AT_ONCE || [...running.values()].filter((x) => orgOf(x.email) === orgOf(email)).length >= AT_ONCE || needsApp(p, status)) return
      void run(key, p, status.version)
    },
    /** Booth vừa tắt hỗ trợ từ xa. */
    off(email, machine) {
      const p = find(email, machine)
      if (p) check(p)
    },

    view(b) {
      const p = find(b.email, b.machine)
      if (!p) return null
      check(p)
      return { state: p.state, what: what(p.job), text: text(p, b), at: p.doneAt && !waiting(p) ? p.doneAt : p.at, retry: p.state === 'failed' && now() <= p.until }
    },

    /** Bỏ ảnh không còn booth nào chờ. */
    async sweep() {
      for (const [key, p] of Object.entries(all)) {
        check(p)
        if (!db.data.customers[p.email]?.machines[p.machine]) delete all[key]
      }
      const keep = new Set()
      for (const p of Object.values(all)) if (waiting(p) || (p.state === 'failed' && now() <= p.until)) for (const f of [...p.job.frames.map((x) => x.file), p.job.wide, p.job.tall]) keep.add(f)
      for (const f of await fs.promises.readdir(dir).catch(() => [])) {
        const st = await fs.promises.stat(fileOf(f)).catch(() => null)
        if (!keep.has(f) && st && Date.now() - st.mtimeMs > ORPHAN_MS) await fs.promises.rm(fileOf(f), { force: true })
      }
    }
  }
}
