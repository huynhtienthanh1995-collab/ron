// Lấy ảnh từ link thư mục Google Drive vào sự kiện tự tạo ở trang /anh. Máy chủ tải ở nền, từng ảnh một, giữ file gốc.
// Đọc bằng Google Drive API với một API key hoặc khoá service account; thư mục để quyền "Bất kỳ ai có đường liên kết".
// Google hay tạm chặn API key tải nhiều file ("automated queries"): API key tải thưa, service account tải song song; bị chặn thì đợi rồi tự tải tiếp.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const API = 'https://www.googleapis.com/drive/v3/files'
const TOKEN = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const FOLDER = 'application/vnd.google-apps.folder'
const ID_RE = /^[\w-]{10,100}$/
const FILES_MAX = 10000
const FOLDERS_MAX = 500
const SIZE_MAX = 150e6
const TRIES = 4
const DOWNLOAD_MAX = 10 * 60000
/** Nhiều ảnh lỗi liền nhau: Google đang chặn hoặc mất mạng, dừng lại thay vì thử hết hàng nghìn ảnh. */
const FAILS_MAX = 5
/** Bị chặn thì đợi 5 phút, lần sau gấp đôi, tối đa 1 giờ. Sau từng này lần liền không tải được ảnh nào thì thôi. */
const PAUSES_MAX = 24
export const LINKS_MAX = 50
/** Service account tải hai ảnh cùng lúc, mỗi ảnh xong nghỉ nửa thời gian vừa làm để NAS không nóng. Bị chặn thì về một ảnh một lượt, cứ STEP ảnh trót lọt lại thêm một. API key luôn tải từng ảnh. */
const LANES = 2
const STEP = 50
const PRIVATE = 'Không mở được thư mục. Trên Drive, bấm Chia sẻ rồi chọn "Bất kỳ ai có đường liên kết".'
const linkOf = (f) => `https://drive.google.com/drive/folders/${f.id}`
const active = (job) => ['run', 'wait', 'pause'].includes(job?.state)

const say = (message, more) => Object.assign(new Error(message), { say: true, ...more })
const gb = (b) => (b >= 1e9 ? `${(b / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} GB` : `${Math.ceil(b / 1e6)} MB`)

/** Mã thư mục trong link Drive; `rk` là khoá đi kèm của một số link cũ. */
export function parseLink(link) {
  let url
  try {
    url = new URL(String(link ?? '').trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') return null
  const id = /\/folders\/([\w-]+)/.exec(url.pathname)?.[1] ?? (/^\/(open|folderview)$/.test(url.pathname) ? url.searchParams.get('id') : null)
  const rk = url.searchParams.get('resourcekey') ?? ''
  return id && ID_RE.test(id) ? { id, rk: /^[\w-]{0,100}$/.test(rk) ? rk : '' } : null
}

/** Nhiều link dán một lần, mỗi link một dòng. Trùng thư mục thì chỉ lấy một. */
export function parseLinks(text) {
  const folders = new Map()
  const bad = []
  for (const link of String(text ?? '').slice(0, 50000).split(/[\s,;]+/).filter(Boolean)) {
    const f = parseLink(link)
    if (f) folders.set(f.id, folders.get(f.id) ?? f)
    else bad.push(link.slice(0, 200))
  }
  return { folders: [...folders.values()], bad }
}

/** Giờ chụp trong ảnh là giờ trên máy ảnh, coi là giờ Việt Nam. */
function takenAt(f) {
  const m = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(f.imageMediaMetadata?.time ?? '')
  return (m && Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}+07:00`)) || Date.parse(f.modifiedTime) || 0
}

/** opts: now(), albums, runner (tiến trình phụ, để thu nhỏ ảnh), calm (nghỉ khi NAS nóng), key(), setKey(), api và wait (đổi khi kiểm thử). */
export function createDrive({ now, albums, runner, calm, key, setKey, api = API, tokenUrl = TOKEN, wait = 2000 }) {
  /** Việc đang chạy và kết quả lần gần nhất của từng sự kiện. */
  const jobs = new Map()

  /** Nội dung file JSON của service account, hoặc null nếu là API key. */
  function account(k) {
    if (!k.startsWith('{')) return null
    try {
      const { client_email: email, private_key: pem } = JSON.parse(k)
      return typeof email === 'string' && crypto.createPrivateKey(pem).asymmetricKeyType === 'rsa' ? { email, pem } : null
    } catch {
      return null
    }
  }
  const kind = () => (key().startsWith('{') ? 'account' : 'key')
  /** Số ảnh được tải cùng lúc ở thời điểm này. */
  const most = () => (kind() === 'account' ? LANES : 1)
  let speed = most()
  let token = null
  /** Phần đăng nhập gửi kèm mỗi lần gọi. Service account đổi khoá lấy mã tạm dùng một giờ. */
  async function auth(using) {
    const a = account(using)
    if (!a) return { 'x-goog-api-key': using }
    if (token?.using !== using || token.exp < Date.now()) {
      const at = Math.floor(Date.now() / 1000)
      const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
      const text = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: a.email, scope: SCOPE, aud: TOKEN, iat: at, exp: at + 3600 })}`
      const r = await fetch(tokenUrl, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${text}.${crypto.sign('sha256', Buffer.from(text), a.pem).toString('base64url')}` }), signal: AbortSignal.timeout(30000) })
      if (r.status === 400 || r.status === 401) throw say('Khoá Google không đúng hoặc đã bị xoá.', { stop: true, key: true })
      if (!r.ok) throw new Error(`mã tạm: ${r.status}`)
      const j = await r.json()
      token = { using, value: j.access_token, exp: Date.now() + (j.expires_in - 300) * 1000 }
    }
    return { authorization: `Bearer ${token.value}` }
  }

  /** Gọi Google, thử lại khi bị giới hạn tốc độ hoặc Google lỗi tạm thời. */
  async function google(id, params, { rk = '', timeout = 30000, using = key() } = {}) {
    for (let i = 1; ; i++) {
      let r
      try {
        r = await fetch(`${api}${id ? `/${id}` : ''}?${new URLSearchParams({ supportsAllDrives: 'true', ...params })}`, { headers: { ...(await auth(using)), ...(rk ? { 'x-goog-drive-resource-keys': rk } : {}) }, signal: AbortSignal.timeout(timeout) })
      } catch (e) {
        if (e.say) throw e
        if (i >= TRIES) throw say('NAS không kết nối được Google Drive. Hãy thử lại sau.', { stop: true, pause: true })
        await new Promise((done) => setTimeout(done, wait * 2 ** i))
        continue
      }
      if (r.ok) return r
      const text = await r.text().catch(() => '')
      if (/API_KEY_INVALID|keyInvalid|API key not valid|API key expired/.test(text)) throw say('Khoá Google không đúng hoặc đã bị xoá.', { stop: true, key: true })
      if (/SERVICE_DISABLED|accessNotConfigured/.test(text)) throw say('Khoá này chưa bật Google Drive API. Bật xong hãy đợi vài phút rồi thử lại.', { stop: true, key: true })
      if (/API_KEY_[A-Z_]*BLOCKED/.test(text)) throw say('Khoá Google đang bị giới hạn. Trong phần cài khoá, hãy cho phép Google Drive API và không giới hạn trang web.', { stop: true, key: true })
      if (r.status === 404) throw say('Không tìm thấy trên Drive.', { missing: true })
      // Mã tạm hết hạn sớm: lấy mã mới một lần.
      if (r.status === 401 && token && i === 1) {
        token = null
        continue
      }
      // Riêng một ảnh hết lượt tải trong ngày: bỏ qua ảnh đó, không bắt cả hàng phải đợi.
      if (/downloadQuotaExceeded/.test(text)) throw say('Ảnh này đã hết lượt tải trên Drive hôm nay.')
      const robot = /automated queries/i.test(text)
      const busy = r.status === 429 || r.status >= 500 || /rateLimitExceeded|QuotaExceeded/i.test(text)
      if (busy && !robot && i < TRIES) {
        await new Promise((done) => setTimeout(done, wait * 2 ** i))
        continue
      }
      console.error('[drive] Google trả lời', r.status, text.replace(/<style[\s\S]*?<\/style>|<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 300))
      if (busy || robot) throw say('Google Drive đang giới hạn lượt tải. Hãy đợi một lúc rồi bấm Lấy lại.', { stop: true, pause: true })
      throw say(`Google Drive từ chối (mã ${r.status}).`)
    }
  }

  async function list(roots, job) {
    const files = []
    let skipped = 0
    let videos = 0
    const folders = [...roots]
    const seen = new Set(roots.map((f) => f.id))
    for (let n = 0; n < folders.length; n++) {
      const { id, rk } = folders[n]
      let page = ''
      do {
        if (job.stopped) return null
        const r = await google('', { q: `'${id}' in parents and trashed = false`, pageSize: '1000', orderBy: 'name', includeItemsFromAllDrives: 'true', fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,resourceKey,imageMediaMetadata(time))', ...(page ? { pageToken: page } : {}) }, { rk: rk && `${id}/${rk}` })
        const j = await r.json()
        for (const f of j.files ?? []) {
          if (f.mimeType === FOLDER) {
            if (!seen.has(f.id) && folders.length < roots.length + FOLDERS_MAX) folders.push({ id: f.id, rk: f.resourceKey ?? '' })
            seen.add(f.id)
            continue
          }
          const ext = { 'image/jpeg': /\.jpe?g$/i, 'image/png': /\.png$/i }[f.mimeType]
          const size = Number(f.size)
          if (!ext || !ID_RE.test(f.id) || !(size > 0 && size <= SIZE_MAX)) {
            skipped++
            if (f.mimeType?.startsWith('video/')) videos++
            continue
          }
          files.push({ id: f.id, rk: f.resourceKey ?? '', name: ext.test(f.name) ? f.name : `${f.name}.${f.mimeType === 'image/png' ? 'png' : 'jpg'}`, size, modified: Date.parse(f.modifiedTime) || 0, at: takenAt(f) })
        }
        if (files.length > FILES_MAX) throw say(`Thư mục có hơn ${FILES_MAX.toLocaleString('vi-VN')} ảnh. Hãy chia thành nhiều thư mục.`)
        page = j.nextPageToken ?? ''
      } while (page)
    }
    return { files, skipped, videos }
  }

  const fetching = new Set()
  /** Tải một ảnh. Trả về 'added', 'old', 'trash'; lỗi có `stop` thì các ảnh sau cũng sẽ lỗi như thế. */
  async function one(event, f) {
    const [status, s] = albums.uploadStart(event, f)
    if (status !== 200) throw say(s.error, { stop: status !== 400 && status !== 413 })
    if (s.state !== 'new') return s.state === 'trash' ? 'trash' : 'old'
    // Hai file giống hệt tên, cỡ, ngày thì là một ảnh.
    if (fetching.has(s.id)) return 'old'
    fetching.add(s.id)
    const tmp = albums.importFile(s.id)
    try {
      const r = await google(f.id, { alt: 'media' }, { rk: f.rk && `${f.id}/${f.rk}`, timeout: DOWNLOAD_MAX })
      let got = 0
      // Không ghi quá dung lượng đã báo, để ổ đĩa không bị đầy ngoài dự tính.
      const limit = new Transform({ transform: (b, _e, done) => ((got += b.length) > f.size ? done(new Error('dài hơn dự kiến')) : done(null, b)) })
      await pipeline(Readable.fromWeb(r.body), limit, fs.createWriteStream(tmp))
      if (got !== f.size) throw new Error('thiếu dữ liệu')
      const small = await runner.run({ op: 'shrink', file: tmp })
      const [done, out] = albums.importDone(event, s.id, s.file, Object.fromEntries(Object.entries(small).map(([n, b]) => [n, Buffer.from(b)])))
      if (done !== 200) throw say(out.error, { stop: done === 507 })
      return 'added'
    } finally {
      fetching.delete(s.id)
      fs.rmSync(tmp, { force: true })
    }
  }

  /** Đợi, thức dậy sớm khi người dùng bấm Dừng hoặc đổi khoá Google. */
  async function sleep(job, ms) {
    const old = key()
    for (const end = Date.now() + ms; !job.stopped && !job.halt && key() === old && Date.now() < end; ) await new Promise((done) => setTimeout(done, Math.min(1000, end - Date.now())))
  }
  /** NAS đang nóng hoặc chủ bấm tạm dừng: đợi tới khi được làm tiếp. */
  async function cool(job) {
    while (calm.blocked() && !job.stopped && !job.halt) {
      job.recent = []
      await sleep(job, wait / 2)
    }
  }
  /** Làm một việc; Google tạm chặn hoặc mất mạng thì đợi rồi tự làm lại. */
  async function patient(job, what) {
    for (let n = 0; ; n++) {
      try {
        return await what()
      } catch (e) {
        if (!e.pause || n >= PAUSES_MAX) throw e
        const old = key()
        const ms = wait * Math.min(1800, 150 * 2 ** n)
        Object.assign(job, { state: 'pause', until: now() + ms })
        await sleep(job, ms)
        if (job.stopped) return null
        Object.assign(job, { state: 'run', until: undefined })
        if (key() !== old) n = -1
      }
    }
  }

  /** Tải mọi ảnh của một sự kiện, cùng lúc tối đa `speed` ảnh. */
  async function work(event, job, files) {
    const need = new Map(files.map((f) => [f, albums.uploadKnown(event, f) ? 0 : f.size]))
    job.left = [...need.values()].reduce((sum, n) => sum + n, 0)
    let next = 0
    let running = 0
    let bad = 0
    let blocked = 0
    let good = 0
    /** Đang bị chặn: mọi lượt cùng đợi một lần. */
    let gate = null
    const over = () => job.stopped || job.halt
    const halt = (error, retry) => Object.assign(job, { halt: true, state: 'error', retry, until: undefined, error })
    async function hold() {
      const old = key()
      const ms = wait * Math.min(1800, 150 * 2 ** blocked++)
      ;[speed, good] = [1, 0]
      Object.assign(job, { state: 'pause', until: now() + ms, recent: [] })
      await sleep(job, ms)
      if (key() !== old) blocked = 0
      gate = null
      if (!over()) Object.assign(job, { state: 'run', until: undefined })
    }
    async function lane() {
      let f = null
      while (!over()) {
        if (gate) await gate
        else if (calm.blocked()) await cool(job)
        else if (running >= speed) {
          if (!f && next >= files.length) return
          await sleep(job, wait / 8)
        } else {
          f ??= files[next++]
          if (!f) return
          running++
          const from = Date.now()
          try {
            const how = await one(event, f)
            job[how]++
            bad = 0
            if (how === 'added') {
              job.recent = [...job.recent, { from, to: Date.now(), size: f.size }].slice(-20)
              if (!gate) blocked = 0
              if (++good % STEP === 0) speed = Math.min(most(), speed + 1)
              await sleep(job, Math.max((Date.now() - from) / 2, most() === 1 || speed === 1 ? wait * (0.5 + Math.random() / 2) : 0))
            }
          } catch (e) {
            if (e.pause && blocked < PAUSES_MAX) {
              gate ??= hold()
              continue
            }
            if (!e.say) console.error('[drive]', e?.message ?? e)
            job.failed++
            if (e.stop || ++bad >= FAILS_MAX) return void halt(e.say ? e.message : 'Nhiều ảnh tải lỗi liền nhau nên đã dừng. Hãy bấm Lấy lại sau ít phút.', Boolean(e.pause || e.key))
          } finally {
            running--
          }
          job.done++
          job.left -= need.get(f)
          f = null
        }
      }
    }
    await Promise.all(Array.from({ length: LANES }, lane))
    if (!over()) job.state = 'done'
  }
  /** Tốc độ gần đây, byte mỗi giây; chưa đủ ảnh để tính thì bỏ trống. */
  function rate({ state, recent }) {
    if (state !== 'run' || !(recent?.length >= 3)) return undefined
    const ms = Date.now() - Math.min(...recent.map((x) => x.from))
    return Math.round((recent.reduce((sum, x) => sum + x.size, 0) / Math.max(ms, 1)) * 1000)
  }

  const rootOf = async (f) => {
    const root = await (await google(f.id, { fields: 'id,name,mimeType' }, { rk: f.rk && `${f.id}/${f.rk}` })).json()
    if (root.mimeType !== FOLDER) throw say('Link này không phải thư mục. Hãy mở thư mục trên Drive rồi chép link.')
    return String(root.name ?? '').slice(0, 150)
  }
  /** Các thư mục đã lấy vào sự kiện. Bản đầu tiên chỉ lưu một thư mục. */
  const saved = (event) => {
    const d = albums.drive(event)
    return d?.folders ?? (d?.id ? [{ id: d.id, rk: d.rk }] : [])
  }

  /** Đọc danh sách ảnh của các thư mục. Trong nhiều link mà có link không mở được thì vẫn lấy các link còn lại. */
  async function prepare(event, folders, job) {
    const roots = []
    const names = []
    const unread = []
    for (const f of folders) {
      try {
        names.push(await rootOf(f))
        roots.push(f)
      } catch (e) {
        if (!e.say || e.stop) throw e
        if (folders.length === 1) throw e.missing ? say(PRIVATE) : e
        unread.push(linkOf(f))
      }
    }
    if (!roots.length) throw say(PRIVATE)
    const found = await list(roots, job)
    if (!found) return []
    if (!found.files.length) throw say(found.videos ? `Thư mục chỉ có video (${found.videos.toLocaleString('vi-VN')} file), không có ảnh JPG hoặc PNG.` : 'Thư mục không có ảnh JPG hoặc PNG nào.')
    const bytes = found.files.reduce((sum, f) => sum + (albums.uploadKnown(event, f) ? 0 : f.size), 0)
    if (bytes > albums.uploadRoom()) throw say(`Ảnh cần tải nặng ${gb(bytes)}, NAS chỉ còn chỗ cho ${gb(albums.uploadRoom())}. Hãy dọn bớt rồi thử lại.`)
    Object.assign(job, { name: names.length > 1 ? `${names[0]} và ${names.length - 1} thư mục khác` : names[0], total: found.files.length, skipped: found.skipped, unread })
    return found.files
  }

  const newJob = (name = '') => ({ state: 'run', name, total: 0, done: 0, added: 0, old: 0, trash: 0, skipped: 0, failed: 0, unread: [], left: 0, recent: [] })
  /** Các sự kiện tải lần lượt, để dán nhiều link một lần không làm NAS quá tải. */
  let tail = Promise.resolve()
  let busy = 0
  /** Xếp hàng tải. `keep` là mọi thư mục của sự kiện, để Lấy lại và làm tiếp sau khi khởi động lại. */
  function enqueue(event, job, folders, keep, files) {
    if (busy++) job.state = 'wait'
    albums.setDrive(event, { folders: keep, name: job.name, at: now(), running: true })
    tail = tail.then(async () => {
      try {
        if (job.stopped) return
        job.state = 'run'
        await cool(job)
        await work(event, job, files ?? (await patient(job, () => prepare(event, folders, job))) ?? [])
      } catch (e) {
        if (!e.say) console.error('[drive]', e?.message ?? e)
        Object.assign(job, { state: 'error', retry: Boolean(e.pause || e.key), error: e.say ? e.message : 'Có lỗi khi lấy ảnh. Hãy bấm Lấy lại.' })
      } finally {
        busy--
        if (job.stopped) job.state = 'stop'
        try {
          albums.setDrive(event, { folders: keep, name: job.name, at: now(), running: false })
        } catch (e) {
          console.error('[drive]', e?.message ?? e)
        }
      }
    })
  }

  /** Xếp hàng lại mọi thư mục đã lưu của sự kiện. */
  function again(event, name) {
    const job = newJob(name)
    jobs.set(event, job)
    enqueue(event, job, saved(event), saved(event))
  }

  /** Đọc danh sách trước rồi mới trả lời, để link sai hay thiếu chỗ thì báo ngay. */
  async function begin(event, folders) {
    if (active(jobs.get(event))) return [409, { error: 'Đang lấy ảnh cho sự kiện này rồi. Hãy đợi xong hoặc bấm Dừng.' }]
    const before = jobs.get(event)
    const job = newJob()
    jobs.set(event, job)
    try {
      const files = await prepare(event, folders, job)
      const keep = [...new Map([...saved(event), ...folders].map((f) => [f.id, f])).values()]
      enqueue(event, job, folders, keep, files)
      return [200, { ok: true, total: job.total, unread: job.unread }]
    } catch (e) {
      if (before) jobs.set(event, before)
      else jobs.delete(event)
      if (!e.say) throw e
      return [e.key ? 409 : 400, { error: e.message }]
    }
  }

  /** Đọc các link người dùng dán; sai thì trả về câu báo lỗi. */
  function read(links) {
    if (!key()) return { problem: [409, { error: 'Tài khoản chính cần cài khoá Google Drive trước.' }] }
    const { folders, bad } = parseLinks(links)
    if (bad.length) return { problem: [400, { error: `Link chưa đúng: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? ` và ${bad.length - 3} link khác` : ''}. Hãy dán link thư mục, dạng https://drive.google.com/drive/folders/…` }] }
    if (!folders.length) return { problem: [400, { error: 'Hãy dán ít nhất một link thư mục.' }] }
    if (folders.length > LINKS_MAX) return { problem: [400, { error: `Mỗi lần dán tối đa ${LINKS_MAX} link.` }] }
    return { folders }
  }

  /** Trạng thái để hiện: đang tải mà NAS phải nghỉ thì là 'calm'. */
  const shown = (job) => (job.state === 'run' && calm.blocked() ? 'calm' : job.state)

  return {
    ready: () => Boolean(key()),
    kind,
    /** Cho danh sách sự kiện: chỉ khi đang tải, đang chờ hoặc vừa lỗi. */
    brief(event) {
      const job = jobs.get(event)
      return active(job) || job?.state === 'error' ? { state: shown(job), done: job.done, total: job.total, until: job.until, error: job.error, left: job.left, rate: rate(job) } : undefined
    },
    info(event) {
      const job = jobs.get(event)
      const last = albums.drive(event)
      const { stopped: _stopped, retry: _retry, halt: _halt, recent: _recent, ...view } = job ?? (last ? { state: 'idle', name: last.name, total: 0, done: 0 } : {})
      return { ready: Boolean(key()), kind: kind(), ...view, ...(job ? { state: shown(job), rate: rate(job) } : {}) }
    },
    /** Lấy ảnh vào một sự kiện. Không có link thì lấy lại mọi thư mục đã dán. */
    async start(event, links) {
      if (links === undefined && key() && saved(event).length) return begin(event, saved(event))
      const { folders, problem } = read(links)
      return problem ?? begin(event, folders)
    },
    /** Dán nhiều link: mỗi thư mục thành một sự kiện mang tên thư mục, hoặc gộp vào một sự kiện tên `title`. */
    async many(links, title, customer) {
      const { folders, problem } = read(links)
      if (problem) return problem
      if (title) {
        const id = albums.createEvent(title, customer)
        const [status, out] = await begin(id, folders)
        if (status !== 200) albums.removeEvent(id)
        return [status, status === 200 ? { ...out, made: [{ id, title }], failed: out.unread.map((link) => ({ link, error: PRIVATE })) } : out]
      }
      const used = new Map(albums.events().flatMap((e) => saved(e.id).map((f) => [f.id, e.id])))
      const names = new Map()
      const failed = []
      const left = folders.filter((f) => {
        if (used.has(f.id)) failed.push({ link: linkOf(f), error: `Đã có ở sự kiện "${albums.summary(used.get(f.id)).title}".` })
        return !used.has(f.id)
      })
      try {
        await Promise.all(Array.from({ length: 5 }, async (_, k) => {
          for (let i = k; i < left.length; i += 5) {
            try {
              names.set(left[i].id, await rootOf(left[i]))
            } catch (e) {
              if (!e.say || e.stop) throw e
              failed.push({ link: linkOf(left[i]), error: e.missing ? PRIVATE : e.message })
            }
          }
        }))
      } catch (e) {
        if (!e.say) throw e
        return [e.key ? 409 : 400, { error: e.message }]
      }
      const made = left.filter((f) => names.has(f.id)).map((f) => {
        const name = names.get(f.id).replace(/\s+/g, ' ').trim() || 'Google Drive'
        const id = albums.createEvent(name, customer)
        const job = newJob(name)
        jobs.set(id, job)
        enqueue(id, job, [f], [f])
        return { id, title: name }
      })
      return [200, { made, failed }]
    },
    stop(event) {
      const job = jobs.get(event)
      if (active(job)) job.stopped = true
      return [200, { ok: true }]
    },
    /** Thử khoá bằng một mã file không có thật: khoá đúng thì Google trả lời "không tìm thấy". */
    async saveKey(value) {
      const k = String(value ?? '').trim()
      if (k.startsWith('{') ? !account(k) : !/^[\w-]{20,100}$/.test(k)) return [400, { error: 'Khoá Google chưa đúng. Hãy chọn lại file JSON hoặc chép lại cả dãy.' }]
      try {
        await google('khong-co-file-nay', { fields: 'id' }, { using: k })
      } catch (e) {
        if (!e.missing) return [400, { error: e.say ? e.message : 'Chưa kiểm tra được khoá, hãy thử lại.' }]
      }
      setKey(k)
      speed = most()
      // Sự kiện đang đợi tự thức dậy; sự kiện đã bỏ cuộc vì khoá cũ thì xếp hàng lại.
      for (const [id, old] of [...jobs]) if (old.state === 'error' && old.retry && saved(id).length) again(id, old.name)
      return [200, { ok: true }]
    },
    resume() {
      for (const { id } of albums.events()) {
        const d = albums.drive(id)
        if (d?.running && saved(id).length) again(id, d.name)
      }
    }
  }
}
