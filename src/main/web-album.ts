import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { GIF_NAME, type SessionRecord, type Settings, type WebAlbumStatus, type WebLink, type WebReserve } from '@shared/types'
import type { RemoteSession } from './remote'
import { JsonFile, type Store } from './store'

/** Một việc chờ gửi: đưa ảnh của lượt chụp lên, hoặc xoá lượt đã đưa lên. */
type Job = { eventId: string; sessionId: string } | { remove: string }

interface Deps {
  store: Store
  session(): RemoteSession | null
  /** Thu nhỏ ảnh lẻ trước khi gửi (ảnh máy ảnh 10 MB thì mạng sự kiện gửi rất lâu). */
  shrink(jpeg: Buffer): Buffer
  /** Ảnh nhỏ của ảnh in, dùng trong album cả sự kiện. */
  thumb(jpeg: Buffer): Buffer
  /** Đổi thời gian chờ khi kiểm thử. */
  wait?(ms: number): number
}

const RETRY = [5000, 15000, 30000, 60000, 120000]
/** Khách đang đứng chờ mã QR: hỏi máy chủ tối đa chừng này rồi hiện mã luôn. */
const QR_WAIT = 4000
/** Trùng tên trong server/albums.mjs. */
const THUMB = 'thumb.jpg'
const GIF_WAIT = 2 * 60 * 1000

/** Máy chủ trả lời nhưng không nhận (sai tài khoản, chưa cập nhật, đầy ổ). */
export class Refused extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

/** Các ảnh của lượt chụp theo thứ tự hiện trên trang: ảnh in, GIF, rồi từng ảnh lẻ. */
export function webFiles(rec: SessionRecord): string[] {
  return [rec.compositeFile, ...(rec.gifFile ? [rec.gifFile] : []), ...rec.photoFiles]
}

/**
 * Đưa ảnh lên trang web để khách tải bằng 4G. Mã của trang do booth tự tạo, nên mất mạng vẫn có mã QR:
 * ảnh nằm trong hàng chờ (lưu trên ổ đĩa) và được gửi tiếp khi có mạng, kể cả sau khi mở lại app.
 */
export class WebAlbum {
  private readonly queue: JsonFile<Job[]>
  /** Mã album web của từng sự kiện. Để riêng khỏi sự kiện: nhân bản hay sửa sự kiện không làm lẫn hoặc mất mã. */
  private readonly events: JsonFile<Record<string, string>>
  /** Tên miền của khách do máy chủ báo, nhớ lại để mất mạng vẫn tạo đúng mã QR. */
  private readonly baseFile: JsonFile<{ server?: string; base?: string }>
  private timer: NodeJS.Timeout | null = null
  private running = false
  private again = false
  private stopped = false
  private fails = 0
  private error: string | undefined
  private lastOk: number | undefined

  constructor(private readonly deps: Deps) {
    this.queue = new JsonFile(path.join(deps.store.dataDir, 'web-queue.json'), () => [])
    this.events = new JsonFile(path.join(deps.store.dataDir, 'web-events.json'), () => ({}))
    this.baseFile = new JsonFile(path.join(deps.store.dataDir, 'web-base.json'), () => ({}))
  }

  status(): WebAlbumStatus {
    return { signedIn: !!this.deps.session(), waiting: this.queue.read().length, error: this.error, lastOk: this.lastOk }
  }

  /** Địa chỉ trang của khách. */
  guestUrl(p: string): string {
    return this.base(this.account().server) + p
  }

  private base(server: string): string {
    const b = this.baseFile.read()
    return (b.server === server && b.base) || server
  }

  /** Nhớ tên miền của khách do máy chủ báo kèm trong câu trả lời. */
  noteBase(r: Record<string, unknown>): void {
    const { server } = this.account()
    const base = typeof r.base === 'string' && /^https:\/\/[^/\s]+$/.test(r.base) ? r.base : ''
    const old = this.baseFile.read()
    if (old.server !== server || (old.base ?? '') !== base) this.baseFile.write({ server, base })
  }

  /**
   * Máy của công ty dùng trang web làm mặc định: chuyển đúng một lần, khi máy chủ xác nhận tài khoản được đưa ảnh lên.
   * Trả về true nếu vừa đổi cài đặt. Chưa được phép hoặc mất mạng thì để nguyên, lần gọi sau thử lại.
   */
  async adoptDefault(busy: () => boolean): Promise<boolean> {
    const { store } = this.deps
    const ready = (): boolean => {
      const { enabled, webDefault } = store.getSettings().share
      return enabled && !webDefault && !!this.deps.session() && !busy()
    }
    if (!ready()) return false
    try {
      this.noteBase(await this.post('/api/web/status', {}, 8000))
    } catch {
      return false
    }
    // Trong lúc chờ máy chủ có thể đã có người tự chọn, hoặc khách bắt đầu chụp.
    if (!ready()) return false
    const { share } = store.getSettings()
    store.setSettings({ share: { ...share, qrSource: 'web', webDefault: true } })
    return share.qrSource !== 'web'
  }

  /**
   * Giữ trước mã trang web cho lượt đang chụp để in thành QR trên ảnh. Mất mạng vẫn có mã, ảnh lên sau.
   * Máy chủ trả lời là không nhận thì trả về null: thà không in mã còn hơn in mã không bao giờ mở được.
   */
  async reserve(): Promise<WebReserve | null> {
    const { share } = this.deps.store.getSettings()
    if (!share.enabled || share.qrSource !== 'web' || !this.deps.session()) return null
    try {
      this.noteBase(await this.post('/api/web/status', {}, QR_WAIT))
    } catch (e) {
      if (e instanceof Refused && e.status < 500) {
        this.error = e.message
        return null
      }
    }
    if (!this.deps.session()) return null
    const webId = newId()
    return { webId, url: this.guestUrl(`/a/${webId}`) }
  }

  /** Link trang web của lượt chụp, kèm việc đưa ảnh lên ở nền. url null thì `note` nói lý do. */
  async link(sessionId: string): Promise<WebLink> {
    const { store } = this.deps
    let rec = store.findSession(sessionId)
    const s = this.deps.session()
    if (!rec) return { url: null, note: null }
    if (!s) return { url: null, note: 'Booth chưa đăng nhập nên chưa dùng được trang web.' }
    if (!rec.webId) rec = store.patchSession(rec.eventId, rec.id, (r) => ({ webId: r.webId ?? newId() }))
    if (!rec?.webId) return { url: null, note: null }
    let note: string | null = null
    try {
      await this.open(rec, QR_WAIT)
    } catch (e) {
      if (e instanceof Refused && e.status < 500) {
        this.error = e.message
        return { url: null, note: e.status === 410 ? 'Ảnh này không còn trên web.' : 'Chưa dùng được trang web tải ảnh.' }
      }
      if (e instanceof Refused && e.status === 507) {
        this.error = e.message
        return { url: null, note: 'Chưa dùng được trang web tải ảnh.' }
      }
      note = 'Mạng tại quầy đang chậm hoặc mất. Bạn cứ quét và giữ trang này, ảnh sẽ hiện khi có mạng lại.'
    }
    this.add({ eventId: rec.eventId, sessionId: rec.id })
    return { url: `${this.base(s.server)}/a/${rec.webId}`, note }
  }

  /** Mã album của sự kiện; tạo lần đầu thì đưa luôn các lượt đã lên web trước đó vào album. */
  private eventId(eventId: string): string {
    const all = this.events.read()
    if (Object.hasOwn(all, eventId)) return all[eventId]
    return this.setEvent(eventId)
  }

  private setEvent(eventId: string): string {
    const id = newId()
    this.events.write({ ...this.events.read(), [eventId]: id })
    this.addAll(this.deps.store.listSessions(eventId).filter((r) => r.webId).map((r) => ({ eventId, sessionId: r.id })))
    void this.run()
    return id
  }

  /** Link album nếu sự kiện đã có, không hỏi máy chủ. */
  eventUrl(eventId: string): string | null {
    const all = this.events.read()
    const s = this.deps.session()
    return s && Object.hasOwn(all, eventId) ? `${this.base(s.server)}/e/${all[eventId]}` : null
  }

  private async postEvent(eventId: string, id: string, timeout: number, old?: string): Promise<boolean> {
    const ev = this.deps.store.getEvent(eventId)
    const r = await this.post('/api/web/event', { id, old, title: ev?.name ?? '', accent: ev?.accentColor }, timeout)
    this.noteBase(r)
    return r.download === true
  }

  /** Link album cả sự kiện trên web. */
  async eventLink(eventId: string): Promise<WebLink> {
    if (!this.deps.session()) return { url: null, note: 'Booth chưa đăng nhập nên chưa dùng được trang web.' }
    let download = false
    try {
      try {
        download = await this.postEvent(eventId, this.eventId(eventId), QR_WAIT)
      } catch (e) {
        if (!(e instanceof Refused && e.status === 409)) throw e
        // Booth đã đổi tài khoản: mã cũ thuộc tài khoản trước, tạo album mới.
        download = await this.postEvent(eventId, this.setEvent(eventId), QR_WAIT)
      }
    } catch (e) {
      if (e instanceof Refused && e.status < 500) {
        this.error = e.message
        return { url: null, note: 'Chưa dùng được album trên trang web.' }
      }
      return { url: this.eventUrl(eventId), note: 'Mạng tại quầy đang chậm hoặc mất, album có thể chưa đủ ảnh.' }
    }
    return { url: this.eventUrl(eventId), note: null, download }
  }

  /** Đặt mật khẩu tải tất cả ảnh của sự kiện (trống là tắt). Trả về lỗi, hoặc null nếu xong. Mật khẩu chỉ lưu trên máy chủ, đã băm. */
  async eventPassword(eventId: string, password: string): Promise<string | null> {
    try {
      await this.post('/api/web/event/password', { id: this.events.read()[eventId], password }, 15000)
      return null
    } catch (e) {
      return e instanceof Refused ? e.message : 'Không kết nối được máy chủ, hãy thử lại khi có mạng.'
    }
  }

  /** Đổi link album: ảnh chuyển sang link mới, link cũ thôi mở được. Cần có mạng. */
  async renewEvent(eventId: string): Promise<WebLink> {
    const old = this.events.read()[eventId]
    const id = newId()
    try {
      await this.postEvent(eventId, id, 15000, old)
    } catch (e) {
      return { url: this.eventUrl(eventId), note: `Chưa đổi được link: ${e instanceof Refused ? e.message : 'không kết nối được máy chủ.'}` }
    }
    this.events.write({ ...this.events.read(), [eventId]: id })
    return { url: this.eventUrl(eventId), note: null }
  }

  /** Lượt đã có trang web vừa có thêm ảnh (GIF). */
  changed(rec: SessionRecord): void {
    if (rec.webId) this.add({ eventId: rec.eventId, sessionId: rec.id })
  }

  /** Lượt chụp bị xoá trên booth thì xoá luôn trên web. */
  removed(rec: SessionRecord): void {
    if (rec.webId) this.add({ remove: rec.webId })
  }

  private add(job: Job): void {
    this.addAll([job])
  }

  private addAll(jobs: Job[]): void {
    if (!jobs.length) return
    const list = this.queue.read()
    this.queue.write([...list, ...jobs.filter((job) => !list.some((j) => same(j, job)))])
    this.fails = 0
    void this.run()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
  }

  /** Gửi hết hàng chờ. Gọi lúc mở app và mỗi khi có việc mới. */
  async run(): Promise<void> {
    if (this.stopped) return
    if (this.running) {
      this.again = true
      return
    }
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.running = true
    let failed = false
    // Lượt mới nhất gửi trước: khách của lượt đó đang đứng chờ, lượt cũ kẹt không được chặn lượt mới.
    const tried = new Set<string>()
    try {
      for (;;) {
        const job = this.queue.read().filter((j) => !tried.has(JSON.stringify(j))).at(-1)
        if (!job || this.stopped) break
        tried.add(JSON.stringify(job))
        this.again = false
        try {
          await this.work(job)
          // Có GIF hoặc lệnh mới cho đúng lượt này trong lúc đang gửi: làm lại lượt đó.
          if (this.again && 'sessionId' in job) {
            tried.delete(JSON.stringify(job))
            continue
          }
          this.queue.write(this.queue.read().filter((j) => !same(j, job)))
          this.error = undefined
          this.lastOk = Date.now()
          this.fails = 0
        } catch (e) {
          if (e instanceof Refused && ([400, 409, 410].includes(e.status))) {
            // Hết hạn hoặc đã xoá trên web: gửi lại cũng vô ích.
            this.queue.write(this.queue.read().filter((j) => !same(j, job)))
            continue
          }
          failed = true
          this.error = e instanceof Refused ? e.message : 'Không kết nối được máy chủ RonBooth.'
          // Mất mạng thì các lượt khác cũng không gửi được.
          if (!(e instanceof Refused)) break
        }
      }
    } finally {
      this.running = false
      const more = this.again
      this.again = false
      if (!this.stopped && (failed || more)) {
        const ms = more && !failed ? 0 : RETRY[Math.min(this.fails++, RETRY.length - 1)]
        this.timer = setTimeout(() => void this.run(), this.deps.wait?.(ms) ?? ms)
        this.timer.unref?.()
      }
    }
  }

  private async work(job: Job): Promise<void> {
    if ('remove' in job) {
      await this.post('/api/web/remove', { id: job.remove }, 15000)
      return
    }
    const rec = this.deps.store.getSession(job.eventId, job.sessionId)
    if (!rec?.webId) return
    const have = await this.open(rec, 15000)
    if (!have.includes(THUMB) && this.names(rec).includes(THUMB)) {
      await this.upload(rec.webId, THUMB, this.deps.thumb(await fs.promises.readFile(rec.compositeFile)))
    }
    for (const file of webFiles(rec)) {
      const name = path.basename(file)
      if (have.includes(name) || !fs.existsSync(file)) continue
      const raw = await fs.promises.readFile(file)
      const body = rec.photoFiles.includes(file) ? this.deps.shrink(raw) : raw
      await this.upload(rec.webId, name, body)
    }
  }

  private async upload(id: string, name: string, body: Buffer): Promise<void> {
    await this.postFile(`/api/web/file?id=${id}&name=${encodeURIComponent(name)}`, body, 180000)
  }

  /** Báo máy chủ danh sách ảnh của lượt; trả về các ảnh đã lên. */
  private async open(rec: SessionRecord, timeout: number): Promise<string[]> {
    const ev = this.deps.store.getEvent(rec.eventId)
    const r = await this.post(
      '/api/web/album',
      {
        id: rec.webId,
        title: ev?.name ?? '',
        accent: ev?.accentColor,
        keepDays: this.deps.store.getSettings().share.webKeepDays ?? 0,
        shotAt: rec.createdAt,
        event: { id: this.eventId(rec.eventId), title: ev?.name ?? '', accent: ev?.accentColor },
        files: this.names(rec)
      },
      timeout
    )
    this.noteBase(r)
    return Array.isArray(r.have) ? r.have.map(String) : []
  }

  /** GIF đang được tạo cũng báo trước, để trang của khách biết mà chờ. */
  private names(rec: SessionRecord): string[] {
    const out = webFiles(rec).filter((f) => fs.existsSync(f)).map((f) => path.basename(f))
    if (rec.gifPending && !rec.gifFile && Date.now() - rec.createdAt < GIF_WAIT) out.splice(1, 0, GIF_NAME)
    if (out[0]?.endsWith('.jpg') && fs.existsSync(rec.compositeFile)) out.push(THUMB)
    return out
  }

  private account(): RemoteSession {
    const s = this.deps.session()
    if (!s) throw new Refused('Booth chưa đăng nhập bằng email.', 401)
    return s
  }

  private header(): string {
    const { email, token, machineCode } = this.account()
    return Buffer.from(JSON.stringify({ email, token, machineCode })).toString('base64url')
  }

  /** Hỏi máy chủ thay cho booth, trả về nguyên câu trả lời. */
  get(p: string, signal: AbortSignal): Promise<Response> {
    return fetch(this.account().server + p, { headers: { 'x-booth': this.header() }, redirect: 'error', signal })
  }

  postFile(p: string, body: Buffer, timeout: number): Promise<Record<string, unknown>> {
    return this.send(p, body, { 'content-type': 'application/octet-stream', 'x-booth': this.header() }, timeout)
  }

  post(p: string, body: object, timeout: number): Promise<Record<string, unknown>> {
    const { email, token, machineCode } = this.account()
    return this.send(p, JSON.stringify({ ...body, email, token, machineCode }), { 'content-type': 'application/json' }, timeout)
  }

  private async send(p: string, body: string | Buffer, headers: Record<string, string>, timeout: number): Promise<Record<string, unknown>> {
    const r = await fetch(this.account().server + p, {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : new Uint8Array(body),
      // Wi‑Fi có trang đăng nhập hay chuyển hướng: coi như chưa có mạng.
      redirect: 'error',
      signal: AbortSignal.timeout(timeout)
    })
    const j = (await r.json().catch(() => null)) as Record<string, unknown> | null
    // Không phải máy chủ RonBooth trả lời (vd. trang lỗi của NAS lúc đang khởi động lại): thử lại sau.
    if (!j) throw new Error(`HTTP ${r.status}`)
    if (!r.ok) throw new Refused(r.status === 404 ? 'Máy chủ RonBooth chưa cập nhật để có trang web tải ảnh.' : String(j.error ?? `Lỗi máy chủ (${r.status})`), r.status)
    return j
  }
}

/** Có người đổi mã QR mở tới đâu (tại booth hoặc từ xa): ghi nhớ để mặc định trang web không đè lên. */
export function keepQrChoice(cur: Settings, patch: Partial<Settings>): Partial<Settings> {
  if (!patch.share || !('qrSource' in patch.share) || (patch.share.qrSource ?? 'local') === (cur.share.qrSource ?? 'local')) return patch
  return { ...patch, share: { ...patch.share, webDefault: true } }
}

export const newId = (): string => crypto.randomBytes(16).toString('base64url')

function same(a: Job, b: Job): boolean {
  return 'remove' in a ? 'remove' in b && a.remove === b.remove : 'sessionId' in b && a.sessionId === b.sessionId && a.eventId === b.eventId
}

/** Ảnh có thẻ xoay EXIF: thu nhỏ sẽ mất thẻ và ảnh bị nằm ngang, nên phải gửi nguyên bản. */
export const hasExifRotation = (jpeg: Buffer): boolean => exifOrientation(jpeg) > 1

/** Thẻ xoay EXIF của ảnh JPEG (1 đến 8), không có thẻ thì là 1. */
export function exifOrientation(jpeg: Buffer): number {
  let i = 2
  while (i + 4 < jpeg.length && jpeg[i] === 0xff && jpeg[i + 1] !== 0xda) {
    const len = jpeg.readUInt16BE(i + 2)
    if (jpeg[i + 1] === 0xe1 && jpeg.toString('latin1', i + 4, i + 8) === 'Exif') {
      const t = i + 10
      if (t + 8 > jpeg.length) return 1
      const le = jpeg.toString('latin1', t, t + 2) === 'II'
      const u16 = (o: number): number => (o + 2 > jpeg.length ? 0 : le ? jpeg.readUInt16LE(o) : jpeg.readUInt16BE(o))
      const ifd = t + (le ? jpeg.readUInt32LE(t + 4) : jpeg.readUInt32BE(t + 4))
      for (let k = 0, n = u16(ifd); k < n; k++) if (u16(ifd + 2 + k * 12) === 0x0112) return u16(ifd + 2 + k * 12 + 8)
      return 1
    }
    i += 2 + len
  }
  return 1
}
