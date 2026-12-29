// Lấy ảnh từ link thư mục Google Drive vào sự kiện tự tạo ở trang /anh. Máy chủ tải ở nền, từng ảnh một, giữ file gốc.
// Đọc bằng Google Drive API với một API key, nên chỉ mở được thư mục để quyền "Bất kỳ ai có đường liên kết".
import fs from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const API = 'https://www.googleapis.com/drive/v3/files'
const FOLDER = 'application/vnd.google-apps.folder'
const ID_RE = /^[\w-]{10,100}$/
const FILES_MAX = 10000
const FOLDERS_MAX = 500
const SIZE_MAX = 150e6
const TRIES = 4
const DOWNLOAD_MAX = 10 * 60000
/** Nhiều ảnh lỗi liền nhau: Google đang chặn hoặc mất mạng, dừng lại thay vì thử hết hàng nghìn ảnh. */
const FAILS_MAX = 5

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

/** Giờ chụp trong ảnh là giờ trên máy ảnh, coi là giờ Việt Nam. */
function takenAt(f) {
  const m = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(f.imageMediaMetadata?.time ?? '')
  return (m && Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}+07:00`)) || Date.parse(f.modifiedTime) || 0
}

/** opts: now(), albums, runner (tiến trình phụ, để thu nhỏ ảnh), key(), setKey(), api và wait (đổi khi kiểm thử). */
export function createDrive({ now, albums, runner, key, setKey, api = API, wait = 2000 }) {
  /** Việc đang chạy và kết quả lần gần nhất của từng sự kiện. */
  const jobs = new Map()

  /** Gọi Google, thử lại khi bị giới hạn tốc độ hoặc Google lỗi tạm thời. */
  async function google(id, params, { rk = '', timeout = 30000, using = key() } = {}) {
    for (let i = 1; ; i++) {
      let r
      try {
        r = await fetch(`${api}${id ? `/${id}` : ''}?${new URLSearchParams({ supportsAllDrives: 'true', ...params })}`, { headers: { 'x-goog-api-key': using, ...(rk ? { 'x-goog-drive-resource-keys': rk } : {}) }, signal: AbortSignal.timeout(timeout) })
      } catch {
        if (i >= TRIES) throw say('NAS không kết nối được Google Drive. Hãy thử lại sau.', { stop: true })
        await new Promise((done) => setTimeout(done, wait * 2 ** i))
        continue
      }
      if (r.ok) return r
      const text = await r.text().catch(() => '')
      if (/API_KEY_INVALID|keyInvalid|API key not valid|API key expired/.test(text)) throw say('Khoá Google không đúng hoặc đã bị xoá.', { stop: true, key: true })
      if (/SERVICE_DISABLED|accessNotConfigured/.test(text)) throw say('Khoá này chưa bật Google Drive API. Bật xong hãy đợi vài phút rồi thử lại.', { stop: true, key: true })
      if (/API_KEY_[A-Z_]*BLOCKED/.test(text)) throw say('Khoá Google đang bị giới hạn. Trong phần cài khoá, hãy cho phép Google Drive API và không giới hạn trang web.', { stop: true, key: true })
      if (r.status === 404) throw say('Không tìm thấy trên Drive.', { missing: true })
      const busy = r.status === 429 || r.status >= 500 || /rateLimitExceeded|userRateLimitExceeded/i.test(text)
      if (busy && i < TRIES) {
        await new Promise((done) => setTimeout(done, wait * 2 ** i))
        continue
      }
      throw say(busy || /automated queries/i.test(text) ? 'Google Drive đang giới hạn lượt tải. Hãy đợi một lúc rồi bấm Lấy lại.' : `Google Drive từ chối (mã ${r.status}).`, { stop: busy })
    }
  }

  async function list(root, job) {
    const files = []
    let skipped = 0
    const folders = [root]
    const seen = new Set([root.id])
    for (let n = 0; n < folders.length; n++) {
      const { id, rk } = folders[n]
      let page = ''
      do {
        if (job.stopped) return null
        const r = await google('', { q: `'${id}' in parents and trashed = false`, pageSize: '1000', orderBy: 'name', includeItemsFromAllDrives: 'true', fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,resourceKey,imageMediaMetadata(time))', ...(page ? { pageToken: page } : {}) }, { rk: rk && `${id}/${rk}` })
        const j = await r.json()
        for (const f of j.files ?? []) {
          if (f.mimeType === FOLDER) {
            if (!seen.has(f.id) && folders.length < FOLDERS_MAX) folders.push({ id: f.id, rk: f.resourceKey ?? '' })
            seen.add(f.id)
            continue
          }
          const ext = { 'image/jpeg': /\.jpe?g$/i, 'image/png': /\.png$/i }[f.mimeType]
          const size = Number(f.size)
          if (!ext || !ID_RE.test(f.id) || !(size > 0 && size <= SIZE_MAX)) {
            skipped++
            continue
          }
          files.push({ id: f.id, rk: f.resourceKey ?? '', name: ext.test(f.name) ? f.name : `${f.name}.${f.mimeType === 'image/png' ? 'png' : 'jpg'}`, size, modified: Date.parse(f.modifiedTime) || 0, at: takenAt(f) })
        }
        if (files.length > FILES_MAX) throw say(`Thư mục có hơn ${FILES_MAX.toLocaleString('vi-VN')} ảnh. Hãy chia thành nhiều thư mục.`)
        page = j.nextPageToken ?? ''
      } while (page)
    }
    return { files, skipped }
  }

  /** Tải một ảnh. Trả về 'added', 'old', 'trash'; lỗi có `stop` thì các ảnh sau cũng sẽ lỗi như thế. */
  async function one(event, f) {
    const [status, s] = albums.uploadStart(event, f)
    if (status !== 200) throw say(s.error, { stop: status !== 400 && status !== 413 })
    if (s.state !== 'new') return s.state === 'trash' ? 'trash' : 'old'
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
      fs.rmSync(tmp, { force: true })
    }
  }

  async function work(event, job, files) {
    let bad = 0
    for (const f of files) {
      if (job.stopped) return
      try {
        job[await one(event, f)]++
        bad = 0
      } catch (e) {
        if (!e.say) console.error('[drive]', e?.message ?? e)
        job.failed++
        if (e.stop || ++bad >= FAILS_MAX) {
          Object.assign(job, { state: 'error', error: e.say ? e.message : 'Nhiều ảnh tải lỗi liền nhau nên đã dừng. Hãy bấm Lấy lại sau ít phút.' })
          return
        }
      }
      job.done++
    }
    job.state = 'done'
  }

  /** Đọc danh sách trước rồi mới trả lời, để link sai hay thiếu chỗ thì báo ngay. */
  async function begin(event, folder) {
    if (jobs.get(event)?.state === 'run') return [409, { error: 'Đang lấy ảnh cho sự kiện này rồi.' }]
    if (!key()) return [409, { error: 'Tài khoản chính cần cài khoá Google Drive trước.' }]
    const before = jobs.get(event)
    const job = { state: 'run', name: '', total: 0, done: 0, added: 0, old: 0, trash: 0, skipped: 0, failed: 0 }
    jobs.set(event, job)
    const undo = () => (before ? jobs.set(event, before) : jobs.delete(event))
    try {
      const root = await (await google(folder.id, { fields: 'id,name,mimeType' }, { rk: folder.rk && `${folder.id}/${folder.rk}` })).json()
      if (root.mimeType !== FOLDER) throw say('Link này không phải thư mục. Hãy mở thư mục trên Drive rồi chép link.')
      const found = await list(folder, job)
      if (!found) return [200, { ok: true }]
      if (!found.files.length) throw say('Thư mục không có ảnh JPG hoặc PNG nào.')
      const bytes = found.files.reduce((s, f) => s + (albums.uploadKnown(event, f) ? 0 : f.size), 0)
      if (bytes > albums.uploadRoom()) throw say(`Ảnh cần tải nặng ${gb(bytes)}, NAS chỉ còn chỗ cho ${gb(albums.uploadRoom())}. Hãy dọn bớt rồi thử lại.`)
      Object.assign(job, { name: String(root.name ?? '').slice(0, 150), total: found.files.length, skipped: found.skipped })
      albums.setDrive(event, { ...folder, name: job.name, at: now(), running: true })
      void work(event, job, found.files)
        .catch((e) => {
          console.error('[drive]', e?.message ?? e)
          Object.assign(job, { state: 'error', error: 'Có lỗi khi lấy ảnh. Hãy bấm Lấy lại.' })
        })
        .finally(() => {
          if (job.stopped) job.state = 'stop'
          albums.setDrive(event, { ...folder, name: job.name, at: now(), running: false })
        })
      return [200, { ok: true, total: job.total }]
    } catch (e) {
      undo()
      if (!e.say) throw e
      return [e.key ? 409 : 400, { error: e.missing ? 'Không mở được thư mục. Trên Drive, bấm Chia sẻ rồi chọn "Bất kỳ ai có đường liên kết".' : e.message }]
    }
  }

  return {
    info(event) {
      const job = jobs.get(event)
      const last = albums.drive(event)
      const { stopped: _stopped, ...view } = job ?? (last ? { state: 'idle', name: last.name, total: 0, done: 0 } : {})
      return { ready: Boolean(key()), ...view }
    },
    async start(event, link) {
      const folder = link ? parseLink(link) : albums.drive(event)
      if (!folder) return [400, { error: 'Link chưa đúng. Hãy dán link thư mục, dạng https://drive.google.com/drive/folders/…' }]
      return begin(event, { id: folder.id, rk: folder.rk })
    },
    stop(event) {
      const job = jobs.get(event)
      if (job?.state === 'run') Object.assign(job, { stopped: true, state: 'stop' })
      return [200, { ok: true }]
    },
    /** Thử khoá bằng một mã file không có thật: khoá đúng thì Google trả lời "không tìm thấy". */
    async saveKey(value) {
      const k = String(value ?? '').trim()
      if (!/^[\w-]{20,100}$/.test(k)) return [400, { error: 'Khoá Google chưa đúng, hãy chép lại cả dãy.' }]
      try {
        await google('khong-co-file-nay', { fields: 'id' }, { using: k })
      } catch (e) {
        if (!e.missing) return [400, { error: e.say ? e.message : 'Chưa kiểm tra được khoá, hãy thử lại.' }]
      }
      setKey(k)
      return [200, { ok: true }]
    },
    resume() {
      for (const { id } of albums.events()) {
        const d = albums.drive(id)
        if (d?.running) void begin(id, { id: d.id, rk: d.rk }).then(([status, out]) => status === 200 || console.error('[drive]', out.error)).catch((e) => console.error('[drive]', e?.message ?? e))
      }
    }
  }
}
