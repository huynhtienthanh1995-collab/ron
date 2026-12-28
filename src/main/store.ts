import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { defaultTemplates } from '@shared/layout'
import { GIF_NAME, type BoothEvent, type SessionRecord, type SessionSaveInput, type Settings, type Template } from '@shared/types'

/** Lưu dữ liệu dạng JSON trong thư mục dữ liệu của app. Ghi qua file tạm để không hỏng khi mất điện. */
export class JsonFile<T> {
  constructor(
    private file: string,
    private fallback: () => T
  ) {}

  read(): T {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8')) as T
    } catch {
      return this.fallback()
    }
  }

  write(data: T): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
    fs.renameSync(tmp, this.file)
  }
}

export function defaultSettings(): Settings {
  return {
    adminPin: '1234',
    currentEventId: null,
    camera: { driver: 'webcam', mirrorLiveView: true },
    printer: { enabled: true },
    share: { enabled: true, port: 8686, wifiName: '', wifiPassword: '', webKeepDays: 0 },
    album: { folders: [], originals: true },
    idleResetSec: 90,
    kiosk: false
  }
}

export function newEvent(partial: Partial<BoothEvent> = {}): BoothEvent {
  return {
    id: `ev-${randomUUID().slice(0, 8)}`,
    name: 'Sự kiện mới',
    welcomeText: 'Chạm để chụp ảnh',
    date: new Date().toISOString().slice(0, 10),
    templateIds: defaultTemplates().map((t) => t.id),
    countdownSec: 3,
    copies: 1,
    printLimit: 0,
    printCount: 0,
    accentColor: '#e8505b',
    createdAt: Date.now(),
    ...partial
  }
}

/** Kho dữ liệu chính: cài đặt, sự kiện, khung, lượt chụp. */
export class Store {
  readonly dataDir: string
  readonly photosDir: string
  /** Gọi sau mỗi lần lưu hoặc sửa một lượt chụp. */
  onSession?: (rec: SessionRecord) => void
  private settingsFile: JsonFile<Settings>
  private eventsFile: JsonFile<BoothEvent[]>
  private templatesFile: JsonFile<Template[]>

  constructor(dataDir: string) {
    this.dataDir = dataDir
    this.photosDir = path.join(dataDir, 'photos')
    this.settingsFile = new JsonFile(path.join(dataDir, 'settings.json'), defaultSettings)
    this.eventsFile = new JsonFile(path.join(dataDir, 'events.json'), () => [])
    this.templatesFile = new JsonFile(path.join(dataDir, 'templates.json'), defaultTemplates)
    this.ensureSeed()
  }

  private ensureSeed(): void {
    if (this.eventsFile.read().length === 0) {
      const ev = newEvent({ name: 'Sự kiện mẫu' })
      this.eventsFile.write([ev])
      this.setSettings({ currentEventId: ev.id })
    }
    if (!fs.existsSync(path.join(this.dataDir, 'templates.json'))) {
      this.templatesFile.write(defaultTemplates())
    }
  }

  // ---- Cài đặt ----
  getSettings(): Settings {
    const d = defaultSettings()
    const s = this.settingsFile.read()
    return {
      ...d,
      ...s,
      camera: { ...d.camera, ...s.camera },
      printer: { ...d.printer, ...s.printer },
      share: { ...d.share, ...s.share },
      album: { ...d.album, ...s.album }
    }
  }

  setSettings(patch: Partial<Settings>): Settings {
    const cur = this.getSettings()
    const next: Settings = {
      ...cur,
      ...patch,
      camera: { ...cur.camera, ...(patch.camera ?? {}) },
      printer: { ...cur.printer, ...(patch.printer ?? {}) },
      share: { ...cur.share, ...(patch.share ?? {}) },
      album: { ...cur.album, ...(patch.album ?? {}) }
    }
    this.settingsFile.write(next)
    return next
  }

  // ---- Sự kiện ----
  listEvents(): BoothEvent[] {
    return this.eventsFile.read().sort((a, b) => b.createdAt - a.createdAt)
  }

  getEvent(id: string | null | undefined): BoothEvent | null {
    if (!id) return null
    return this.eventsFile.read().find((e) => e.id === id) ?? null
  }

  saveEvent(ev: BoothEvent): BoothEvent {
    const list = this.eventsFile.read()
    const i = list.findIndex((e) => e.id === ev.id)
    if (i >= 0) list[i] = ev
    else list.push(ev)
    this.eventsFile.write(list)
    return ev
  }

  removeEvent(id: string): void {
    this.eventsFile.write(this.eventsFile.read().filter((e) => e.id !== id))
    if (this.getSettings().currentEventId === id) this.setSettings({ currentEventId: null })
  }

  /** Cộng số tờ đã in; trả về sự kiện sau khi cập nhật. */
  addPrints(eventId: string, n: number): BoothEvent | null {
    const ev = this.getEvent(eventId)
    if (!ev) return null
    ev.printCount += n
    return this.saveEvent(ev)
  }

  // ---- Khung ----
  listTemplates(): Template[] {
    return this.templatesFile.read()
  }

  getTemplate(id: string): Template | null {
    return this.listTemplates().find((t) => t.id === id) ?? null
  }

  saveTemplate(t: Template): Template {
    const list = this.templatesFile.read()
    const i = list.findIndex((x) => x.id === t.id)
    if (i >= 0) list[i] = t
    else list.push(t)
    this.templatesFile.write(list)
    return t
  }

  removeTemplate(id: string): void {
    this.templatesFile.write(this.templatesFile.read().filter((t) => t.id !== id))
  }

  // ---- Lượt chụp ----
  eventDir(eventId: string): string {
    return path.join(this.photosDir, safeName(eventId))
  }

  sessionDir(eventId: string, sessionId: string): string {
    return path.join(this.eventDir(eventId), safeName(sessionId))
  }

  saveSession(input: SessionSaveInput): SessionRecord {
    const id = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${randomUUID().slice(0, 6)}`
    const dir = this.sessionDir(input.eventId, id)
    fs.mkdirSync(dir, { recursive: true })
    const motion = input.kind === 'gif' || input.kind === 'boomerang'
    const compositeFile = path.join(dir, motion ? `ronbooth-${input.kind}.gif` : 'ronbooth.jpg')
    fs.writeFileSync(compositeFile, dataUrlToBuffer(input.composite))
    const photoFiles = input.photos.map((p, i) => {
      const f = path.join(dir, `anh-${i + 1}.jpg`)
      fs.writeFileSync(f, dataUrlToBuffer(p))
      return f
    })
    const rec: SessionRecord = {
      id,
      eventId: input.eventId,
      templateId: input.templateId,
      createdAt: Date.now(),
      compositeFile,
      photoFiles,
      printed: 0,
      source: input.source === 'phone' ? 'phone' : 'booth',
      kind: motion ? input.kind : 'photo',
      ...(input.gifPending && !motion ? { gifPending: true } : {}),
      ...(/^[\w-]{22}$/.test(input.webId ?? '') ? { webId: input.webId } : {}),
      ...(input.phoneShots?.length ? { phoneShots: input.phoneShots } : {}),
      ...(input.plain ? { plain: input.plain } : {})
    }
    fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify(rec, null, 2))
    this.onSession?.(rec)
    return rec
  }

  getSession(eventId: string, sessionId: string): SessionRecord | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.sessionDir(eventId, sessionId), 'session.json'), 'utf8'))
    } catch {
      return null
    }
  }

  /** Tìm lượt chụp theo id ở mọi sự kiện (dùng cho trang tải ảnh qua QR). */
  findSession(sessionId: string): SessionRecord | null {
    if (!fs.existsSync(this.photosDir)) return null
    for (const ev of fs.readdirSync(this.photosDir)) {
      const s = this.getSession(ev, sessionId)
      if (s) return s
    }
    return null
  }

  /** Sửa vài trường của lượt chụp. Luôn đọc lại file: việc in và việc tạo GIF chạy song song, không được ghi đè nhau. */
  patchSession(eventId: string, sessionId: string, patch: (rec: SessionRecord) => Partial<SessionRecord>): SessionRecord | null {
    const rec = this.getSession(eventId, sessionId)
    if (!rec) return null
    const next = { ...rec, ...patch(rec) }
    fs.writeFileSync(path.join(this.sessionDir(eventId, sessionId), 'session.json'), JSON.stringify(next, null, 2))
    this.onSession?.(next)
    return next
  }

  /** Thêm GIF ghép từ các ảnh của khung vào lượt đã lưu. */
  addGif(eventId: string, sessionId: string, gif: string): SessionRecord | null {
    if (!gif.startsWith('data:image/gif;')) throw new Error('Ảnh động không hợp lệ')
    if (!this.getSession(eventId, sessionId)) return null
    const gifFile = path.join(this.sessionDir(eventId, sessionId), GIF_NAME)
    fs.writeFileSync(gifFile, dataUrlToBuffer(gif))
    return this.patchSession(eventId, sessionId, () => ({ gifFile, gifPending: undefined }))
  }

  listSessions(eventId: string): SessionRecord[] {
    const dir = this.eventDir(eventId)
    if (!fs.existsSync(dir)) return []
    return fs
      .readdirSync(dir)
      .map((s) => this.getSession(eventId, s))
      .filter((s): s is SessionRecord => !!s)
      .sort((a, b) => b.createdAt - a.createdAt)
  }
}

/** Chỉ cho phép ký tự an toàn trong tên thư mục (chặn ../ và ký tự lạ). */
export function safeName(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_')
}

export function dataUrlToBuffer(dataUrl: string): Buffer {
  const i = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || i < 0) throw new Error('Dữ liệu ảnh không hợp lệ')
  return Buffer.from(dataUrl.slice(i + 1), 'base64')
}
